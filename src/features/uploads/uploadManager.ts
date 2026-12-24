import type { QueryClient } from '@tanstack/react-query';
import type { AuthProvider } from '@/shared/api/auth.ts';
import type { Api } from '@/shared/api/client.ts';
import { jobKeys } from '@/features/jobs/queries.ts';
import { toast } from '@/shared/ui/toast.ts';
import { UploadCancelled, UploadRejected, uploadInBlocks } from './blockUploader.ts';
import { createUploadDeps, type DepsOptions } from './uploadDeps.ts';
import { describeUploadError, isFileRefusal } from './useVideoUpload.ts';

export { describeUploadError, isFileRefusal, sizeText } from './useVideoUpload.ts';

/**
 * Owner decision 1 on #259: the server announces the check verdict (upload.completed / upload.failed),
 * so the manager does not toast it. Set to true to have the manager toast "Video ready" / "Video refused" itself.
 */
export const TOAST_VERDICT = false;

/** Finished entries (done or error) kept for the indicator; the oldest go first. */
const KEEP_FINISHED = 10;
/** Time left is the remaining bytes over the speed of the last 10 s, and is shown once there are 3 s of data. */
const RATE_WINDOW_MS = 10_000;
const RATE_MIN_SPAN_MS = 3_000;

export type UploadPhase = 'starting' | 'uploading' | 'verifying' | 'done' | 'error';

export interface UploadEntry {
  jobId: string;
  jobName: string;
  labels?: Array<{ name: string; color: string }>;
  file: File;
  phase: UploadPhase;
  sent: number;
  total: number;
  /** Whole seconds left at the recent speed; absent until there is enough data, and outside `uploading`. */
  secondsLeft?: number;
  message?: string;
  code?: string;
  /** An attempt on this job ended after its last byte: the server may hold the video. Never cleared for the job. */
  mayHoldVideo: boolean;
  /** The server refused the file and the empty job was removed ("Start again" opens New job with the same name and labels). */
  refusedAndRemoved?: boolean;
  /** The job was made by the New job dialog for this upload, so a refused file takes the empty job with it. */
  ownsEmptyJob: boolean;
}

export interface StartMeta {
  jobName: string;
  labels?: Array<{ name: string; color: string }>;
  /** Set by the New job dialog: the job exists only for this upload, so a refused file removes it. */
  ownsEmptyJob?: boolean;
}

export interface StartResult {
  ok: boolean;
  code?: string;
  message?: string;
  /** The refused file's empty job was removed. */
  jobRemoved?: boolean;
  /** The refused file's job was kept because an earlier attempt may have stored a video. */
  jobKept?: boolean;
}

export interface StartedUpload {
  /** Settles once the server accepted the upload (ok), or refused or lost it before that (not ok). */
  accepted: Promise<StartResult>;
  /** Settles when the upload ends: done, failed or cancelled. */
  finished: Promise<StartResult>;
}

export interface UploadManager {
  subscribe(listener: () => void): () => void;
  getSnapshot(): readonly UploadEntry[];
  get(jobId: string): UploadEntry | undefined;
  list(): readonly UploadEntry[];
  start(jobId: string, file: File, meta: StartMeta): StartedUpload;
  retry(jobId: string): Promise<StartResult> | null;
  cancel(jobId: string): void;
  dismiss(jobId: string): void;
}

export interface UploadManagerOptions {
  api: Api;
  auth: AuthProvider;
  baseUrl?: string;
  deps?: DepsOptions;
  queryClient: QueryClient;
  now?: () => number;
}

const running = (entry: UploadEntry) => entry.phase === 'starting' || entry.phase === 'uploading' || entry.phase === 'verifying';
export const isUploadRunning = running;

