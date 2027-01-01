import { describe, expect, it } from 'vitest';
import { runAgainLink, runLink, type RunRef } from './runLinks.ts';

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

describe('runAgainLink', () => {
  it('starts tracking, re-annotation and a quality check on the job’s track step', () => {
    expect(runAgainLink(ref({ kind: 'tracking', jobId: '2' }))).toEqual({ to: '/jobs/$jobId/track', params: { jobId: '2' } });
    expect(runAgainLink(ref({ kind: 'reanchor', jobId: '2' }))).toEqual({ to: '/jobs/$jobId/track', params: { jobId: '2' } });
    expect(runAgainLink(ref({ kind: 'quality', jobId: '2' }))).toEqual({ to: '/jobs/$jobId/track', params: { jobId: '2' } });
    // With no job there is nothing to start from.
    expect(runAgainLink(ref({ kind: 'tracking', jobId: '' }))).toBeNull();
  });

  it('starts a try-out or a model export on the models list', () => {
    expect(runAgainLink(ref({ kind: 'prediction' }))).toEqual({ to: '/models' });
    expect(runAgainLink(ref({ kind: 'model-export' }))).toEqual({ to: '/models' });
  });

  it('starts training on the version’s train option, naming the session with ?from=', () => {
    expect(runAgainLink(ref({ kind: 'training', datasetId: 'ds_1', versionId: 'dsv_1', runId: 'r1', trainingRunId: 'tr1' }))).toEqual({
      to: '/datasets/$datasetId/$versionId/$optionId',
      params: { datasetId: 'ds_1', versionId: 'dsv_1', optionId: 'train' },
      search: { from: 'tr1' },
    });
    // With no training run id the run id stands in.
    expect(runAgainLink(ref({ kind: 'training', datasetId: 'ds_1', versionId: 'dsv_1' }))).toEqual({
      to: '/datasets/$datasetId/$versionId/$optionId',
      params: { datasetId: 'ds_1', versionId: 'dsv_1', optionId: 'train' },
      search: { from: 'r1' },
    });
    // Without the dataset or the version there is nothing to start from.
    expect(runAgainLink(ref({ kind: 'training', datasetId: 'ds_1', jobId: '2' }))).toBeNull();
  });

  it('starts an export or an evaluation on the version’s option', () => {
    expect(runAgainLink(ref({ kind: 'export', datasetId: 'ds_1', versionId: 'dsv_1' }))).toEqual({
      to: '/datasets/$datasetId/$versionId/$optionId',
      params: { datasetId: 'ds_1', versionId: 'dsv_1', optionId: 'export' },
    });
    expect(runAgainLink(ref({ kind: 'evaluation', datasetId: 'ds_1', versionId: 'dsv_1' }))).toEqual({
      to: '/datasets/$datasetId/$versionId/$optionId',
      params: { datasetId: 'ds_1', versionId: 'dsv_1', optionId: 'evaluate-model' },
    });
    expect(runAgainLink(ref({ kind: 'export', jobId: '2' }))).toBeNull();
  });

  it('has no Run again for a kind that is not one of the eight', () => {
    expect(runAgainLink(ref({ kind: 'publish', datasetId: 'ds_1', versionId: 'dsv_1' }))).toBeNull();
    expect(runAgainLink(ref({ kind: 'something-new' }))).toBeNull();
  });
});