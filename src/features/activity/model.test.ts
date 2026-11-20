import { describe, expect, it } from 'vitest';
import { openTarget } from './model.ts';

describe('where Open goes for training and export', () => {
  const base = { runId: 'R', datasetId: 'ds_1', versionId: 'dsv_1' };
  it('opens a finished model on its page, and a running or failed training run on the version\'s Train page', () => {
    expect(openTarget({ ...base, kind: 'training', state: 'COMPLETED' })).toEqual({ to: 'model', runId: 'R' });
    expect(openTarget({ ...base, kind: 'training', state: 'FAILED' })).toEqual({ to: 'option', datasetId: 'ds_1', versionId: 'dsv_1', optionId: 'train' });
  });
  it('opens an export on the version\'s Export page, and falls back to the Datasets page when the dataset is not known', () => {
    expect(openTarget({ ...base, kind: 'export', state: 'COMPLETED' })).toEqual({ to: 'option', datasetId: 'ds_1', versionId: 'dsv_1', optionId: 'export' });
    expect(openTarget({ runId: 'R', kind: 'export', state: 'COMPLETED' })).toEqual({ to: 'datasets' });
  });
  it('keeps tracking and quality on the job', () => {
    expect(openTarget({ runId: 'R', kind: 'tracking', state: 'FAILED' })).toEqual({ to: 'track' });
    expect(openTarget({ runId: 'R', kind: 'quality', state: 'COMPLETED' })).toEqual({ to: 'review' });
  });
});
