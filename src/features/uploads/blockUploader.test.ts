import { describe, it, expect, vi } from 'vitest';
import {
  UploadCancelled, UploadHttpError, UploadRejected, uploadInBlocks,
  type UploadDeps, type UploadStatus, type UploadTicket,
} from './blockUploader.ts';

const BLOCK = 100;

function ticket(overrides: Partial<UploadTicket> = {}): UploadTicket {
  return {
    uploadId: 'u1.mp4', expiresAt: '', blockSizeBytes: BLOCK,
    maxConcurrency: 4, sizeBytes: 0, resumed: false, ...overrides,
  };
}

interface Harness {
  deps: UploadDeps;
  sent: number[];
  sleeps: number[];
  maxInFlight: () => number;
  completed: Array<{ uploadId: string; contentType: string }>;
  renewals: () => number;
}

/** A fake API. `plan` can make a block's first attempts fail. */
function harness(opts: {
  stored?: number[];
  failures?: Record<number, (UploadHttpError | Error)[]>;
  verdicts?: UploadStatus[];
  concurrency?: number;
} = {}): Harness {
  const sent: number[] = [];
  const completed: Array<{ uploadId: string; contentType: string }> = [];
  let inFlight = 0;
  let peak = 0;
  let renewals = 0;
  const failures = { ...(opts.failures ?? {}) };
  const verdicts = [...(opts.verdicts ?? [{ uploadId: 'u1.mp4', status: 'ready' }])];
  const sleeps: number[] = [];
  let clock = 0;

  const deps: UploadDeps = {
    createUpload: async () => ticket({ maxConcurrency: opts.concurrency ?? 4, resumed: !!opts.stored?.length }),
    renewLink: async () => { renewals += 1; return ticket(); },
    listStoredBlocks: async () => opts.stored ?? [],
    putBlock: async (_uploadId, index, body, onBytes) => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      try {
        await Promise.resolve();
        const queue = failures[index];
        if (queue?.length) throw queue.shift();
        expect(body.size).toBeGreaterThan(0);
        onBytes(body.size);
        sent.push(index);
      } finally {
        inFlight -= 1;
      }
    },
    complete: async (uploadId, contentType) => { completed.push({ uploadId, contentType }); return { uploadId: 'u1.mp4', status: 'probing' }; },
    status: async () => verdicts.shift() ?? { uploadId: 'u1.mp4', status: 'ready' },
    sleep: async (ms) => { sleeps.push(ms); clock += 1000; },
    now: () => clock,
  };
  return { deps, sent, sleeps, maxInFlight: () => peak, completed, renewals: () => renewals };
}

const fileOf = (size: number) => new File([new Uint8Array(size)], 'clip.mp4', { type: 'video/mp4' });

