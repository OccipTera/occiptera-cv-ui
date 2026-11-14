import { describe, it, expect, vi } from 'vitest';
import {
  UploadCancelled, UploadHttpError, UploadRejected, blockId, blockListXml, parseStoredBlocks, uploadInBlocks,
  type UploadDeps, type UploadStatus, type UploadTicket,
} from './blockUploader.ts';

const BLOCK = 100;

function ticket(overrides: Partial<UploadTicket> = {}): UploadTicket {
  return {
    uploadId: 'u1.mp4', blobUrl: 'https://blob/u1?sas=1', expiresAt: '', blockSizeBytes: BLOCK,
    maxConcurrency: 4, sizeBytes: 0, resumed: false, ...overrides,
  };
}

interface Harness {
  deps: UploadDeps;
  sent: number[];
  maxInFlight: () => number;
  committed: number[][];
  renewals: () => number;
}

/** A fake storage + API. `plan` can make a block's first attempts fail. */
function harness(opts: {
  stored?: number[];
  failures?: Record<number, (UploadHttpError | Error)[]>;
  verdicts?: UploadStatus[];
  concurrency?: number;
} = {}): Harness {
  const sent: number[] = [];
  const committed: number[][] = [];
  let inFlight = 0;
  let peak = 0;
  let renewals = 0;
  const failures = { ...(opts.failures ?? {}) };
  const verdicts = [...(opts.verdicts ?? [{ uploadId: 'u1.mp4', status: 'ready' }])];
  let clock = 0;

  const deps: UploadDeps = {
    createUpload: async () => ticket({ maxConcurrency: opts.concurrency ?? 4, resumed: !!opts.stored?.length }),
    renewLink: async () => { renewals += 1; return ticket({ blobUrl: `https://blob/u1?sas=${renewals + 1}` }); },
    listStoredBlocks: async () => opts.stored ?? [],
    putBlock: async (_url, index, body, onBytes) => {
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
    putBlockList: async (_url, indexes) => { committed.push(indexes); },
    complete: async () => ({ uploadId: 'u1.mp4', status: 'probing' }),
    status: async () => verdicts.shift() ?? { uploadId: 'u1.mp4', status: 'ready' },
    sleep: async () => { clock += 1000; },
    now: () => clock,
  };
  return { deps, sent, maxInFlight: () => peak, committed, renewals: () => renewals };
}

const fileOf = (size: number) => new File([new Uint8Array(size)], 'clip.mp4', { type: 'video/mp4' });

describe('block ids and lists', () => {
  it('encodes fixed-width ids and round-trips the stored-block listing', () => {
    expect(atob(blockId(7))).toBe('000007');
    const xml = `<BlockList><UncommittedBlocks><Block><Name>${blockId(0)}</Name><Size>1</Size></Block><Block><Name>${blockId(12)}</Name></Block></UncommittedBlocks></BlockList>`;
    expect(parseStoredBlocks(xml)).toEqual([0, 12]);
    expect(parseStoredBlocks('<BlockList/>')).toEqual([]);
  });

  it('commits blocks in order', () => {
    expect(blockListXml([0, 1])).toContain(`<Latest>${blockId(0)}</Latest><Latest>${blockId(1)}</Latest>`);
  });
});

describe('uploadInBlocks', () => {
  it('sends every block once, bounded by the allowed parallelism, and commits them in order', async () => {
    const h = harness({ concurrency: 3 });
    await uploadInBlocks(fileOf(1050), h.deps); // 11 blocks (the last one is 50 bytes)
    expect([...h.sent].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(h.maxInFlight()).toBeLessThanOrEqual(3);
    expect(h.committed).toEqual([[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]]);
  });

  it('resumes: blocks the server already holds are not sent again', async () => {
    const h = harness({ stored: [0, 1, 2, 5] });
    await uploadInBlocks(fileOf(800), h.deps); // 8 blocks
    expect([...h.sent].sort((a, b) => a - b)).toEqual([3, 4, 6, 7]);
    expect(h.committed[0]).toEqual([0, 1, 2, 3, 4, 5, 6, 7]); // the commit still lists all of them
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
    expect(h.committed).toHaveLength(1);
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

  it('fails when a block keeps failing', async () => {
    const h = harness({ failures: { 1: Array.from({ length: 10 }, () => new Error('down')) } });
    await expect(uploadInBlocks(fileOf(300), h.deps, { maxAttempts: 3 })).rejects.toThrow('down');
    expect(h.committed).toHaveLength(0); // never commits a partial file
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
    h.deps.putBlock = (_url, _index, _body, _onBytes, signal) =>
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
