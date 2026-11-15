import { describe, expect, it } from 'vitest';
import { currentRun, isActiveRun, newestFirst, parseMetrics, parseRuns, runLabel } from './runs.ts';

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
  it('drops the entries the server does not describe, and keeps the rest', () => {
    const runs = parseRuns([run(), { runId: 'nope' }, null, 42, { ...run({ runId: 'run-2' }), status: 'TRAINING' }]);
    expect(runs.map((r) => r.runId)).toEqual(['run-1', 'run-2']);
    expect(parseRuns('not a list')).toEqual([]);
    expect(parseRuns(null)).toEqual([]);
  });

  it('keeps the optional fields as sent, and drops a value of the wrong type', () => {
    const [minimal] = parseRuns([{ runId: 'run-1', status: 'COMPLETED' }]);
    expect(minimal).toEqual({ runId: 'run-1', status: 'COMPLETED' }); // nothing is invented
    const [nulled] = parseRuns([{ runId: 'run-1', status: 'COMPLETED', percent: null, error: null, startedAt: null }]);
    expect(nulled).toEqual({ runId: 'run-1', status: 'COMPLETED', percent: null, error: null, startedAt: null });
    const [wrong] = parseRuns([{ runId: 'run-1', status: 'COMPLETED', percent: 'fifty' }]);
    expect(wrong).toEqual({ runId: 'run-1', status: 'COMPLETED', percent: 0 }); // the schema's fallback
  });

  it('orders the runs newest first, with the run id breaking ties', () => {
    const older = run({ runId: 'run-1', startedAt: '2026-11-13T01:00:00+00:00' });
    const newer = run({ runId: 'run-2', startedAt: '2026-11-14T01:00:00+00:00' });
    const tiedA = run({ runId: 'run-a', startedAt: '2026-11-14T01:00:00+00:00' });
    const tiedB = run({ runId: 'run-b', startedAt: '2026-11-14T01:00:00+00:00' });
    const noTime = run({ runId: 'run-0', startedAt: null });
    expect(newestFirst([older, noTime, tiedA, newer, tiedB]).map((r) => r.runId)).toEqual(['run-b', 'run-a', 'run-2', 'run-1', 'run-0']);
    expect(newestFirst([older, newer])).not.toBe([older, newer]); // a new array, the input is not sorted in place
  });

  it('tells which statuses still move', () => {
    for (const status of ['PREPARING', 'QUEUED', 'STARTING', 'TRAINING', 'CANCELLING']) expect(isActiveRun(run({ status }))).toBe(true);
    for (const status of ['COMPLETED', 'FAILED', 'CANCELLED']) expect(isActiveRun(run({ status }))).toBe(false);
    expect(isActiveRun(null)).toBe(false);
    expect(isActiveRun(undefined)).toBe(false);
  });

  it('shows the run in progress, else the newest', () => {
    const older = run({ runId: 'run-1', startedAt: '2026-11-13T01:00:00+00:00' });
    const active = run({ runId: 'run-2', status: 'TRAINING', startedAt: '2026-11-14T01:00:00+00:00' });
    const newest = run({ runId: 'run-3', startedAt: '2026-11-15T01:00:00+00:00' });
    expect(currentRun([older, active])?.runId).toBe('run-2'); // in progress wins over the newest
    expect(currentRun([older, active, newest])?.runId).toBe('run-2');
    expect(currentRun([older, newest])?.runId).toBe('run-3');
    expect(currentRun([])).toBeNull();
  });
});

describe('the run labels', () => {
  it('names the epoch a training run has reached', () => {
    expect(runLabel(run({ status: 'TRAINING' }), [])).toBe('Training…');
    expect(runLabel(run({ status: 'TRAINING' }), [{ epoch: 7, boxLoss: 1, map5095: 0.1 }])).toBe('Training, epoch 7 done');
  });

  it('translates the other statuses, and shows the raw one it does not know', () => {
    expect(runLabel(run({ status: 'COMPLETED' }), [])).toBe('Training finished');
    expect(runLabel(run({ status: 'FAILED' }), [])).toBe('Training failed');
    expect(runLabel(run({ status: 'CANCELLED' }), [])).toBe('Training was cancelled');
    expect(runLabel(run({ status: 'QUEUED' }), [])).toBe('Waiting for a GPU worker');
    expect(runLabel(run({ status: 'SOMETHING NEW' }), [])).toBe('SOMETHING NEW');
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
