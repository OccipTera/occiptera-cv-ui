/**
 * Resumable block upload through the API.
 *
 * The file is cut into blocks that go to the API in parallel, so a 20 GB video
 * uploads at the user's line speed, a dropped connection costs only the blocks
 * in flight, and memory stays at a few blocks (slices read from disk on demand).
 * No storage address ever reaches the browser: the API stages each block and
 * commits the file itself when the upload completes. Every outside effect is
 * injected through `UploadDeps`, so the engine is tested without a network.
 */

export interface UploadTicket {
  uploadId: string;
  expiresAt: string;
  blockSizeBytes: number;
  maxConcurrency: number;
  sizeBytes: number;
  resumed: boolean;
}

export interface UploadStatus {
  uploadId: string;
  status: 'uploading' | 'probing' | 'ready' | 'rejected' | string;
  reasonCode?: string | null;
  reason?: string | null;
}

export interface UploadHttpErrorInfo {
  code?: string;
  traceId?: string;
  retryAfterMs?: number;
}

export class UploadHttpError extends Error {
  status: number;
  code?: string;
  traceId?: string;
  retryAfterMs?: number;
  constructor(status: number, message: string, info: UploadHttpErrorInfo = {}) {
    super(message);
    this.status = status;
    this.code = info.code;
    this.traceId = info.traceId;
    this.retryAfterMs = info.retryAfterMs;
  }
}

/** The request got no answer at all (a network error or a timeout). */
export class UploadNetworkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UploadNetworkError';
  }
}

export class UploadCancelled extends Error {
  constructor() {
    super('Upload cancelled');
  }
}

/** The upload was refused or failed in a way retrying cannot fix. */
export class UploadRejected extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export interface UploadDeps {
  createUpload(file: { name: string; size: number }): Promise<UploadTicket>;
  renewLink(uploadId: string): Promise<UploadTicket>;
  /** Indexes of blocks the API already holds (uncommitted) for this upload. */
  listStoredBlocks(uploadId: string): Promise<number[]>;
  putBlock(uploadId: string, index: number, body: Blob, onBytes: (sent: number) => void, signal: AbortSignal): Promise<void>;
  /** Finish the upload: the API commits the staged blocks, then checks the video. */
  complete(uploadId: string, contentType: string): Promise<UploadStatus>;
  status(uploadId: string): Promise<UploadStatus>;
  /** Remove the upload on the server (best effort; called when the user cancels). */
  cancel?(uploadId: string): Promise<void>;
  sleep(ms: number, signal: AbortSignal): Promise<void>;
  now(): number;
}

interface UploadOptions {
  onProgress?: (bytesSent: number, totalBytes: number) => void;
  signal?: AbortSignal;
  /** Retries per block before the upload fails. */
  maxAttempts?: number;
  /** How long to wait for the server-side check after the last byte. */
  verifyTimeoutMs?: number;
  /** Lower bound for the progress callback interval. */
  progressIntervalMs?: number;
  /** Called once, right after the server accepted the upload (the create step succeeded) and before any byte is sent. */
  onStarted?: (ticket: UploadTicket) => void;
}

interface UploadResult {
  uploadId: string;
}

function throwIfCancelled(signal: AbortSignal): void {
  if (signal.aborted) throw new UploadCancelled();
}

function jitter(ms: number): number {
  return ms * (0.5 + Math.random() * 0.5);
}

/** Auth errors on a block mean the upload link expired; throttling means slow down. */
function classify(error: unknown): 'expired' | 'throttled' | 'retry' | 'fatal' {
  if (error instanceof UploadCancelled) return 'fatal';
  if (error instanceof UploadHttpError) {
    if (error.status === 403 || error.status === 401) return 'expired';
    if (error.status === 429 || error.status === 503) return 'throttled';
    if (error.status >= 400 && error.status < 500) return 'fatal';
  }
  return 'retry';
}

