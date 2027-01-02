import { describe, expect, it } from 'vitest';
import type { HomeRun } from '@/features/jobs/homeRuns.ts';
import { isComparableRun, parsePickIds, parseRunIds, tickReason } from './comparable.ts';

/** A finished training run of ds_1/dsv_1 doing detect, as the runs list carries it. */
const run = (over: Partial<HomeRun> = {}): HomeRun => ({
  runId: 'run-1', jobId: '1001', kind: 'training', state: 'COMPLETED', percent: 100, stage: null, error: null, ended: true, cancellable: false, title: '',
  jobName: 'yolo26n', datasetId: 'ds_1', datasetName: 'segment_sample_DATA', versionId: 'dsv_1', versionName: 'v1', task: 'detect', score: null, scoreName: null,
  placement: null, trainingRunId: 'tr-1', evaluationId: null, exportId: null, predictionId: null, startedAt: null, finishedAt: null, queuedAt: null, currentFrame: null, totalFrames: null, queuePosition: null,
  ...over,
});

describe('isComparableRun', () => {
  it('takes only the finished training runs that carry their id, version, dataset and task', () => {
    expect(isComparableRun(run())).toBe(true);
    expect(isComparableRun(run({ kind: 'evaluation' }))).toBe(false);
    expect(isComparableRun(run({ state: 'RUNNING' }))).toBe(false);
    expect(isComparableRun(run({ trainingRunId: null }))).toBe(false);
    expect(isComparableRun(run({ versionId: null }))).toBe(false);
    expect(isComparableRun(run({ datasetId: null }))).toBe(false);
    expect(isComparableRun(run({ task: null }))).toBe(false);
  });
});

describe('tickReason', () => {
  const first = { datasetId: 'ds_1', versionId: 'dsv_1', task: 'detect' };

  it('leaves every row tickable until the first tick', () => {
    expect(tickReason({ datasetId: 'ds_2', versionId: 'dsv_2', task: 'segment' }, null, 0)).toBeNull();
  });

  it('says the version first, even when the task differs as well', () => {
    expect(tickReason({ datasetId: 'ds_2', versionId: 'dsv_2', task: 'segment' }, first, 1)).toBe('Different dataset version');
  });

  it('says the task once the version matches', () => {
    expect(tickReason({ datasetId: 'ds_1', versionId: 'dsv_1', task: 'segment' }, first, 1)).toBe('Different task: segment');
  });

  it('says the five once the version and the task match and five are ticked', () => {
    expect(tickReason(first, first, 5)).toBe('Five runs at most');
    expect(tickReason(first, first, 4)).toBeNull();
  });
});

describe('the addresses', () => {
  it('parseRunIds takes 2 to 5 safe ids, each once, and nothing else', () => {
    expect(parseRunIds('train-a,train-b')).toEqual(['train-a', 'train-b']);
    expect(parseRunIds('train-a')).toBeNull();
    expect(parseRunIds('a,b,c,d,e,f')).toBeNull();
    expect(parseRunIds('train-a,<script>')).toBeNull();
    expect(parseRunIds('train-a,train-a')).toBeNull();
    expect(parseRunIds(undefined)).toBeNull();
  });

  it('parsePickIds keeps the safe ids, each once, at most five', () => {
    expect(parsePickIds('a,b,a')).toEqual(['a', 'b']);
    expect(parsePickIds('a,<script>,b')).toEqual(['a', 'b']);
    expect(parsePickIds('1,2,3,4,5,6')).toEqual(['1', '2', '3', '4', '5']);
    expect(parsePickIds(undefined)).toEqual([]);
  });
});