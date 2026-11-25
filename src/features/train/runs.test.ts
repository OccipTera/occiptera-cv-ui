import { describe, expect, it } from 'vitest';
import { isActiveRun, parseMetrics } from './runs.ts';

const run = (over: Record<string, unknown> = {}) => ({
  runId: 'run-1',
  status: 'COMPLETED',
  percent: 100,
  jobId: '1001',
  modelId: 'yolo26n',
  modelPath: null,
  error: null,
  startedAt: '2026-11-14T01:00:00+00:00',
  finishedAt: '2026-11-14T02:00:00+00:00',
  ...over,
});

describe('the run list', () => {
  it('tells which statuses still move', () => {
    for (const status of ['PREPARING', 'QUEUED', 'STARTING', 'TRAINING', 'CANCELLING']) expect(isActiveRun(run({ status }))).toBe(true);
    for (const status of ['COMPLETED', 'FAILED', 'CANCELLED']) expect(isActiveRun(run({ status }))).toBe(false);
    expect(isActiveRun(null)).toBe(false);
    expect(isActiveRun(undefined)).toBe(false);
  });

});

describe('the per-epoch metrics', () => {
  it('keeps the points it can read and drops the rest', () => {
    const metrics = parseMetrics({
      epochs: [
        { epoch: 1, boxLoss: 1.2, map5095: 0.1 },
        { epoch: 2 },
        'nope',
        { epoch: 3, boxLoss: 0.9, map5095: 0.25 },
      ],
      finalMetrics: { box_loss: 0.9, map5095: 0.25 },
    });
    expect(metrics.epochs.map((e) => e.epoch)).toEqual([1, 2, 3]);
    expect(metrics.epochs[0]).toEqual({ epoch: 1, boxLoss: 1.2, map5095: 0.1 });
    expect(metrics.epochs[1]).toEqual({ epoch: 2 }); // a point without metrics stays without them
    expect(metrics.finalMetrics).toEqual({ box_loss: 0.9, map5095: 0.25 });
  });

  it('answers empty for an answer it cannot read', () => {
    expect(parseMetrics(null)).toEqual({ epochs: [], finalMetrics: null });
    expect(parseMetrics('nope')).toEqual({ epochs: [], finalMetrics: null });
    expect(parseMetrics({ epochs: 'nope' })).toEqual({ epochs: [], finalMetrics: null });
  });
});