export async function uploadInBlocks(
  file: File,
  deps: UploadDeps,
  options: UploadOptions = {},
): Promise<UploadResult> {
  const controller = new AbortController();
  const outer = options.signal;
  const onOuterAbort = () => controller.abort();
  if (outer?.aborted) throw new UploadCancelled();
  outer?.addEventListener('abort', onOuterAbort);
  const signal = controller.signal;
  const maxAttempts = options.maxAttempts ?? 5;
  const progressInterval = options.progressIntervalMs ?? 250;

  let startedId: string | null = null;
  try {
    let ticket = await deps.createUpload({ name: file.name, size: file.size });
    startedId = ticket.uploadId;
    options.onStarted?.(ticket);
    const total = file.size;
    const blockSize = ticket.blockSizeBytes;
    const blockCount = Math.max(1, Math.ceil(total / blockSize));

    // Resume: whatever the API already holds is not sent again. A new upload has nothing stored yet, so only a resumed one is asked.
    const stored = new Set(ticket.resumed ? await deps.listStoredBlocks(ticket.uploadId).catch(() => [] as number[]) : []);
    const pending: number[] = [];
    for (let i = 0; i < blockCount; i += 1) if (!stored.has(i)) pending.push(i);

    const sizeOf = (i: number) => Math.min(blockSize, total - i * blockSize);
    const acknowledged = new Set(stored);
    const inFlight = new Map<number, number>();
    let lastReport = 0;

    const report = (force = false): void => {
      if (!options.onProgress) return;
      const t = deps.now();
      if (!force && t - lastReport < progressInterval) return;
      lastReport = t;
      let sent = 0;
      for (const i of acknowledged) sent += sizeOf(i);
      for (const bytes of inFlight.values()) sent += bytes;
      options.onProgress(Math.min(sent, total), total);
    };
    report(true);

    // Adaptive parallelism: back off when the service throttles, recover slowly.
    const maxConcurrency = Math.max(1, ticket.maxConcurrency);
    let concurrency = maxConcurrency;
    let calm = 0;
    let renewing: Promise<void> | null = null;

    const renew = async (): Promise<void> => {
      renewing ??= deps
        .renewLink(ticket.uploadId)
        .then((fresh) => { ticket = fresh; })
        .finally(() => { renewing = null; });
      await renewing;
    };

    const sendBlock = async (index: number): Promise<void> => {
      const body = file.slice(index * blockSize, index * blockSize + sizeOf(index));
      let attempt = 0;
      let rateWaits = 0;
      for (;;) {
        throwIfCancelled(signal);
        try {
          inFlight.set(index, 0);
          await deps.putBlock(ticket.uploadId, index, body, (sent) => { inFlight.set(index, sent); report(); }, signal);
          inFlight.delete(index);
          acknowledged.add(index);
          calm += 1;
          if (calm >= 10 && concurrency < maxConcurrency) { concurrency += 1; calm = 0; }
          report();
          return;
        } catch (error) {
          inFlight.delete(index);
          throwIfCancelled(signal);
          const kind = classify(error);
          if (kind === 'throttled' && error instanceof UploadHttpError && error.status === 429 && error.retryAfterMs !== undefined) {
            // The server said how long to wait: honour it as-is instead of spending a retry on it.
            rateWaits += 1;
            if (rateWaits > 30) throw error;
            concurrency = Math.max(1, Math.floor(concurrency / 2));
            calm = 0;
            await deps.sleep(Math.min(Math.max(error.retryAfterMs, 1000), 120_000), signal);
            continue;
          }
          attempt += 1;
          if (kind === 'fatal' || attempt >= maxAttempts) throw error;
          if (kind === 'expired') {
            await renew();
          } else if (kind === 'throttled') {
            concurrency = Math.max(1, Math.floor(concurrency / 2));
            calm = 0;
          }
          await deps.sleep(jitter(Math.min(30_000, 500 * 2 ** attempt)), signal);
        }
      }
    };

    // A small pool whose width can shrink and grow while it runs.
    let cursor = 0;
    let failure: unknown;
    let active = 0;
    await new Promise<void>((resolve, reject) => {
      const pump = (): void => {
        if (failure) return;
        while (active < concurrency && cursor < pending.length) {
          const index = pending[cursor]!;
          cursor += 1;
          active += 1;
          sendBlock(index)
            .then(() => { active -= 1; pump(); })
            .catch((error) => {
              active -= 1;
              if (!failure) { failure = error; controller.abort(); }
              if (active === 0) reject(failure);
            });
        }
        if (active === 0 && cursor >= pending.length && !failure) resolve();
        if (active === 0 && failure) reject(failure);
      };
      pump();
    });
    report(true);

    // The API commits the staged blocks itself (the browser never sees the block list), then checks the video.
    const started = await deps.complete(ticket.uploadId, file.type || 'video/mp4');
    return await waitForVerdict(ticket.uploadId, started, deps, signal, options.verifyTimeoutMs ?? 10 * 60_000);
  } catch (error) {
    // The user cancelled: ask the server to drop the upload and its stored
    // blocks instead of leaving them until the clean-up rule runs.
    if (error instanceof UploadCancelled && outer?.aborted && startedId && deps.cancel) {
      await deps.cancel(startedId).catch((): void => undefined);
    }
    throw error;
  } finally {
    outer?.removeEventListener('abort', onOuterAbort);
  }
}

async function waitForVerdict(
  uploadId: string,
  first: UploadStatus,
  deps: UploadDeps,
  signal: AbortSignal,
  timeoutMs: number,
): Promise<UploadResult> {
  const deadline = deps.now() + timeoutMs;
  let current = first;
  let delay = 700;
  for (;;) {
    if (current.status === 'ready') return { uploadId };
    if (current.status === 'rejected') {
      throw new UploadRejected(current.reasonCode ?? 'upload.rejected', current.reason ?? 'The video was rejected.');
    }
    if (deps.now() > deadline) throw new Error('The video check is taking too long. Check the job in a moment.');
    // A cancel that landed while a request was in flight: the sleep below only hears a later one.
    throwIfCancelled(signal);
    await deps.sleep(delay, signal);
    delay = Math.min(delay * 1.4, 3000);
    current = await deps.status(uploadId);
  }
}
