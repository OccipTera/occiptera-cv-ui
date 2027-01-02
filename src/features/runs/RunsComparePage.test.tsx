import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, it } from 'vitest';
import contractFixture from '@/test/fixtures/training-contract.json';
import comparisonFixture from '@/test/fixtures/training-comparison.json';
import modelsFixture from '@/test/fixtures/training-models.json';
import { json, mockApi } from '@/test/mockApi.ts';
import { renderApp } from '@/test/renderApp.tsx';

// The charts are a lazy chunk; load it once up front so a loaded machine does not time the first test out.
beforeAll(() => import('@/shared/charts/ChartImpl.tsx'));

const version = {
  versionId: 'dsv_3', jobId: '1001', datasetId: 'ds_1', number: 3, name: 'v3', notes: '', createdAt: '2026-11-18T10:00:00+00:00',
  state: 'ready', error: null, frameCount: 3200, classCounts: { '0': 50 }, split: { train: 2560, val: 640 },
};

/** One finished training run of the version, as the runs list carries it. */
function runRow(trainingRunId: string) {
  return {
    runId: trainingRunId, jobId: '1001', kind: 'training', state: 'COMPLETED', percent: 100, stage: null, error: null, ended: true, cancellable: false, title: '',
    jobName: 'yolo26s', datasetId: 'ds_1', datasetName: 'Parking lot cams', versionId: 'dsv_3', versionName: 'v3', task: 'detect', score: null, scoreName: null,
    placement: null, trainingRunId, evaluationId: null, exportId: null, predictionId: null, startedAt: '2026-12-10T10:00:00+00:00', finishedAt: '2026-12-10T11:00:00+00:00', queuedAt: null, currentFrame: null, totalFrames: null, queuePosition: null,
  };
}

interface Opts {
  comparison?: () => unknown;
  runs?: unknown[];
}

function server(opts: Opts = {}) {
  const mock = mockApi();
  mock.on('GET', '/api/v1/me/notifications', () => ({ items: [], unreadCount: 0, nextCursor: null }));
  mock.on('GET', '/api/v1/catalog/training-contract', () => contractFixture);
  mock.on('GET', '/api/v1/catalog/training-models', () => modelsFixture);
  mock.on('GET', '/api/v1/models', () => []);
  mock.on('GET', '/api/v1/datasets/:id', () => ({ datasetId: 'ds_1', name: 'Parking lot cams', sourceJobIds: ['1001'], jobDeleted: false }));
  mock.on('GET', '/api/v1/datasets/:id/versions/:vid', () => version);
  mock.on('GET', '/api/v1/datasets/:id/versions/:vid/outputs', () => ({ items: [] }));
  mock.on('GET', '/api/v1/datasets/:id/versions/:vid/training-comparison', () => (opts.comparison ? opts.comparison() : comparisonFixture));
  mock.on('GET', '/api/v1/runs', () => ({ items: opts.runs ?? [], nextCursor: null }));
  mock.on('GET', '/api/v1/datasets', () => ({ items: [] }));
  return mock;
}

const open = (search = '') => `/runs/compare${search}`;

describe('the Compare runs page', () => {
  it('fetches the comparison of the address and shows it, and Change runs goes back with the same runs ticked', async () => {
    const mock = server({ runs: [runRow('train-a'), runRow('train-b')] });
    const { router } = await renderApp(open('?dataset=ds_1&version=dsv_3&runs=train-a,train-b'), mock);
    expect(await screen.findByRole('region', { name: 'Scores' })).toBeInTheDocument();
    expect(mock.callsTo('/api/v1/datasets/ds_1/versions/dsv_3/training-comparison')).toHaveLength(1);
    const change = screen.getByRole('link', { name: 'Change runs' });
    expect(change).toHaveAttribute('href', '/runs?kind=training&status=finished&dataset=ds_1&pick=train-a%2Ctrain-b');
    await userEvent.click(change);
    await waitFor(() => expect(router.state.location.pathname).toBe('/runs'));
    expect(router.state.location.search).toEqual({ kind: 'training', status: 'finished', dataset: 'ds_1', pick: 'train-a,train-b' });
    const boxes = await screen.findAllByRole('checkbox');
    expect(boxes).toHaveLength(2);
    for (const box of boxes) expect(box).toBeChecked();
  });

  it('shows the API sentence when the comparison is refused, and Change runs leaves the page', async () => {
    const mock = server({ comparison: () => json({ code: 'http.409', detail: 'Runs can only be compared on the same dataset version.' }, 409) });
    await renderApp(open('?dataset=ds_1&version=dsv_3&runs=train-a,train-b'), mock);
    expect((await screen.findByText('Runs can only be compared on the same dataset version.')).closest('[role="alert"]')).not.toBeNull();
    expect(screen.getByRole('link', { name: 'Change runs' })).toBeInTheDocument();
  });

  it('says two to five finished runs when the address does not name them', async () => {
    await renderApp(open(), server());
    expect(await screen.findByText('Choose two to five finished runs')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See the finished runs' })).toHaveAttribute('href', '/runs?kind=training&status=finished');
  });

  it('says the same when the runs address is not 2 to 5 safe ids', async () => {
    await renderApp(open('?dataset=ds_1&version=dsv_3&runs=train-a'), server());
    expect(await screen.findByText('Choose two to five finished runs')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See the finished runs' })).toHaveAttribute('href', '/runs?kind=training&status=finished');
  });
});