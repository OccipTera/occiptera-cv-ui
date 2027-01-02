import { describe, expect, it } from 'vitest';
import { runLink, type RunRef } from './runLinks.ts';

const ref = (over: Partial<RunRef> = {}): RunRef => ({ kind: 'tracking', jobId: '2', runId: 'r1', ...over });

describe('runLink', () => {
  it('opens a tracking run on the job’s track page', () => {
    expect(runLink(ref())).toEqual({ to: '/jobs/$jobId/track', params: { jobId: '2' } });
  });

  it('opens a quality check or a re-annotation on the job’s review page', () => {
    expect(runLink(ref({ kind: 'quality' }))).toEqual({ to: '/jobs/$jobId/review', params: { jobId: '2' } });
    expect(runLink(ref({ kind: 'reanchor' }))).toEqual({ to: '/jobs/$jobId/review', params: { jobId: '2' } });
  });

  it('opens a try-out or a model export on the models list', () => {
    expect(runLink(ref({ kind: 'prediction' }))).toEqual({ to: '/models' });
    expect(runLink(ref({ kind: 'model-export' }))).toEqual({ to: '/models' });
  });

  it('opens a publish on its dataset, on the version when there is one', () => {
    expect(runLink(ref({ kind: 'publish', datasetId: 'ds_1', versionId: 'dsv_1' }))).toEqual({
      to: '/datasets/$datasetId',
      params: { datasetId: 'ds_1' },
      search: { version: 'dsv_1' },
    });
    expect(runLink(ref({ kind: 'publish', datasetId: 'ds_1' }))).toEqual({ to: '/datasets/$datasetId', params: { datasetId: 'ds_1' } });
  });

  it('opens training on the version’s train option, naming the session', () => {
    expect(runLink(ref({ kind: 'training', datasetId: 'ds_1', versionId: 'dsv_1', runId: 'r1', trainingRunId: 'tr1' }))).toEqual({
      to: '/datasets/$datasetId/$versionId/$optionId',
      params: { datasetId: 'ds_1', versionId: 'dsv_1', optionId: 'train' },
      search: { run: 'tr1' },
    });
    // With no training run id the run id stands in.
    expect(runLink(ref({ kind: 'training', datasetId: 'ds_1', versionId: 'dsv_1' }))).toEqual({
      to: '/datasets/$datasetId/$versionId/$optionId',
      params: { datasetId: 'ds_1', versionId: 'dsv_1', optionId: 'train' },
      search: { run: 'r1' },
    });
  });

  it('opens an export on the version’s export option and an evaluation on its evaluate-model option', () => {
    expect(runLink(ref({ kind: 'export', datasetId: 'ds_1', versionId: 'dsv_1' }))).toEqual({
      to: '/datasets/$datasetId/$versionId/$optionId',
      params: { datasetId: 'ds_1', versionId: 'dsv_1', optionId: 'export' },
    });
    expect(runLink(ref({ kind: 'evaluation', datasetId: 'ds_1', versionId: 'dsv_1', evaluationId: 'ev1' }))).toEqual({
      to: '/datasets/$datasetId/$versionId/$optionId',
      params: { datasetId: 'ds_1', versionId: 'dsv_1', optionId: 'evaluate-model' },
      search: { evaluation: 'ev1' },
    });
  });

  it('falls back to the job when a dataset kind has no dataset or no version', () => {
    expect(runLink(ref({ kind: 'publish', jobId: '2' }))).toEqual({ to: '/jobs/$jobId/track', params: { jobId: '2' } });
    expect(runLink(ref({ kind: 'training', datasetId: 'ds_1', jobId: '2' }))).toEqual({ to: '/jobs/$jobId/track', params: { jobId: '2' } });
    expect(runLink(ref({ kind: 'tracking', jobId: '' }))).toEqual({ to: '/models' });
  });
});