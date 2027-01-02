import { queryOptions } from '@tanstack/react-query';
import { placementSchema, waitingSchema, type Placement, type Waiting } from '@/features/compute/types.ts';
import type { Api } from '@/shared/api/client.ts';
import { parseMetrics, polling, type RunMetrics } from '../runs.ts';

/** The query keys of the run page, so its own invalidations cannot miss a spelling. */
export const runPageKeys = {
  run: (runId: string) => ['training-run-page', runId] as const,
  version: (jobId: string, versionId: string) => ['training-run-page', 'version', jobId, versionId] as const,
};

/** What the run is doing, in the words the page shows: the state machine of `/runs/$runId`. */
export type Phase = 'queued' | 'preparing' | 'training' | 'stopping' | 'finished' | 'failed' | 'stopped' | 'unknown';

/** The server's status words as phases: the one table the page's display and the polling both read. */
export const PHASES: Record<string, Phase> = {
  QUEUED: 'queued',
  STARTING: 'queued',
  RETRYING: 'queued',
  PREPARING: 'preparing',
  TRAINING: 'training',
  CANCELLING: 'stopping',
  COMPLETED: 'finished',
  FAILED: 'failed',
  CANCELLED: 'stopped',
};

/** The phase a status word maps to: an unknown or empty word is 'unknown', never a moving phase. */
export const phaseOf = (status: string | null | undefined): Phase => PHASES[(status ?? '').toUpperCase()] ?? 'unknown';

/** The phases in which a run is still moving: the page re-reads while one of them holds. */
export const MOVING: ReadonlySet<Phase> = new Set<Phase>(['queued', 'preparing', 'training', 'stopping']);

/** One training run in full: its state and times, where it runs, what it was started with and its metrics. */
export interface RunDetail {
  runId: string;
  status: string;
  percent: number;
  error: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  jobId: string | null;
  versionId: string | null;
  modelId: string | null;
  modelPath: string | null;
  published: boolean;
  placement: Placement | null;
  waiting: Waiting | null;
  settings: Record<string, unknown>;
  metrics: RunMetrics;
}

/**
 * One training run, read whole: the states and times the run page shows come from here, and the metrics
 * are parsed the way the results panel reads them. Re-read while the run moves, never when it has ended.
 */
export function runDetailOptions(api: Api, runId: string) {
  return queryOptions<RunDetail, Error, RunDetail, readonly unknown[]>({
    queryKey: runPageKeys.run(runId),
    refetchInterval: (query) => (MOVING.has(phaseOf(query.state.data?.status)) ? polling.ms : false),
    queryFn: async ({ signal }) => {
      const { data } = await api.GET('/api/v1/training-runs/{run_id}', {
        params: { path: { run_id: runId }, query: { include: 'metrics' } },
        signal,
      });
      const run = data as
        | {
            runId?: string;
            status?: string;
            percent?: number;
            error?: string | null;
            startedAt?: string | null;
            finishedAt?: string | null;
            jobId?: string | null;
            versionId?: string | null;
            modelId?: string | null;
            modelPath?: string | null;
            published?: boolean;
            placement?: unknown;
            waiting?: unknown;
            settings?: Record<string, unknown>;
            metrics?: unknown;
          }
        | undefined;
      const placement = run?.placement == null ? null : placementSchema.safeParse(run.placement);
      const waiting = run?.waiting == null ? null : waitingSchema.safeParse(run.waiting);
      return {
        runId: run?.runId ?? runId,
        status: run?.status ?? '',
        percent: run?.percent ?? 0,
        error: run?.error ?? null,
        startedAt: run?.startedAt ?? null,
        finishedAt: run?.finishedAt ?? null,
        jobId: run?.jobId ?? null,
        versionId: run?.versionId ?? null,
        modelId: run?.modelId ?? null,
        modelPath: run?.modelPath ?? null,
        published: run?.published ?? true,
        placement: placement?.success === true ? placement.data : null,
        waiting: waiting?.success === true ? waiting.data : null,
        settings: run?.settings ?? {},
        metrics: parseMetrics(run?.metrics),
      };
    },
  });
}

/** The version a run was trained on: the run's dataset id comes from here, not from the runs list, which only names its newest runs. */
export interface RunVersion {
  datasetId: string;
  versionId: string;
  /** The version's own name, when the API records one. */
  name: string | null;
  /** The dataset's name, when the API records one. */
  datasetName: string | null;
}

/** The run's version, read from the job's version route: the dataset id the run page needs for older runs the list no longer carries. */
export function runVersionOptions(api: Api, jobId: string, versionId: string) {
  return queryOptions<RunVersion, Error, RunVersion, readonly unknown[]>({
    queryKey: runPageKeys.version(jobId, versionId),
    enabled: Boolean(jobId && versionId),
    queryFn: async ({ signal }) => {
      const { data } = await api.GET('/api/v1/jobs/{job_id}/versions/{version_id}', {
        params: { path: { job_id: jobId, version_id: versionId } },
        signal,
      });
      const version = data as { datasetId?: string; versionId?: string; name?: string | null; datasetName?: string | null } | undefined;
      return {
        datasetId: version?.datasetId ?? '',
        versionId: version?.versionId ?? versionId,
        name: version?.name ?? null,
        datasetName: version?.datasetName ?? null,
      };
    },
  });
}