describe('uploadInBlocks', () => {
  it('sends every block once, bounded by the allowed parallelism, and completes with the content type', async () => {
    const h = harness({ concurrency: 3 });
    await uploadInBlocks(fileOf(1050), h.deps); // 11 blocks (the last one is 50 bytes)
    expect([...h.sent].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(h.maxInFlight()).toBeLessThanOrEqual(3);
    expect(h.completed).toEqual([{ uploadId: 'u1.mp4', contentType: 'video/mp4' }]);
  });

  it('resumes: blocks the API already holds are not sent again', async () => {
    const h = harness({ stored: [0, 1, 2, 5] });
    await uploadInBlocks(fileOf(800), h.deps); // 8 blocks
    expect([...h.sent].sort((a, b) => a - b)).toEqual([3, 4, 6, 7]);
    expect(h.completed).toHaveLength(1); // the API commits the whole file itself
  });

  it('reports monotonic progress that ends at the full size', async () => {
    const h = harness({ concurrency: 2 });
    const seen: number[] = [];
    await uploadInBlocks(fileOf(500), h.deps, { onProgress: (sent) => seen.push(sent), progressIntervalMs: 0 });
    expect(seen[0]).toBe(0);
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
    expect(seen[seen.length - 1]).toBe(500);
  });

  it('counts resumed blocks toward progress from the start', async () => {
    const h = harness({ stored: [0, 1, 2] });
    const seen: number[] = [];
    await uploadInBlocks(fileOf(500), h.deps, { onProgress: (sent) => seen.push(sent), progressIntervalMs: 0 });
    expect(seen[0]).toBe(300);
  });

  it('retries a block that fails transiently', async () => {
    const h = harness({ failures: { 1: [new Error('network'), new Error('network')] } });
    await uploadInBlocks(fileOf(300), h.deps);
    expect(h.sent.filter((i) => i === 1)).toHaveLength(1);
    expect(h.completed).toHaveLength(1);
  });

  it('renews an expired link and carries on', async () => {
    const h = harness({ failures: { 0: [new UploadHttpError(403, 'expired')] } });
    await uploadInBlocks(fileOf(300), h.deps);
    expect(h.renewals()).toBe(1);
    expect(h.sent).toContain(0);
  });

  it('slows down when the service throttles', async () => {
    const h = harness({ concurrency: 6, failures: { 0: [new UploadHttpError(503, 'busy')] } });
    await uploadInBlocks(fileOf(1200), h.deps);
    expect(h.sent.length).toBe(12);
  });

  it('waits exactly the Retry-After a 429 names, and then the block goes through', async () => {
    const h = harness({ failures: { 0: [new UploadHttpError(429, 'slow down', { retryAfterMs: 42000 })] } });
    await uploadInBlocks(fileOf(300), h.deps);
    expect(h.sleeps).toContain(42000);
    expect(h.sent).toContain(0);
    expect(h.completed).toHaveLength(1);
  });

  it('keeps waiting through 429s with Retry-After even past the attempt limit', async () => {
    const h = harness({ failures: { 0: Array.from({ length: 8 }, () => new UploadHttpError(429, 'slow down', { retryAfterMs: 42000 })) } });
    await uploadInBlocks(fileOf(300), h.deps, { maxAttempts: 3 });
    expect(h.sleeps.filter((ms) => ms === 42000)).toHaveLength(8);
    expect(h.sent).toContain(0);
    expect(h.completed).toHaveLength(1);
  });

  it('gives up on a block that answers 429 with Retry-After more than 30 times', async () => {
    const h = harness({ failures: { 0: Array.from({ length: 40 }, () => new UploadHttpError(429, 'slow down', { retryAfterMs: 42000 })) } });
    await expect(uploadInBlocks(fileOf(300), h.deps)).rejects.toThrow('slow down');
    expect(h.sleeps.filter((ms) => ms === 42000)).toHaveLength(30);
    expect(h.completed).toHaveLength(0);
  });

  it('still uses up the attempts on a 429 without Retry-After', async () => {
    const h = harness({ failures: { 0: Array.from({ length: 10 }, () => new UploadHttpError(429, 'slow down')) } });
    await expect(uploadInBlocks(fileOf(300), h.deps, { maxAttempts: 3 })).rejects.toThrow('slow down');
    expect(h.completed).toHaveLength(0);
  });

  it('fails when a block keeps failing', async () => {
    const h = harness({ failures: { 1: Array.from({ length: 10 }, () => new Error('down')) } });
    await expect(uploadInBlocks(fileOf(300), h.deps, { maxAttempts: 3 })).rejects.toThrow('down');
    expect(h.completed).toHaveLength(0); // never completes a partial file
  });

  it('does not retry a request the server rejected for good', async () => {
    const h = harness({ failures: { 0: [new UploadHttpError(400, 'bad block'), new UploadHttpError(400, 'bad block')] } });
    await expect(uploadInBlocks(fileOf(200), h.deps)).rejects.toThrow('bad block');
  });

  it('can be cancelled', async () => {
    const h = harness();
    const controller = new AbortController();
    controller.abort();
    await expect(uploadInBlocks(fileOf(300), h.deps, { signal: controller.signal })).rejects.toBeInstanceOf(UploadCancelled);
    expect(h.sent).toHaveLength(0);
  });

  it('asks the server to drop the upload when the user cancels mid-way', async () => {
    const h = harness();
    const cancel = vi.fn(async () => undefined);
    h.deps.cancel = cancel;
    const controller = new AbortController();
    h.deps.putBlock = (_uploadId, _index, _body, _onBytes, signal) =>
      new Promise<void>((_resolve, reject) => {
        controller.abort(); // the user presses Cancel while a block is in flight
        signal.addEventListener('abort', () => reject(new UploadCancelled()));
        if (signal.aborted) reject(new UploadCancelled());
      });
    await expect(uploadInBlocks(fileOf(300), h.deps, { signal: controller.signal })).rejects.toBeInstanceOf(UploadCancelled);
    expect(cancel).toHaveBeenCalledWith('u1.mp4');
  });

  it('does not cancel on the server when the upload fails for another reason', async () => {
    const h = harness({ failures: { 0: [new UploadHttpError(400, 'bad block')] } });
    const cancel = vi.fn(async () => undefined);
    h.deps.cancel = cancel;
    await expect(uploadInBlocks(fileOf(200), h.deps)).rejects.toThrow('bad block');
    expect(cancel).not.toHaveBeenCalled();
  });

  it('waits through probing and finishes when the video is ready', async () => {
    const h = harness({ verdicts: [{ uploadId: 'u1.mp4', status: 'probing' }, { uploadId: 'u1.mp4', status: 'ready' }] });
    expect(await uploadInBlocks(fileOf(200), h.deps)).toEqual({ uploadId: 'u1.mp4' });
  });

  it('surfaces the reason when the check rejects the video', async () => {
    const h = harness({
      verdicts: [{ uploadId: 'u1.mp4', status: 'rejected', reasonCode: 'upload.invalid_codec', reason: 'Unsupported codec.' }],
    });
    const error = await uploadInBlocks(fileOf(200), h.deps).catch((e) => e);
    expect(error).toBeInstanceOf(UploadRejected);
    expect(error.code).toBe('upload.invalid_codec');
    expect(error.message).toBe('Unsupported codec.');
  });

  it('gives up waiting for the check after the timeout', async () => {
    const h = harness({ verdicts: Array.from({ length: 50 }, () => ({ uploadId: 'u1.mp4', status: 'probing' })) });
    await expect(uploadInBlocks(fileOf(200), h.deps, { verifyTimeoutMs: 5000 })).rejects.toThrow(/taking too long/);
  });
});