export function createUploadManager(options: UploadManagerOptions): UploadManager {
  const { api, auth, queryClient } = options;
  const now = options.now ?? (() => Date.now());
  const entries = new Map<string, UploadEntry>();
  const controllers = new Map<string, AbortController>();
  const samples = new Map<string, Array<{ t: number; sent: number }>>();
  // Jobs where an attempt ended after the last byte: remembered even after the entry is gone.
  const maybeStored = new Set<string>();
  const listeners = new Set<() => void>();
  let snapshot: readonly UploadEntry[] = [];

  function emit() {
    trim();
    snapshot = [...entries.values()];
    listeners.forEach((listener) => listener());
  }

  function patch(jobId: string, change: Partial<UploadEntry>) {
    const entry = entries.get(jobId);
    if (!entry) return;
    entries.set(jobId, { ...entry, ...change, mayHoldVideo: maybeStored.has(jobId) });
    emit();
  }

  function trim() {
    const finished = [...entries.values()].filter((entry) => !running(entry));
    for (const old of finished.slice(0, Math.max(0, finished.length - KEEP_FINISHED))) entries.delete(old.jobId);
  }

  function lists() {
    void queryClient.invalidateQueries({ queryKey: jobKeys.lists() });
  }

  function secondsLeft(jobId: string, sent: number, total: number): number | undefined {
    const t = now();
    const list = (samples.get(jobId) ?? []).filter((sample) => t - sample.t <= RATE_WINDOW_MS);
    list.push({ t, sent });
    samples.set(jobId, list);
    const first = list[0]!;
    const span = t - first.t;
    if (span < RATE_MIN_SPAN_MS || sent <= first.sent) return undefined;
    const rate = (sent - first.sent) / span; // bytes per ms
    return Math.max(1, Math.ceil((total - sent) / rate / 1000));
  }

  /** Removes the empty job of a refused file; false when it could not be removed. */
  async function removeEmptyJob(jobId: string): Promise<boolean> {
    try {
      await api.DELETE('/api/v1/jobs/{job_id}', { params: { path: { job_id: jobId } } });
      return true;
    } catch {
      toast.error('The empty job could not be removed. You can delete it from the jobs list.', 'empty-job-not-removed');
      return false;
    }
  }

  async function run(jobId: string, settleAccepted: (result: StartResult) => void, alreadyAccepted: boolean): Promise<StartResult> {
    const entry = entries.get(jobId)!;
    const file = entry.file;
    const abort = new AbortController();
    controllers.set(jobId, abort);
    samples.delete(jobId);
    let accepted = alreadyAccepted;
    let allSent = false;
    try {
      await uploadInBlocks(file, createUploadDeps(api, jobId, auth, { ...(options.deps ?? {}), ...(options.baseUrl !== undefined ? { baseUrl: options.baseUrl } : {}) }), {
        signal: abort.signal,
        onStarted: () => {
          accepted = true;
          patch(jobId, { phase: 'uploading', sent: 0, total: file.size });
          settleAccepted({ ok: true });
        },
        onProgress: (sent, total) => {
          if (sent >= total) {
            allSent = true;
            patch(jobId, { phase: 'verifying', sent: total, total });
          } else {
            const left = secondsLeft(jobId, sent, total);
            patch(jobId, { phase: 'uploading', sent, total, ...(left !== undefined ? { secondsLeft: left } : {}) });
          }
        },
      });
      controllers.delete(jobId);
      const { secondsLeft: _drop, ...rest } = entries.get(jobId)!;
      void _drop;
      entries.set(jobId, { ...rest, phase: 'done', sent: file.size, total: file.size });
      emit();
      void queryClient.invalidateQueries({ queryKey: jobKeys.workspace(jobId) });
      lists();
      if (TOAST_VERDICT) toast.success(`Video ready: ${entry.jobName}`);
      settleAccepted({ ok: true });
      return { ok: true };
    } catch (error) {
      controllers.delete(jobId);
      if (error instanceof UploadCancelled) {
        if (allSent) maybeStored.add(jobId);
        entries.delete(jobId);
        emit();
        lists();
        settleAccepted({ ok: false });
        return { ok: false };
      }
      const described = describeUploadError(error, file.size);
      if (allSent && !(error instanceof UploadRejected) && !isFileRefusal(described.code)) maybeStored.add(jobId);
      const refusal = isFileRefusal(described.code);
      // A refused file takes its empty job with it, unless an earlier attempt may have stored the video.
      const dropJob = refusal && entry.ownsEmptyJob && !maybeStored.has(jobId);
      const keepJob = refusal && entry.ownsEmptyJob && maybeStored.has(jobId);
      if (keepJob) toast.info('The earlier upload may have reached the server, so its job was kept. You can check it in the jobs list.', 'job-kept');
      const outcome = { ...(dropJob ? { jobRemoved: true } : {}), ...(keepJob ? { jobKept: true } : {}) };
      const result: StartResult = { ok: false, message: described.message, ...(described.code !== undefined ? { code: described.code } : {}), ...outcome };
      if (!accepted && entry.ownsEmptyJob) {
        // The dialog shows this one itself, with the form intact: nothing is left in the manager.
        entries.delete(jobId);
        emit();
      } else {
        patch(jobId, { phase: 'error', message: described.message, ...(described.code !== undefined ? { code: described.code } : {}) });
        const unchanged = entries.get(jobId);
        if (unchanged) {
          const { secondsLeft: _drop, ...rest } = unchanged;
          void _drop;
          entries.set(jobId, rest);
          emit();
        }
        // The check's own verdict is announced by the server. Anything else that went wrong after the dialog closed is known only here.
        if (accepted && (!(error instanceof UploadRejected) || TOAST_VERDICT)) {
          toast.error(error instanceof UploadRejected ? `Video refused: ${entry.jobName}` : described.message, `upload-failed:${jobId}`);
        }
      }
      // The caller hears the answer first: removing the job (a second request) must not hold the dialog up.
      settleAccepted(result);
      if (dropJob && (await removeEmptyJob(jobId))) patch(jobId, { refusedAndRemoved: true });
      lists();
      return result;
    }
  }

  function start(jobId: string, file: File, meta: StartMeta): StartedUpload {
    const current = entries.get(jobId);
    if (current && running(current)) {
      const refused: StartResult = { ok: false, message: 'This job already has an upload running.' };
      return { accepted: Promise.resolve(refused), finished: Promise.resolve(refused) };
    }
    // A finished entry for the job is replaced; the "may hold a video" memory stays with the job.
    entries.delete(jobId);
    entries.set(jobId, {
      jobId,
      jobName: meta.jobName,
      ...(meta.labels ? { labels: meta.labels } : {}),
      file,
      phase: 'starting',
      sent: 0,
      total: file.size,
      mayHoldVideo: maybeStored.has(jobId),
      ownsEmptyJob: meta.ownsEmptyJob ?? false,
    });
    emit();
    let settle!: (result: StartResult) => void;
    let settled = false;
    const accepted = new Promise<StartResult>((resolve) => {
      settle = (result) => {
        if (settled) return;
        settled = true;
        resolve(result);
      };
    });
    const finished = run(jobId, settle, false);
    return { accepted, finished };
  }

  function retry(jobId: string): Promise<StartResult> | null {
    const entry = entries.get(jobId);
    if (!entry || entry.phase !== 'error' || entry.refusedAndRemoved || isFileRefusal(entry.code)) return null;
    const { message: _m, code: _c, secondsLeft: _s, ...rest } = entry;
    void _m;
    void _c;
    void _s;
    entries.set(jobId, { ...rest, phase: 'starting', sent: 0 });
    emit();
    // A retry resumes the same server upload; the job already exists, so a failure here is shown on the entry.
    return run(jobId, () => undefined, true);
  }

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    get: (jobId) => entries.get(jobId),
    list: () => snapshot,
    start,
    retry,
    cancel(jobId) {
      controllers.get(jobId)?.abort();
    },
    dismiss(jobId) {
      const entry = entries.get(jobId);
      if (!entry || running(entry)) return;
      entries.delete(jobId);
      emit();
    },
  };
}
