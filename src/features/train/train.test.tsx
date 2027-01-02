import { focusManager } from '@tanstack/react-query';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computeKeys } from '@/features/compute/queries.ts';
import annotated from '@/test/fixtures/job-workspace-annotated.json';
import filesFolder from '@/test/fixtures/dataset-files-folder.json';
import filesTop from '@/test/fixtures/dataset-files-top.json';
import datasetSummary from '@/test/fixtures/dataset-summary.json';
import readinessFixture from '@/test/fixtures/dataset-versions-readiness.json';
import contractFixture from '@/test/fixtures/training-contract.json';
import workloads from '@/test/fixtures/compute-workloads.json';
import detailFixture from '@/test/fixtures/training-run-detail.json';
import listFixture from '@/test/fixtures/training-runs-list.json';
import trainingModels from '@/test/fixtures/training-models.json';
import { json, mockApi, type MockApi } from '@/test/mockApi.ts';
import { renderApp } from '@/test/renderApp.tsx';
import { outputsPolling } from '@/features/published/queries.ts';
import { contractKeys } from './contract.ts';
import { polling, trainingKeys, validateForm } from './runs.ts';

// The plot is a lazy chunk; load it once up front so a loaded machine does not time the first test out.
beforeAll(() => import('@/shared/charts/ChartImpl.tsx'));

// The tests keep a list of training runs in the shared run shape; the page reads them as the outputs of the version.
const run = (over: Record<string, unknown> = {}) => ({
  ...listFixture[0],
  kind: 'training',
  etaSeconds: null,
  ended: false,
  cancellable: true,
  ...over,
  state: over.state ?? over.status ?? listFixture[0]!.status,
});

const workspace = {
  ...annotated,
  workflow: {
    steps: { annotate: 'done', track: 'done', review: 'done', publish: 'done' },
    unlockedUpTo: 'publish',
    trackingOutOfDate: false,
  },
  video: { fileName: 'clip.mp4', width: 1280, height: 720, fps: 30, frameCount: 300 },
};

interface Server {
  mock: MockApi;
  runs: Array<Record<string, unknown>>;
  starts: Array<{ key: string | null; body: Record<string, unknown> }>;
  cancels: string[];
  epochs: Array<Record<string, unknown>>;
  excluded: string[];
  extraOutputs: Array<Record<string, unknown>>;
}

/** A training run as the version's output list shows it. */
const outputOf = (r: Record<string, unknown>) => ({
  outputId: r.runId, tool: 'train', kind: 'training', jobId: '1001', versionId: 'dsv_2', settings: { modelId: r.modelId, ...(r.task == null ? {} : { task: r.task }) }, state: String(r.state), percent: r.percent ?? 0,
  createdAt: r.startedAt ?? null, endedAt: r.finishedAt ?? null, error: r.error ?? null, result: { modelRunId: r.runId },
});

function server(initial: Array<Record<string, unknown>> = [], prefs: Record<string, unknown> = {}): Server {
  const mock = mockApi();
  const s: Server = { mock, runs: [...initial], starts: [], cancels: [], epochs: [], excluded: [], extraOutputs: [] };
  mock.on('GET', '/api/v1/jobs', () => ({ items: [], total: 0, nextCursor: null }));
  mock.on('GET', '/api/v1/jobs/:id', () => workspace);
  mock.on('GET', '/api/v1/me/preferences', () => prefs);
  // Without each model's own licence and tier, so the tests below exercise the family record; the model-level cases build their own lists.
  mock.on('GET', '/api/v1/catalog/training-models', () => trainingModels.map(({ licence: _l, tier: _t, ...m }) => m));
  mock.on('GET', '/api/v1/catalog/training-contract', () => contractFixture);
  // No machines are paired in these tests: the picker is hidden and runs go to the cloud.
  mock.on('GET', '/api/v1/compute/targets', () => ({ default: 'cloud', targets: [{ type: 'cloud', available: true }] }));
  mock.on('GET', '/api/v1/compute/machines', () => ({ items: [] }));
  mock.on('GET', '/api/v1/compute/workloads', () => workloads);
  mock.on('GET', '/api/v1/datasets/:id', () => ({ datasetId: 'ds_1', name: 'Street', sourceJobIds: ['1001'], jobDeleted: false }));
  mock.on('GET', '/api/v1/datasets/:id/versions/:vid', () => ({
    versionId: 'dsv_2', jobId: '1001', datasetId: 'ds_1', number: 2, name: 'v2', state: 'ready', frameCount: 300, classCounts: { car: 3, bus: 1 }, split: { train: 240, val: 60 },
  }));
  mock.on('GET', '/api/v1/datasets/:id/versions/:vid/outputs', () => ({ items: [...s.extraOutputs, ...s.runs.map(outputOf)] }));
  // The job's run list is where the time left and the place in the queue come from.
  mock.on('GET', '/api/v1/jobs/:id/runs', () => ({ items: s.runs.map((r) => ({ ...r, jobId: '1001', kind: 'training', ended: ['COMPLETED', 'FAILED', 'CANCELLED'].includes(String(r.state)) })) }));
  mock.on('GET', '/api/v1/training-runs/:id', (_request, params) => ({
    ...(s.runs.find((r) => r.runId === params.id) ?? {}),
    metrics: { ...detailFixture.metrics, runId: params.id, epochs: s.epochs },
  }));
  mock.on('POST', '/api/v1/datasets/:id/versions/:vid/training-runs', async (request) => {
    s.starts.push({ key: request.headers.get('Idempotency-Key'), body: (await request.json()) as Record<string, unknown> });
    const started = run({ runId: 'run-2', status: 'QUEUED', percent: 0, startedAt: null });
    s.runs = [started, ...s.runs];
    return json(started, 202);
  });
  mock.on('POST', '/api/v1/training-runs/:id/cancel', (_request, params) => {
    s.cancels.push(params.id!);
    s.runs = s.runs.map((r) => (r.runId === params.id ? { ...r, state: 'CANCELLING' } : r));
    return json(s.runs.find((r) => r.runId === params.id), 202);
  });
  mock.on('GET', '/api/v1/jobs/:id/quality-issues', () => ({
    items: s.excluded.map((frameId) => ({ frameId, fileName: `${frameId}.jpg`, errors: [], warnings: [], status: 'ignored' })),
    total: s.excluded.length,
    nextCursor: null,
  }));
  mock.on('GET', '/api/v1/jobs/:id/dataset', () => datasetSummary);
  mock.on('GET', '/api/v1/jobs/:id/dataset/files', (request) =>
    new URL(request.url).searchParams.get('path') === 'previews' ? filesFolder : filesTop,
  );
  return s;
}

/** The dataset tree opens from the job's menu on the Jobs page (it is not on the Train page). */
async function openExport(s: Server) {
  s.mock.on('GET', '/api/v1/jobs', () => ({ items: [{ jobId: '1001', status: 'COMPLETED', draft: false, objectsCount: 1, videoFile: 'clip.mp4', thumbnailUrl: null, live: null }], total: 1, nextCursor: null }));
  const view = await renderApp('/jobs', s.mock);
  await userEvent.click(await screen.findByRole('button', { name: 'More actions for clip' }));
  await userEvent.click(await screen.findByRole('menuitem', { name: 'Export files' }));
  await screen.findByRole('dialog', { name: /Export dataset/ });
  return view;
}

async function open(s: Server, search = '') {
  const view = await renderApp(`/datasets/ds_1/dsv_2/train${search}`, s.mock);
  await screen.findByRole('heading', { name: 'Train a model' });
  await screen.findByText('yolo26n'); // the base models arrive separately; the first one is chosen
  await screen.findByText('Preset'); // the contract arrives separately; the preset cards render from it
  return view;
}

beforeEach(() => {
  polling.ms = 40; // the per-epoch metrics
  outputsPolling.ms = 40; // the version's outputs
});
afterEach(() => {
  polling.ms = 15000;
  outputsPolling.ms = 3000;
  vi.restoreAllMocks();
});

describe('the train page', () => {
  it('shows what will be trained on', async () => {
    await open(server());
    // The dataset and version arrive separately from the heading.
    await screen.findByText('on Street v2 · 300 frames · 240 train / 60 validation · 2 classes');
  });

  it('starts a run with the chosen model and settings, once, with an idempotency key', async () => {
    const s = server();
    await open(s);
    await userEvent.click(await screen.findByRole('combobox', { name: 'Base model' }));
    await userEvent.click(await screen.findByRole('option', { name: 'yolo26s' }));
    await userEvent.clear(screen.getByRole('spinbutton', { name: 'Epochs' }));
    await userEvent.type(screen.getByRole('spinbutton', { name: 'Epochs' }), '30');
    await userEvent.click(screen.getByRole('button', { name: 'Start training' }));
    await waitFor(() => expect(s.starts).toHaveLength(1));
    // No machines are paired, so the run goes to the cloud; the body carries the preset and every parameter.
    expect(s.starts[0]!.body).toEqual({
      modelId: 'yolo26s',
      preset: 'balanced',
      parameters: { epochs: 30, batchSize: 16, imageSize: 640, learningRate: 'auto', augmentation: 'standard', patience: 20 },
      target: { type: 'cloud' },
    });
    expect(s.starts[0]!.key).toMatch(/[0-9a-f-]{36}/);
    // The run it started is now on the page, and starting another is not offered.
    expect(await screen.findByLabelText('Training run')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start training' })).toBeDisabled();
  });

  it('on a version address: starts the run on that version and repeats an earlier output', async () => {
    const s = server();
    s.extraOutputs = [{
      outputId: 'train-old', tool: 'train', kind: 'training', jobId: '1001', versionId: 'dsv_2', state: 'COMPLETED', percent: 100, createdAt: '2026-11-10T00:00:00+00:00',
      settings: { modelId: 'yolo26s', epochs: 30, batchSize: 8, imageSize: 512 },
    }];
    await renderApp('/datasets/ds_1/dsv_2/train?from=train-old', s.mock);
    await screen.findByRole('heading', { name: 'Train a model' });
    expect(await screen.findByRole('navigation', { name: 'You are here' })).toHaveTextContent('Datasets › Street › v2 › Train a model');
    // The earlier output's settings fill the form that is always visible.
    expect(await screen.findByRole('combobox', { name: 'Base model' })).toHaveTextContent('yolo26s');
    expect(screen.getByRole('spinbutton', { name: 'Epochs' })).toHaveValue(30);
    expect(screen.getByRole('spinbutton', { name: 'Batch size' })).toHaveValue(8);
    expect(screen.getByRole('spinbutton', { name: 'Image size' })).toHaveValue(512);
    await userEvent.click(screen.getByRole('button', { name: 'Start training' }));
    await waitFor(() => expect(s.starts).toHaveLength(1));
    // The version is in the address, not in the body; no machines are paired, so the run goes to the cloud.
    expect(s.starts[0]!.body).toEqual({
      modelId: 'yolo26s',
      preset: 'balanced',
      parameters: { epochs: 30, batchSize: 8, imageSize: 512, learningRate: 'auto', augmentation: 'standard', patience: 20 },
      target: { type: 'cloud' },
    });
    expect(s.mock.calls.some((c) => c.method === 'POST' && c.url.pathname === '/api/v1/datasets/ds_1/versions/dsv_2/training-runs')).toBe(true);
  });

  it('does not fill the form from numbers saved by the retired Settings section', async () => {
    await open(server([], { trainingDefaults: { epochs: 120, batchSize: 8, imageSize: 512 } }));
    expect(await screen.findByRole('spinbutton', { name: 'Epochs' })).not.toHaveValue(120);
    expect(screen.getByRole('spinbutton', { name: 'Batch size' })).not.toHaveValue(8);
    expect(screen.getByRole('spinbutton', { name: 'Image size' })).not.toHaveValue(512);
  });

  it('will not start with settings the server would refuse', async () => {
    const s = server();
    await open(s);
    await userEvent.clear(screen.getByRole('spinbutton', { name: 'Epochs' }));
    await userEvent.type(screen.getByRole('spinbutton', { name: 'Epochs' }), '0');
    expect(await screen.findByText('Enter a whole number from 1 to 1000.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start training' })).toBeDisabled();
    expect(s.starts).toHaveLength(0);
  });

  it('links an invalid field to its error message with aria-describedby', async () => {
    const s = server();
    await open(s);
    const epochs = screen.getByRole('spinbutton', { name: 'Epochs' });
    // A valid value: no error; the description is only the hint.
    expect(epochs).not.toHaveAttribute('aria-invalid');
    expect(epochs.getAttribute('aria-describedby')?.endsWith('-hint')).toBe(true);
    await userEvent.clear(epochs);
    await userEvent.type(epochs, '0');
    const error = await screen.findByText('Enter a whole number from 1 to 1000.');
    expect(epochs).toHaveAttribute('aria-invalid', 'true');
    // The description now names the hint and the error.
    const describedBy = (epochs.getAttribute('aria-describedby') ?? '').split(' ');
    expect(describedBy).toHaveLength(2);
    expect(describedBy[1]).toBe(error.id);
    // The hint is the contract's sentence and the recommended value of the chosen preset.
    expect(document.getElementById(describedBy[0]!)).toHaveTextContent(/How many times the model studies every training frame/);
    expect(error).toHaveAttribute('role', 'alert');
  });

  it('shows a run in progress with its panel, and stops it on request', async () => {
    const s = server([run()]);
    s.epochs = [
      { epoch: 1, trainBoxLoss: 1.2, valBoxLoss: 1.4, trainClsLoss: 1.0, valClsLoss: 1.2, precision: 0.4, recall: 0.3, map50: 0.2, map5095: 0.1 },
      { epoch: 2, trainBoxLoss: 0.9, valBoxLoss: 1.1, trainClsLoss: 0.8, valClsLoss: 1.0, precision: 0.6, recall: 0.5, map50: 0.4, map5095: 0.25 },
    ];
    await open(s, '?run=run-1');
    const panel = await screen.findByLabelText('Training run');
    expect(within(panel).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '40');
    // The panel draws one chart per contract chart declaration, and the tiles read the latest values.
    expect(await within(panel).findByRole('img', { name: /^Loss\./ })).toBeInTheDocument();
    expect(within(panel).getByRole('img', { name: /^Precision and recall\./ })).toBeInTheDocument();
    expect(within(panel).getByRole('img', { name: /^Accuracy \(mAP\)\./ })).toBeInTheDocument();
    // Each chart names its line, and only lines with data are listed.
    expect(within(panel).getByRole('button', { name: 'Training' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(panel).getByRole('button', { name: 'Validation' })).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'mAP50-95' })).toBeInTheDocument();
    expect(within(panel).getByText('Epoch 2 / 50 · Running')).toBeInTheDocument();
    expect(within(panel).getByText('Epoch 2 of 50. The scores are the latest values and change every epoch.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start training' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Stop training' }));
    await waitFor(() => expect(s.cancels).toEqual(['run-1']));
    await waitFor(() => expect(within(panel).getByRole('progressbar', { name: /Stopping/ })).toBeInTheDocument(), { timeout: 3000 });
  });

  it('follows a run to its end by itself, then offers the weights', async () => {
    const s = server([run()]);
    // The weights' path is only known once the run has finished.
    const detail = (_request: Request, params: Record<string, string>) => ({
      ...(s.runs.find((r) => r.runId === params.id) ?? {}),
      modelPath: s.runs.some((r) => r.runId === params.id && r.state === 'COMPLETED') ? 'blob://training/run-1/models/best.pt' : null,
      metrics: { ...detailFixture.metrics, runId: params.id, epochs: s.epochs },
    });
    s.mock.on('GET', '/api/v1/training-runs/:id', detail);
    await open(s, '?run=run-1');
    await screen.findByLabelText('Training run');
    s.runs = [run({ status: 'COMPLETED', percent: 100 })];
    await waitFor(() => expect(screen.getByRole('button', { name: 'Download model' })).toBeEnabled(), { timeout: 3000 });
    expect(screen.getByText('Training complete.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start training' })).toBeEnabled();
    // The finished banner's link to the model page.
    expect(screen.getByRole('link', { name: 'Open the model' })).toHaveAttribute('href', '/models/run-1');
  });

  it('offers the comparison on a finished run when the version has another finished run of the same task', async () => {
    const s = server([
      run({ runId: 'run-1', status: 'COMPLETED', percent: 100, task: 'detect' }),
      run({ runId: 'run-2', status: 'COMPLETED', percent: 100, task: 'detect', startedAt: '2026-11-14T02:00:00+00:00' }),
    ]);
    await open(s, '?run=run-1');
    const link = await screen.findByRole('link', { name: 'Compare with other runs' });
    expect(link).toHaveAttribute('href', '/runs?kind=training&status=finished&dataset=ds_1&pick=run-1');
  });

  it('does not offer the comparison when the version has no other finished run', async () => {
    const s = server([run({ runId: 'run-1', status: 'COMPLETED', percent: 100, task: 'detect' }), run({ runId: 'run-2', status: 'FAILED', error: 'Out of memory' })]);
    await open(s, '?run=run-1');
    expect(screen.queryByRole('link', { name: 'Compare with other runs' })).not.toBeInTheDocument();
  });

  it('does not offer the comparison when the other finished run does another task', async () => {
    const s = server([run({ runId: 'run-1', status: 'COMPLETED', percent: 100, task: 'detect' }), run({ runId: 'run-2', status: 'COMPLETED', percent: 100, task: 'classify' })]);
    await open(s, '?run=run-1');
    expect(screen.queryByRole('link', { name: 'Compare with other runs' })).not.toBeInTheDocument();
  });

  it('does not offer the comparison when the other finished run is of a tier the account lacks', async () => {
    const s = server([
      run({ runId: 'run-1', status: 'COMPLETED', percent: 100, task: 'detect' }),
      run({ runId: 'run-2', status: 'COMPLETED', percent: 100, task: 'detect', modelId: 'licensed-one', startedAt: '2026-11-14T02:00:00+00:00' }),
    ]);
    // The account holds the free tier only: the licensed run does not count as a run to compare with.
    s.mock.on('GET', '/api/v1/catalog/training-models', () => [
      { id: 'yolo26n', name: 'yolo26n', family: 'ultralytics.detect', tier: 'free' },
      { id: 'licensed-one', name: 'licensed-one', family: 'ultralytics.detect', tier: 'licensed' },
    ]);
    await open(s, '?run=run-1');
    expect(screen.queryByRole('link', { name: 'Compare with other runs' })).not.toBeInTheDocument();
  });

  it('offers Publish for a finished model that is not published, then Open the model once it is', async () => {
    const s = server([run({ status: 'COMPLETED', percent: 100 })]);
    let published = false;
    const published_: string[] = [];
    s.mock.on('GET', '/api/v1/training-runs/:id', (_request, params) => ({
      ...(s.runs.find((r) => r.runId === params.id) ?? {}),
      published,
      modelPath: 'blob://training/run-1/models/best.pt',
      metrics: { ...detailFixture.metrics, runId: params.id, epochs: s.epochs },
    }));
    s.mock.on('POST', '/api/v1/training-runs/:id/publish', (_request, params) => {
      published = true;
      published_.push(params.id as string);
      return { ...(s.runs[0] ?? {}), published: true };
    });
    await open(s, '?run=run-1');
    const button = await screen.findByRole('button', { name: 'Publish' });
    expect(screen.queryByRole('link', { name: 'Open the model' })).not.toBeInTheDocument();
    await userEvent.click(button);
    await waitFor(() => expect(published_).toEqual(['run-1']));
    expect(await screen.findByRole('link', { name: 'Open the model' })).toHaveAttribute('href', '/models/run-1');
    expect(screen.queryByRole('button', { name: 'Publish' })).not.toBeInTheDocument();
  });

  it('keeps Publish when publishing is refused, and reads the run again', async () => {
    const s = server([run({ status: 'COMPLETED', percent: 100 })]);
    let reads = 0;
    s.mock.on('GET', '/api/v1/training-runs/:id', (_request, params) => {
      reads += 1;
      return { ...(s.runs.find((r) => r.runId === params.id) ?? {}), published: false, modelPath: 'blob://training/run-1/models/best.pt', metrics: { ...detailFixture.metrics, runId: params.id, epochs: s.epochs } };
    });
    s.mock.on('POST', '/api/v1/training-runs/:id/publish', () => json({ code: 'training.not_publishable', detail: 'The run is not finished.' }, 409));
    await open(s, '?run=run-1');
    const button = await screen.findByRole('button', { name: 'Publish' });
    const before = reads;
    await userEvent.click(button);
    await waitFor(() => expect(reads).toBeGreaterThan(before));
    expect(screen.getByRole('button', { name: 'Publish' })).toBeEnabled();
    expect(screen.queryByRole('link', { name: 'Open the model' })).not.toBeInTheDocument();
  });

  it('does not offer Publish for a run that failed', async () => {
    const s = server([run({ status: 'FAILED', error: 'Out of memory' })]);
    s.mock.on('GET', '/api/v1/training-runs/:id', (_request, params) => ({
      ...(s.runs.find((r) => r.runId === params.id) ?? {}),
      published: false,
      metrics: { ...detailFixture.metrics, runId: params.id, epochs: s.epochs },
    }));
    await open(s, '?run=run-1');
    await screen.findByText('Training failed.');
    expect(screen.queryByRole('button', { name: 'Publish' })).not.toBeInTheDocument();
  });

  it('downloads the weights through a short-lived link', async () => {
    const s = server([run({ status: 'COMPLETED', percent: 100 })]);
    s.mock.on('GET', '/api/v1/training-runs/:id', (_request, params) => ({
      ...(s.runs.find((r) => r.runId === params.id) ?? {}),
      modelPath: 'blob://training/run-1/models/best.pt',
      metrics: { ...detailFixture.metrics, runId: params.id, epochs: s.epochs },
    }));
    const link = 'https://blob.test/training/best.pt?sig=abc';
    let asked = '';
    s.mock.on('GET', '/api/v1/training-runs/:id/artifacts/model', (request) => {
      asked = new URL(request.url).search;
      return { url: link };
    });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    await open(s, '?run=run-1');
    const download = await screen.findByRole('button', { name: 'Download model' });
    await waitFor(() => expect(download).toBeEnabled());
    await userEvent.click(download);
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
    expect(asked).toBe('?redirect=false');
  });

  it('shows the model and settings a run was started with when it is opened by ?run=', async () => {
    const s = server();
    // A finished run of another model than the first in the list: a reload must not fall back to the first model's form.
    s.extraOutputs = [{
      outputId: 'train-old', tool: 'train', kind: 'training', jobId: '1001', versionId: 'dsv_2', state: 'COMPLETED', percent: 100, createdAt: '2026-11-10T00:00:00+00:00',
      settings: { modelId: 'yolo26s', epochs: 30, batchSize: 8, imageSize: 512 },
    }];
    await renderApp('/datasets/ds_1/dsv_2/train?run=train-old', s.mock);
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Base model' })).toHaveTextContent('yolo26s'));
    expect(screen.getByRole('spinbutton', { name: 'Epochs' })).toHaveValue(30);
  });

  it('opens a fresh page when the version has history', async () => {
    const s = server([
      run({ runId: 'run-2', status: 'COMPLETED', percent: 100, startedAt: '2026-11-14T02:00:00+00:00' }),
      run({ runId: 'run-1', status: 'FAILED', error: 'Out of memory', startedAt: '2026-11-14T01:00:00+00:00' }),
    ]);
    await open(s);
    // The fresh page shows no session, however much history the version has.
    expect(screen.queryByText('Training complete.')).toBeNull();
    expect(screen.queryByText('Out of memory')).toBeNull();
    expect(screen.getByText('No run yet. Choose the settings and start training.')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Start training' })).toBeEnabled());
  });

  it('shows the session named by ?run=, not another', async () => {
    const s = server([
      run({ runId: 'run-2', status: 'COMPLETED', percent: 100, startedAt: '2026-11-14T02:00:00+00:00' }),
      run({ runId: 'run-1', status: 'FAILED', error: 'Out of memory', startedAt: '2026-11-14T01:00:00+00:00' }),
    ]);
    await open(s, '?run=run-1');
    // The named run is the one on the page: its failure, not the newer completion.
    expect(await screen.findByText('Training failed.')).toBeInTheDocument();
    expect(screen.queryByText('Training complete.')).toBeNull();
  });

  it('says a queued run that failed an attempt is waiting to retry, and a new one is queued', async () => {
    const retry = server([run({ runId: 'run-1', status: 'QUEUED', percent: 0, startedAt: null, error: 'The job failed unexpectedly.' })]);
    await open(retry, '?run=run-1');
    expect(await screen.findByText('Waiting to retry')).toBeInTheDocument();
  });

  it('says a queued run with no failed attempt is queued', async () => {
    const fresh = server([run({ runId: 'run-1', status: 'QUEUED', percent: 0, startedAt: null, error: null })]);
    await open(fresh, '?run=run-1');
    expect(await screen.findByText('Queued')).toBeInTheDocument();
    expect(screen.queryByText('Waiting to retry')).toBeNull();
  });

  it('shows the fresh page for a run id that is not in the list', async () => {
    const s = server([run({ runId: 'run-1', status: 'FAILED', error: 'Out of memory' })]);
    await open(s, '?run=nope');
    expect(screen.getByText('No run yet. Choose the settings and start training.')).toBeInTheDocument();
    expect(screen.queryByText('Out of memory')).toBeNull();
  });

  it('blocks Start while a run is active and links to it', async () => {
    const s = server([run()]);
    await open(s);
    // The fresh page says a run is in progress and links to it; Start is blocked.
    expect(await screen.findByText('A training run is already in progress.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start training' })).toBeDisabled();
    const link = screen.getByRole('link', { name: 'Open the running session' });
    expect(link).toHaveAttribute('href', '/datasets/ds_1/dsv_2/train?run=run-1');
    // Opening the session shows it: the form locks and the run can be stopped.
    await userEvent.click(link);
    expect(await screen.findByRole('progressbar')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Stop training' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start training' })).toBeDisabled();
  });

  it('says why Start is blocked when ?run= shows a finished session and another run is active', async () => {
    const s = server([
      run({ runId: 'run-2', status: 'TRAINING', percent: 10, startedAt: '2026-11-14T02:00:00+00:00' }),
      run({ runId: 'run-1', status: 'FAILED', error: 'Out of memory', startedAt: '2026-11-14T01:00:00+00:00' }),
    ]);
    await open(s, '?run=run-1');
    expect(await screen.findByText('Training failed.')).toBeInTheDocument();
    expect(await screen.findByText('A training run is already in progress.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start training' })).toBeDisabled();
    expect(screen.getByRole('link', { name: 'Open the running session' })).toHaveAttribute('href', '/datasets/ds_1/dsv_2/train?run=run-2');
  });

  it('shows the time left on a running session once it can be trusted, and none without one or after the run ends', async () => {
    const started = new Date(Date.now() - 600_000).toISOString();
    const s = server([run({ runId: 'run-2', status: 'TRAINING', state: 'TRAINING', percent: 40, startedAt: started, etaSeconds: 1800 })]);
    await open(s, '?run=run-2');
    expect(await screen.findByText(/30 min left/)).toBeInTheDocument();
  });

  it('shows no time left on a running session whose run carries none', async () => {
    const started = new Date(Date.now() - 600_000).toISOString();
    const s = server([run({ runId: 'run-2', status: 'TRAINING', state: 'TRAINING', percent: 40, startedAt: started, etaSeconds: null })]);
    await open(s, '?run=run-2');
    await screen.findByRole('button', { name: 'Stop training' });
    expect(screen.queryByText(/left/)).toBeNull();
  });

  it('shows no time left on a finished session', async () => {
    const s = server([run({ runId: 'run-1', status: 'COMPLETED', percent: 100, etaSeconds: 1800 })]);
    await open(s, '?run=run-1');
    await screen.findAllByText('Done');
    expect(screen.queryByText(/left/)).toBeNull();
  });

  it('does not show the in-progress banner on the running session itself', async () => {
    const s = server([run({ runId: 'run-2', status: 'TRAINING', percent: 10 })]);
    await open(s, '?run=run-2');
    expect(await screen.findByRole('button', { name: 'Stop training' })).toBeInTheDocument();
    expect(screen.queryByText('A training run is already in progress.')).toBeNull();
  });

  it('Start opens the new run in the address, and never shows the fresh page with Start enabled', async () => {
    const s = server();
    const { router } = await open(s);
    await userEvent.click(screen.getByRole('button', { name: 'Start training' }));
    await waitFor(() => expect(router.state.location.search).toEqual({ run: 'run-2' }));
    // The outputs list already knows the new run when the page switches to it.
    expect(screen.getByRole('button', { name: 'Start training' })).toBeDisabled();
    expect(screen.queryByText('No run yet. Choose the settings and start training.')).toBeNull();
  });

  it('shows the output dock for the dataset\'s source job', async () => {
    await open(server());
    expect(await screen.findByRole('region', { name: 'Backend output' })).toBeInTheDocument();
  });

  it('shows no run panel for a version that was never trained on', async () => {
    await open(server());
    expect(screen.queryByText('Dataset files')).toBeNull(); // there is no file tree on the Train page
    expect(screen.getByText('Epoch 0 / 50 · Not started')).toBeInTheDocument();
    expect(screen.getByText('No run yet. Choose the settings and start training.')).toBeInTheDocument();
  });

  it('zooms the charts to the latest epochs', async () => {
    const s = server([run()]);
    s.epochs = Array.from({ length: 30 }, (_, i) => ({ epoch: i + 1, trainBoxLoss: 1 - i / 40, valBoxLoss: 1.2 - i / 40, map5095: i / 60 }));
    await open(s, '?run=run-1');
    await screen.findByText(/Epoch 30 of 50\./);
    await userEvent.click(screen.getByRole('radio', { name: 'Last 10' }));
    expect(screen.getByRole('radio', { name: 'Last 10' })).toHaveAttribute('aria-checked', 'true');
    const table = await screen.findByRole('table', { name: 'Loss' });
    expect(within(table).getAllByRole('row')).toHaveLength(11); // header + 10 epochs
  });
});

describe('the setup form, rendered from the contract', () => {
  const oneMachine = {
    default: 'cloud',
    targets: [
      { type: 'cloud', available: true },
      { type: 'machine', machineId: 'AG01', name: 'Desk PC', available: true },
    ],
  };

  it('renders a parameter of a family the contract adds, with no code change', async () => {
    const s = server();
    const contract = {
      ...contractFixture,
      families: [...contractFixture.families, { id: 'fictional.detect', label: 'Fictional detection', help: 'Finds things.' }],
      parameters: [
        ...contractFixture.parameters,
        {
          id: 'depth',
          label: 'Depth',
          help: 'How many layers the model keeps.',
          type: 'choice',
          default: 'shallow',
          advanced: false,
          families: ['fictional.detect'],
          choices: [
            { id: 'shallow', label: 'Shallow' },
            { id: 'deep', label: 'Deep' },
          ],
        },
      ],
    };
    s.mock.on('GET', '/api/v1/catalog/training-contract', () => contract);
    s.mock.on('GET', '/api/v1/catalog/training-models', () => [...trainingModels, { id: 'fictional-n', name: 'fictional-n', family: 'fictional.detect' }]);
    await open(s);
    // The usual family's parameters show first; the fictional family's parameter shows only for its model.
    expect(screen.getByRole('spinbutton', { name: 'Epochs' })).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: 'Depth' })).toBeNull();
    await userEvent.click(screen.getByRole('combobox', { name: 'Base model' }));
    await userEvent.click(await screen.findByRole('option', { name: 'fictional-n' }));
    expect(await screen.findByRole('radiogroup', { name: 'Depth' })).toBeInTheDocument();
    expect(screen.queryByRole('spinbutton', { name: 'Epochs' })).toBeNull();
  });

  it('groups the base models by their family\'s task, in the contract\'s task order', async () => {
    await open(server());
    await userEvent.click(screen.getByRole('combobox', { name: 'Base model' }));
    // The contract's three tasks are the groups, each with its models under its label.
    const detection = screen.getByRole('group', { name: 'Object detection' });
    const segmentation = screen.getByRole('group', { name: 'Instance segmentation' });
    const oriented = screen.getByRole('group', { name: 'Oriented object detection' });
    // Each option's text is its name plus the licence line under it.
    expect(within(detection).getAllByRole('option').map((option) => option.textContent)).toEqual([
      'yolo26nAGPL-3.0', 'yolo26sAGPL-3.0', 'yolo26mAGPL-3.0', 'yolov8nAGPL-3.0', 'yolov8sAGPL-3.0', 'yolov8mAGPL-3.0', 'RF-DETR NanoApache-2.0', 'RF-DETR SmallApache-2.0', 'RF-DETR MediumApache-2.0', 'RF-DETR LargeApache-2.0',
    ]);
    expect(within(segmentation).getAllByRole('option').map((option) => option.textContent)).toEqual([
      'yolo26n-segAGPL-3.0', 'yolo26s-segAGPL-3.0', 'yolo26m-segAGPL-3.0',
      'RF-DETR Seg NanoApache-2.0', 'RF-DETR Seg SmallApache-2.0', 'RF-DETR Seg MediumApache-2.0', 'RF-DETR Seg LargeApache-2.0', 'RF-DETR Seg XLargeApache-2.0', 'RF-DETR Seg 2XLargeApache-2.0',
    ]);
    expect(within(oriented).getAllByRole('option').map((option) => option.textContent)).toEqual(['yolo26n-obbAGPL-3.0', 'yolo26s-obbAGPL-3.0', 'yolo26m-obbAGPL-3.0']);
  });

  it('offers the four RF-DETR models under Object detection and drops Augmentation for them', async () => {
    await open(server());
    expect(screen.getAllByText('Augmentation').length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole('combobox', { name: 'Base model' }));
    await userEvent.click(await screen.findByRole('option', { name: 'RF-DETR Small' }));
    await screen.findByText('RF-DETR Small');
    expect(screen.queryByText('Augmentation')).toBeNull();
    expect(screen.getByRole('spinbutton', { name: 'Epochs' })).toBeInTheDocument();
  });

  it('shows the chosen model\'s family help as the field hint', async () => {
    await open(server());
    // The fresh page has the first model chosen: detection keeps its plain hint, as it always had.
    expect(screen.getByText('The weights to fine-tune')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('combobox', { name: 'Base model' }));
    await userEvent.click(await screen.findByRole('option', { name: 'yolo26s-seg' }));
    expect(screen.getByText('Finds each object of the classes you labelled and outlines its exact shape, in every frame.')).toBeInTheDocument();
  });

  it('shows one empty state, not the detection tiles, when a segmentation model is chosen and nothing has run', async () => {
    await open(server());
    // Detection keeps its score tiles before any run.
    expect(screen.getByRole('list', { name: 'Scores' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('combobox', { name: 'Base model' }));
    await userEvent.click(await screen.findByRole('option', { name: 'yolo26s-seg' }));
    expect(screen.getByText('No run yet')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Scores' })).toBeNull();
    expect(screen.queryByText('Precision')).toBeNull();
  });

  it('starts a segmentation run with the chosen model and the family parameters', async () => {
    const s = server();
    await open(s);
    await userEvent.click(screen.getByRole('combobox', { name: 'Base model' }));
    await userEvent.click(await screen.findByRole('option', { name: 'yolo26s-seg' }));
    await userEvent.click(screen.getByRole('button', { name: 'Start training' }));
    await waitFor(() => expect(s.starts).toHaveLength(1));
    // The body carries the chosen model id and the parameters of its family (the preset's segmentation batch size 8).
    expect(s.starts[0]!.body).toEqual({
      modelId: 'yolo26s-seg',
      preset: 'balanced',
      parameters: { epochs: 50, batchSize: 8, imageSize: 640, learningRate: 'auto', augmentation: 'standard', patience: 20 },
      target: { type: 'cloud' },
    });
  });

  it('fills image size 224 and batch 64 for a classifier and starts the run with them', async () => {
    const s = server();
    await open(s);
    await userEvent.click(screen.getByRole('combobox', { name: 'Base model' }));
    await userEvent.click(await screen.findByRole('option', { name: /ConvNeXt-Tiny \(timm\)/ }));
    expect(screen.getByRole('spinbutton', { name: 'Image size' })).toHaveValue(224);
    expect(screen.getByRole('spinbutton', { name: 'Batch size' })).toHaveValue(64);
    await userEvent.click(screen.getByRole('button', { name: 'Start training' }));
    await waitFor(() => expect(s.starts).toHaveLength(1));
    expect(s.starts[0]!.body).toMatchObject({ modelId: 'timm-convnext-tiny', parameters: { imageSize: 224, batchSize: 64 } });
  });

  it('applies the preset batch size of the segmentation and RF-DETR families, not only the classifiers', async () => {
    const s = server();
    await open(s);
    await userEvent.click(await screen.findByRole('radio', { name: /Fast/ }));
    await userEvent.click(screen.getByRole('combobox', { name: 'Base model' }));
    await userEvent.click(await screen.findByRole('option', { name: 'yolo26s-seg' }));
    expect(screen.getByRole('spinbutton', { name: 'Batch size' })).toHaveValue(8);
    await userEvent.click(screen.getByRole('combobox', { name: 'Base model' }));
    await userEvent.click(await screen.findByRole('option', { name: /RF-DETR Nano/ }));
    expect(screen.getByRole('spinbutton', { name: 'Batch size' })).toHaveValue(4);
    await userEvent.click(screen.getByRole('button', { name: 'Start training' }));
    await waitFor(() => expect(s.starts).toHaveLength(1));
    expect(s.starts[0]!.body).toMatchObject({ modelId: 'rfdetr-nano', parameters: { batchSize: 4 } });
  });

  it('choosing a preset fills the values, and a changed one shows "Custom (from …)" with a reset', async () => {
    await open(server());
    await userEvent.click(await screen.findByRole('radio', { name: /Fast/ }));
    // Fast fills epochs 20, augmentation Light and patience 10.
    expect(screen.getByRole('spinbutton', { name: 'Epochs' })).toHaveValue(20);
    expect(screen.getByRole('radio', { name: 'Light' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('spinbutton', { name: 'Early stopping' })).toHaveValue(10);
    // A changed value shows "Custom (from Fast)" and a reset that puts it back.
    await userEvent.clear(screen.getByRole('spinbutton', { name: 'Epochs' }));
    await userEvent.type(screen.getByRole('spinbutton', { name: 'Epochs' }), '30');
    expect(screen.getByText(/Custom \(from Fast\)/, { selector: 'span.preset-custom' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Reset to Fast' }));
    expect(screen.getByRole('spinbutton', { name: 'Epochs' })).toHaveValue(20);
    expect(screen.queryByText(/Custom \(from Fast\)/)).toBeNull();
  });

  it('sends the preset and every parameter, including the Advanced ones', async () => {
    const s = server();
    await open(s);
    await userEvent.click(screen.getByText('Advanced'));
    await userEvent.click(screen.getByRole('combobox', { name: 'Learning rate' }));
    await userEvent.click(await screen.findByRole('option', { name: 'A number' }));
    await userEvent.type(screen.getByRole('spinbutton', { name: 'Learning rate' }), '0.005');
    await userEvent.click(screen.getByRole('radio', { name: 'Strong' }));
    await userEvent.clear(screen.getByRole('spinbutton', { name: 'Early stopping' }));
    await userEvent.type(screen.getByRole('spinbutton', { name: 'Early stopping' }), '5');
    await userEvent.click(screen.getByRole('button', { name: 'Start training' }));
    await waitFor(() => expect(s.starts).toHaveLength(1));
    expect(s.starts[0]!.body).toEqual({
      modelId: 'yolo26n',
      preset: 'balanced',
      parameters: { epochs: 50, batchSize: 16, imageSize: 640, learningRate: 0.005, augmentation: 'strong', patience: 5 },
      target: { type: 'cloud' },
    });
  });

  it('shows the field error and disables Start for a value out of the contract bounds', async () => {
    const s = server();
    await open(s);
    await userEvent.click(screen.getByText('Advanced'));
    await userEvent.click(screen.getByRole('combobox', { name: 'Learning rate' }));
    await userEvent.click(await screen.findByRole('option', { name: 'A number' }));
    await userEvent.type(screen.getByRole('spinbutton', { name: 'Learning rate' }), '5');
    expect(await screen.findByText('Enter a number from 0.0001 to 0.1.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start training' })).toBeDisabled();
    expect(s.starts).toHaveLength(0);
  });

  it('asks to confirm a long cloud run, and sends nothing on Cancel', async () => {
    const s = server();
    await open(s);
    await userEvent.click(await screen.findByRole('radio', { name: /Best/ }));
    // The warning line under the presets names the chosen preset and the default one.
    expect(screen.getByText(/Best on Cloud GPU can use up to 3 times the GPU time of Balanced\./)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Start training' }));
    const dialog = await screen.findByRole('dialog', { name: 'Start a long cloud run?' });
    expect(within(dialog).getByText(/Best can train for up to 150 epochs on a Cloud GPU\./)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(s.starts).toHaveLength(0);
    // Confirming starts the run.
    await userEvent.click(screen.getByRole('button', { name: 'Start training' }));
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Start a long cloud run?' })).getByRole('button', { name: 'Start training' }));
    await waitFor(() => expect(s.starts).toHaveLength(1));
  });

  it('does not ask when the long preset runs on a machine', async () => {
    const s = server([], { computeTargets: { 'training.run': 'machine:AG01' } });
    s.mock.on('GET', '/api/v1/compute/targets', () => oneMachine);
    s.mock.on('GET', '/api/v1/compute/machines', () => ({ items: [] }));
    await open(s);
    await userEvent.click(await screen.findByRole('radio', { name: /Best/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Start training' }));
    await waitFor(() => expect(s.starts).toHaveLength(1));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(s.starts[0]!.body).toEqual(expect.objectContaining({ target: { type: 'machine', machineId: 'AG01' } }));
  });

  it('remembers the chosen preset like the other defaults', async () => {
    const s = server();
    const patches: Array<Record<string, unknown>> = [];
    s.mock.on('PATCH', '/api/v1/me/preferences', async (request) => {
      const body = (await request.json()) as Record<string, unknown>;
      patches.push(body);
      return body;
    });
    await open(s);
    await userEvent.click(await screen.findByRole('radio', { name: /Fast/ }));
    await waitFor(() => expect(patches).toEqual([{ trainingDefaults: { preset: 'fast' } }]));
  });

  it('shows the dataset validation split as read-only, with a link to the dataset', async () => {
    await open(server());
    expect(screen.getByText('Validation: 60 of 300 frames, set by the dataset')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open dataset' })).toHaveAttribute('href', '/datasets/ds_1?version=dsv_2');
  });

  it('a chosen preset wins over the earlier run', async () => {
    const s = server();
    s.extraOutputs = [{
      outputId: 'train-old', tool: 'train', kind: 'training', jobId: '1001', versionId: 'dsv_2', state: 'COMPLETED', percent: 100, createdAt: '2026-11-10T00:00:00+00:00',
      settings: { modelId: 'yolo26n', epochs: 30, batchSize: 8, imageSize: 512 },
    }];
    await open(s, '?from=train-old');
    // Before a preset is chosen, the earlier run's settings fill the form.
    expect(await screen.findByRole('spinbutton', { name: 'Epochs' })).toHaveValue(30);
    await userEvent.click(screen.getByRole('radio', { name: /Fast/ }));
    // The chosen preset's values win over it.
    expect(screen.getByRole('spinbutton', { name: 'Epochs' })).toHaveValue(20);
    expect(screen.getByRole('radio', { name: 'Light' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('spinbutton', { name: 'Early stopping' })).toHaveValue(10);
    // A changed value shows "Custom (from Fast)" and the reset gives exactly the preset's values.
    await userEvent.clear(screen.getByRole('spinbutton', { name: 'Epochs' }));
    await userEvent.type(screen.getByRole('spinbutton', { name: 'Epochs' }), '30');
    expect(screen.getByText(/Custom \(from Fast\)/, { selector: 'span.preset-custom' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Reset to Fast' }));
    expect(screen.getByRole('spinbutton', { name: 'Epochs' })).toHaveValue(20);
    expect(screen.queryByText(/Custom \(from Fast\)/)).toBeNull();
  });

  it('repeats an earlier run\'s parameters object', async () => {
    const s = server();
    s.extraOutputs = [{
      outputId: 'train-old', tool: 'train', kind: 'training', jobId: '1001', versionId: 'dsv_2', state: 'COMPLETED', percent: 100, createdAt: '2026-11-10T00:00:00+00:00',
      settings: { modelId: 'yolo26n', preset: 'fast', parameters: { epochs: 33, patience: 7, augmentation: 'strong' } },
    }];
    await open(s, '?from=train-old');
    expect(await screen.findByRole('spinbutton', { name: 'Epochs' })).toHaveValue(33);
    expect(screen.getByRole('spinbutton', { name: 'Early stopping' })).toHaveValue(7);
    expect(screen.getByRole('radio', { name: 'Strong' })).toHaveAttribute('aria-checked', 'true');
  });

  it('repeats an earlier run\'s legacy keys', async () => {
    const s = server();
    s.extraOutputs = [{
      outputId: 'train-old', tool: 'train', kind: 'training', jobId: '1001', versionId: 'dsv_2', state: 'COMPLETED', percent: 100, createdAt: '2026-11-10T00:00:00+00:00',
      settings: { epochs: 44, batchSize: 4, imgsz: 512 },
    }];
    await open(s, '?from=train-old');
    expect(await screen.findByRole('spinbutton', { name: 'Epochs' })).toHaveValue(44);
    expect(screen.getByRole('spinbutton', { name: 'Batch size' })).toHaveValue(4);
    expect(screen.getByRole('spinbutton', { name: 'Image size' })).toHaveValue(512);
  });

  it('does not send a saved preset the contract no longer has', async () => {
    const s = server([], { trainingDefaults: { preset: 'fast' } });
    const contract = { ...contractFixture, presets: contractFixture.presets.filter((preset) => preset.id !== 'fast') };
    s.mock.on('GET', '/api/v1/catalog/training-contract', () => contract);
    await open(s);
    await userEvent.click(screen.getByRole('button', { name: 'Start training' }));
    await waitFor(() => expect(s.starts).toHaveLength(1));
    expect(s.starts[0]!.body).not.toHaveProperty('preset');
  });

  it('locks the choice fields while a run is active', async () => {
    await open(server([run()]), '?run=run-1');
    expect(screen.getByRole('radio', { name: 'Light' })).toBeDisabled();
    expect(screen.getByRole('radio', { name: 'Strong' })).toBeDisabled();
  });
});

describe('the base model licence line', () => {
  const withContract = (s: Server, contract: unknown) => s.mock.on('GET', '/api/v1/catalog/training-contract', () => contract);
  const withModels = (s: Server, models: unknown) => s.mock.on('GET', '/api/v1/catalog/training-models', () => models);
  const licensedModel = { id: 'licensed-x', name: 'licensed-x', family: 'ultralytics.detect', tier: 'licensed' };

  it('shows the chosen model\'s licence line and the family warning', async () => {
    await open(server());
    expect(await screen.findByText(/AGPL-3\.0 · Commercial hosted use needs an agreement with the vendor/)).toBeInTheDocument();
    expect(screen.getByText('Licence:')).toBeInTheDocument();
    expect(screen.getByText(/A model trained with this family is covered by AGPL-3\.0\./)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Details' })).toHaveAttribute('aria-expanded', 'false');
  });

  it('opens and closes the details panel, listing the five obligations and the checked date', async () => {
    await open(server());
    const toggle = await screen.findByRole('button', { name: 'Details' });
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const panel = document.querySelector<HTMLElement>('.licence-details')!;
    expect(within(panel).getAllByRole('listitem')).toHaveLength(5);
    expect(within(panel).getByText('Include the licence text')).toBeInTheDocument();
    expect(within(panel).getByText('State your changes')).toBeInTheDocument();
    expect(within(panel).getAllByText('AGPL-3.0-only')).toHaveLength(2); // the Code and the Weights
    expect(within(panel).getByText('Terms checked 21 Dec 2026')).toBeInTheDocument();
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(document.querySelector('.licence-details')).toHaveAttribute('hidden');
  });

  it('shows the same licence for a segmentation model', async () => {
    await open(server());
    await userEvent.click(screen.getByRole('combobox', { name: 'Base model' }));
    await userEvent.click(await screen.findByRole('option', { name: 'yolo26s-seg' }));
    expect(await screen.findByText(/AGPL-3\.0 · Commercial hosted use needs an agreement with the vendor/)).toBeInTheDocument();
    expect(screen.getByText(/A model trained with this family is covered by AGPL-3\.0\./)).toBeInTheDocument();
  });

  it('shows the family hint and the Apache-2.0 licence for an RF-DETR segmentation model, with no Image size and no Augmentation', async () => {
    await open(server());
    await userEvent.click(screen.getByRole('combobox', { name: 'Base model' }));
    await userEvent.click(await screen.findByRole('option', { name: 'RF-DETR Seg Small' }));
    await screen.findByText('RF-DETR Seg Small');
    expect(screen.getByText('A transformer model that finds each object you labelled and outlines its exact shape.')).toBeInTheDocument();
    expect(await screen.findByText(/Apache-2\.0 · Commercial hosted use is allowed/)).toBeInTheDocument();
    for (const name of ['Epochs', 'Batch size', 'Learning rate', 'Early stopping']) expect(screen.getAllByText(name).length).toBeGreaterThan(0);
    expect(screen.queryByText('Image size')).toBeNull();
    expect(screen.queryByText('Augmentation')).toBeNull();
  });

  it('says "Licence not recorded yet" and offers no Details when neither the model nor the family has a licence', async () => {
    const s = server();
    withContract(s, { ...contractFixture, families: contractFixture.families.map((family) => ({ ...family, licence: null })) });
    await open(s);
    expect(await screen.findByText('Licence not recorded yet')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Details' })).toBeNull();
    expect(screen.queryByText(/A model trained with this family/)).toBeNull();
  });

  it('shows no licence line while the models are loading', async () => {
    const s = server();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    s.mock.on('GET', '/api/v1/catalog/training-models', async () => {
      await gate;
      return trainingModels;
    });
    await renderApp('/datasets/ds_1/dsv_2/train', s.mock);
    await screen.findByRole('heading', { name: 'Train a model' });
    expect(screen.queryByText(/Licence/)).toBeNull();
    release();
    expect(await screen.findByText(/AGPL-3\.0 · Commercial hosted/)).toBeInTheDocument();
  });

  it('hides a licensed model from the list and never chooses it', async () => {
    const s = server();
    withModels(s, [...trainingModels, licensedModel]);
    await open(s);
    expect(await screen.findByRole('combobox', { name: 'Base model' })).toHaveTextContent('yolo26n');
    await userEvent.click(screen.getByRole('combobox', { name: 'Base model' }));
    expect(screen.queryByRole('option', { name: 'licensed-x' })).toBeNull();
  });

  it('hides the models of a licensed family when the model carries no tier of its own', async () => {
    const s = server();
    withContract(s, { ...contractFixture, families: contractFixture.families.map((family) => (family.id === 'ultralytics.detect' ? { ...family, tier: 'licensed' } : family)) });
    await renderApp('/datasets/ds_1/dsv_2/train', s.mock);
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Base model' })).toHaveTextContent('yolo26n-seg'));
    await userEvent.click(screen.getByRole('combobox', { name: 'Base model' }));
    expect(screen.queryByRole('option', { name: 'yolo26s' })).toBeNull();
  });

  it('falls back to the first allowed model when an earlier run used a licensed one', async () => {
    const s = server();
    withModels(s, [...trainingModels, licensedModel]);
    s.extraOutputs = [{
      outputId: 'train-old', tool: 'train', kind: 'training', jobId: '1001', versionId: 'dsv_2', state: 'COMPLETED', percent: 100, createdAt: '2026-11-10T00:00:00+00:00',
      settings: { modelId: 'licensed-x' },
    }];
    await open(s, '?from=train-old');
    expect(await screen.findByRole('combobox', { name: 'Base model' })).toHaveTextContent('yolo26n');
  });

  it('links an https source in a new tab, with the hostname as its text', async () => {
    await open(server());
    await userEvent.click(await screen.findByRole('button', { name: 'Details' }));
    const panel = document.querySelector<HTMLElement>('.licence-details')!;
    const link = within(panel).getByRole('link', { name: /www\.ultralytics\.com/ });
    expect(link).toHaveAttribute('href', 'https://www.ultralytics.com/licensing');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it.each(['javascript:alert(1)', 'http://www.ultralytics.com/licensing'])('shows the %s source as plain text, not a link', async (source) => {
    const s = server();
    withContract(s, { ...contractFixture, families: contractFixture.families.map((family) => ({ ...family, licence: { ...family.licence, source } })) });
    await open(s);
    await userEvent.click(await screen.findByRole('button', { name: 'Details' }));
    const panel = document.querySelector<HTMLElement>('.licence-details')!;
    expect(within(panel).queryByRole('link')).toBeNull();
    expect(within(panel).getByText(source)).toBeInTheDocument();
  });

  it('renders a warning that looks like markup as literal text', async () => {
    const s = server();
    withContract(s, { ...contractFixture, families: contractFixture.families.map((family) => ({ ...family, licence: { ...family.licence, warning: '<img src=x onerror=alert(1)>' } })) });
    await open(s);
    expect(await screen.findByText('<img src=x onerror=alert(1)>')).toBeInTheDocument();
    expect(document.querySelector('img[src="x"]')).toBeNull();
  });

  it('reads an old contract whose licence is a string and has no tier without crashing', async () => {
    const s = server();
    withContract(s, { ...contractFixture, families: contractFixture.families.map((family) => ({ ...family, licence: 'AGPL-3.0', tier: undefined })) });
    await open(s);
    expect(await screen.findByText('Licence not recorded yet')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Base model' })).toHaveTextContent('yolo26n');
  });

  it('does not offer a model whose tier is garbage in a licensed family', async () => {
    const s = server();
    withContract(s, { ...contractFixture, families: contractFixture.families.map((family) => (family.id === 'ultralytics.detect' ? { ...family, tier: 'licensed' } : family)) });
    withModels(s, [...trainingModels, { id: 'garbage-x', name: 'garbage-x', family: 'ultralytics.detect', tier: 'platinum' }]);
    await renderApp('/datasets/ds_1/dsv_2/train', s.mock);
    await screen.findByRole('heading', { name: 'Train a model' });
    // The garbage tier reads as licensed, so the whole detect family stays hidden and the first segment model is chosen.
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Base model' })).toHaveTextContent('yolo26n-seg'));
    await userEvent.click(screen.getByRole('combobox', { name: 'Base model' }));
    expect(screen.queryByRole('option', { name: 'garbage-x' })).toBeNull();
  });

  it('does not offer a model whose tier is garbage in a free family', async () => {
    const s = server();
    withModels(s, [...trainingModels, { id: 'garbage-x', name: 'garbage-x', family: 'ultralytics.detect', tier: 'platinum' }]);
    await open(s);
    expect(await screen.findByRole('combobox', { name: 'Base model' })).toHaveTextContent('yolo26n');
    await userEvent.click(screen.getByRole('combobox', { name: 'Base model' }));
    expect(screen.queryByRole('option', { name: 'garbage-x' })).toBeNull();
  });

  it('does not offer a model whose own tier is free in a licensed family', async () => {
    const s = server();
    withContract(s, { ...contractFixture, families: contractFixture.families.map((family) => (family.id === 'ultralytics.detect' ? { ...family, tier: 'licensed' } : family)) });
    withModels(s, [...trainingModels, { id: 'free-x', name: 'free-x', family: 'ultralytics.detect', tier: 'free' }]);
    await renderApp('/datasets/ds_1/dsv_2/train', s.mock);
    await screen.findByRole('heading', { name: 'Train a model' });
    // The family's licence wins over the model's free tier, so the detect family stays hidden.
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Base model' })).toHaveTextContent('yolo26n-seg'));
    await userEvent.click(screen.getByRole('combobox', { name: 'Base model' }));
    expect(screen.queryByRole('option', { name: 'free-x' })).toBeNull();
  });

  it('offers no model and blocks Start when the contract query failed', async () => {
    const s = server();
    s.mock.on('GET', '/api/v1/catalog/training-contract', () => json({ code: 'http.500', detail: 'boom' }, 500));
    const view = await renderApp('/datasets/ds_1/dsv_2/train', s.mock);
    await screen.findByRole('heading', { name: 'Train a model' });
    // Once the contract query has failed for good, every model stays hidden (its family is unknown).
    await waitFor(() => expect(view.queryClient.getQueryState(contractKeys.contract)?.status).toBe('error'));
    expect(screen.getByRole('combobox', { name: 'Base model' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Start training' })).toBeDisabled();
    expect(screen.queryByText('yolo26n')).toBeNull();
  });

  it('offers no model and blocks Start while the contract is still pending', async () => {
    const s = server();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    s.mock.on('GET', '/api/v1/catalog/training-contract', async () => {
      await gate;
      return contractFixture;
    });
    await renderApp('/datasets/ds_1/dsv_2/train', s.mock);
    await screen.findByRole('heading', { name: 'Train a model' });
    expect(screen.getByRole('combobox', { name: 'Base model' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Start training' })).toBeDisabled();
    release();
  });

  it('shows no licence line when the models query failed', async () => {
    const s = server();
    s.mock.on('GET', '/api/v1/catalog/training-models', () => json({ code: 'http.500', detail: 'boom' }, 500));
    const view = await renderApp('/datasets/ds_1/dsv_2/train', s.mock);
    await screen.findByRole('heading', { name: 'Train a model' });
    // Once the models query has failed for good there is no licence to read: not the line, not "not recorded".
    await waitFor(() => expect(view.queryClient.getQueryState(trainingKeys.models)?.status).toBe('error'));
    expect(screen.queryByText(/Licence/)).toBeNull();
    expect(screen.getByRole('combobox', { name: 'Base model' })).toBeDisabled();
  });

  it.each([[{}], [{ code: '' }], [{ code: 5 }]])('reads a family licence of %j as not recorded', async (licence) => {
    const s = server();
    withContract(s, { ...contractFixture, families: contractFixture.families.map((family) => ({ ...family, licence })) });
    await open(s);
    expect(await screen.findByText('Licence not recorded yet')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Details' })).toBeNull();
  });

  it('marks the family warning as a note and keeps aria-controls pointing at the panel, closed and open', async () => {
    await open(server());
    const warning = await screen.findByText(/A model trained with this family/);
    expect(warning.closest('p')).toHaveAttribute('role', 'note');
    const toggle = screen.getByRole('button', { name: 'Details' });
    const controls = toggle.getAttribute('aria-controls');
    expect(controls).toBeTruthy();
    expect(document.getElementById(controls!)).toHaveAttribute('hidden');
    await userEvent.click(toggle);
    expect(document.getElementById(controls!)).not.toHaveAttribute('hidden');
    await userEvent.click(toggle);
    expect(document.getElementById(controls!)).toHaveAttribute('hidden');
  });
});

describe('the licence line under each option of the base model list', () => {
  const withContract = (s: Server, contract: unknown) => s.mock.on('GET', '/api/v1/catalog/training-contract', () => contract);
  const withModels = (s: Server, models: unknown) => s.mock.on('GET', '/api/v1/catalog/training-models', () => models);
  /** Each option's name and its licence line, in the order the list shows them. */
  const rows = () =>
    screen.getAllByRole('option').map((option) => ({
      name: document.getElementById(option.getAttribute('aria-labelledby') ?? '')?.textContent ?? '',
      licence: option.querySelector('.select-item-description')?.textContent ?? null,
    }));

  it('shows every option its licence code as a quiet second line', async () => {
    await open(server());
    await userEvent.click(screen.getByRole('combobox', { name: 'Base model' }));
    expect(rows().map((row) => row.licence)).toEqual([
      'AGPL-3.0', 'AGPL-3.0', 'AGPL-3.0', 'AGPL-3.0', 'AGPL-3.0', 'AGPL-3.0',
      'Apache-2.0', 'Apache-2.0', 'Apache-2.0', 'Apache-2.0',
      'AGPL-3.0', 'AGPL-3.0', 'AGPL-3.0',
      'Apache-2.0', 'Apache-2.0', 'Apache-2.0', 'Apache-2.0', 'Apache-2.0', 'Apache-2.0',
      'AGPL-3.0', 'AGPL-3.0', 'AGPL-3.0',
      'AGPL-3.0', 'AGPL-3.0', 'AGPL-3.0',
      'Apache-2.0', 'Apache-2.0', 'Apache-2.0',
    ]);
  });

  it('lets a model\'s own licence win over its family\'s', async () => {
    const s = server();
    withModels(s, [...trainingModels, { id: 'own-x', name: 'own-x', family: 'ultralytics.detect', licence: { code: 'MIT-only' } }]);
    await open(s);
    await userEvent.click(screen.getByRole('combobox', { name: 'Base model' }));
    expect(rows().find((row) => row.name === 'own-x')?.licence).toBe('MIT');
    expect(rows().find((row) => row.name === 'yolo26n')?.licence).toBe('AGPL-3.0');
  });

  it('says "Licence not recorded" on every option when no licence is recorded anywhere', async () => {
    const s = server();
    withContract(s, { ...contractFixture, families: contractFixture.families.map((family) => ({ ...family, licence: null })) });
    await open(s);
    await userEvent.click(screen.getByRole('combobox', { name: 'Base model' }));
    expect(rows().map((row) => row.licence)).toEqual(Array(28).fill('Licence not recorded'));
  });

  it('shows a code that looks like markup as literal text', async () => {
    const s = server();
    withModels(s, [...trainingModels, { id: 'markup-x', name: 'markup-x', family: 'ultralytics.detect', licence: { code: '<b>x</b>' } }]);
    await open(s);
    await userEvent.click(screen.getByRole('combobox', { name: 'Base model' }));
    expect(rows().find((row) => row.name === 'markup-x')?.licence).toBe('<b>x</b>');
    expect(document.querySelector('.select-content b')).toBeNull();
  });

  it('shows the line in the flat list too, when one task holds every model', async () => {
    const s = server();
    // Only the two detection families, so the contract's single detect task holds every model and the list stays flat.
    withModels(s, trainingModels.filter((m) => m.family === 'ultralytics.detect' || m.family === 'rfdetr.detect'));
    await open(s);
    await userEvent.click(screen.getByRole('combobox', { name: 'Base model' }));
    expect(screen.queryByRole('group', { name: 'Object detection' })).toBeNull();
    expect(rows().map((row) => row.licence)).toEqual([...Array(6).fill('AGPL-3.0'), ...Array(4).fill('Apache-2.0')]);
  });
});

describe('the charts of a run recorded before box loss was kept', () => {
  it('lists no Box loss line and draws no Loss chart (#161)', async () => {
    const s = server([run()]);
    s.epochs = [{ epoch: 1, boxLoss: null, map5095: 0.1 }, { epoch: 2, boxLoss: null, map5095: 0.25 }];
    await open(s, '?run=run-1');
    const panel = await screen.findByLabelText('Training run');
    expect(await within(panel).findByRole('img', { name: /^Accuracy \(mAP\)\./ })).toBeInTheDocument();
    expect(within(panel).queryByText('Box loss')).not.toBeInTheDocument();
    expect(within(panel).queryByRole('img', { name: /^Loss\./ })).not.toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'mAP50-95' })).toBeInTheDocument();
  });
});

describe('the place to run', () => {
  const oneMachine = {
    default: 'cloud',
    targets: [
      { type: 'cloud', available: true },
      { type: 'machine', machineId: 'AG01', name: 'Desk PC', available: true },
    ],
  };

  it('shows the paired machine when the remembered one is gone, and sends it', async () => {
    const s = server([], { computeTargets: { 'training.run': 'machine:GONE' } });
    s.mock.on('GET', '/api/v1/compute/targets', () => oneMachine);
    s.mock.on('GET', '/api/v1/compute/machines', () => ({ items: [] }));
    await open(s);
    const list = await screen.findByRole('radiogroup', { name: 'Linked Resources' });
    expect(within(list).getByRole('radio', { name: /Desk PC/ })).toBeChecked();
    await userEvent.click(screen.getByRole('button', { name: 'Start training' }));
    await waitFor(() => expect(s.starts).toHaveLength(1));
    expect(s.starts[0]!.body).toEqual(expect.objectContaining({ target: { type: 'machine', machineId: 'AG01' } }));
    // The fallback is only shown and sent: nothing was saved.
    expect(s.mock.callsTo('/api/v1/me/preferences').filter((call) => call.method === 'PATCH')).toHaveLength(0);
  });

  it('sends the cloud when the remembered machine is gone and none is paired', async () => {
    const s = server([], { computeTargets: { 'training.run': 'machine:GONE' } });
    await open(s);
    await userEvent.click(screen.getByRole('button', { name: 'Start training' }));
    await waitFor(() => expect(s.starts).toHaveLength(1));
    expect(s.starts[0]!.body).toEqual(expect.objectContaining({ target: { type: 'cloud' } }));
  });

  it('holds Start until the targets list has loaded', async () => {
    const s = server();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    s.mock.on('GET', '/api/v1/compute/targets', async () => {
      await gate;
      return oneMachine;
    });
    await open(s);
    expect(screen.getByRole('button', { name: 'Start training' })).toBeDisabled();
    release();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Start training' })).toBeEnabled());
  });

  it('holds Start until the saved choice has loaded', async () => {
    const s = server();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    s.mock.on('GET', '/api/v1/me/preferences', async () => {
      await gate;
      return {};
    });
    await open(s);
    expect(screen.getByRole('button', { name: 'Start training' })).toBeDisabled();
    release();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Start training' })).toBeEnabled());
  });

  it('does not hold Start when the targets list failed to load', async () => {
    const s = server();
    s.mock.on('GET', '/api/v1/compute/targets', () => json({ code: 'http.500', detail: 'boom' }, 500));
    await open(s);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Start training' })).toBeEnabled(), { timeout: 10000 });
  });

  it('holds Start and says so when both lists fail to load', async () => {
    const s = server();
    s.mock.on('GET', '/api/v1/compute/targets', () => json({ code: 'http.500', detail: 'boom' }, 500));
    s.mock.on('GET', '/api/v1/me/preferences', () => json({ code: 'http.500', detail: 'boom' }, 500));
    await open(s);
    expect(await screen.findByText('Could not check where to run. Trying again.', {}, { timeout: 10000 })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start training' })).toBeDisabled();
    expect(s.starts).toHaveLength(0);
  }, 20000);

  it('holds Start when the saved place is a machine and the targets list failed', async () => {
    const s = server([], { computeTargets: { 'training.run': 'machine:AG01' } });
    s.mock.on('GET', '/api/v1/compute/targets', () => json({ code: 'http.500', detail: 'boom' }, 500));
    await open(s);
    expect(await screen.findByText('Could not check where to run. Trying again.', {}, { timeout: 10000 })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start training' })).toBeDisabled();
    expect(s.starts).toHaveLength(0);
  }, 20000);

  it('does not flicker while the targets list keeps failing, and recovers when it loads', async () => {
    const s = server([], { computeTargets: { 'training.run': 'machine:AG01' } });
    let calls = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    s.mock.on('GET', '/api/v1/compute/targets', async () => {
      calls += 1;
      if (calls === 1) return json({ code: 'http.400', detail: 'boom' }, 400);
      if (calls === 2) {
        await gate;
        return json({ code: 'http.400', detail: 'boom' }, 400);
      }
      return oneMachine;
    });
    s.mock.on('GET', '/api/v1/compute/machines', () => ({ items: [] }));
    const view = await open(s);
    expect(await screen.findByText('Could not check where to run. Trying again.', {}, { timeout: 10000 })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start training' })).toBeDisabled();
    // A later try after a failure must not change the buttons while its answer is still on the way.
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await waitFor(() => expect(s.mock.callsTo('/api/v1/compute/targets')).toHaveLength(2), { timeout: 10000 });
    expect(screen.getByText('Could not check where to run. Trying again.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start training' })).toBeDisabled();
    // The list loads on a later try: the message goes and Start is offered.
    release();
    // A refetch while a fetch is in flight is folded into the one under way, so wait for the
    // released call to be answered before asking for another one.
    await waitFor(() => expect(view.queryClient.getQueryState(computeKeys.targets('training.run'))?.fetchStatus).toBe('idle'), { timeout: 10000 });
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Start training' })).toBeEnabled(), { timeout: 10000 });
    expect(screen.queryByText('Could not check where to run. Trying again.')).toBeNull();
    focusManager.setFocused(undefined);
  }, 20000);

  it('keeps Start enabled while the targets list keeps failing when nothing is saved', async () => {
    const s = server();
    let calls = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    s.mock.on('GET', '/api/v1/compute/targets', async () => {
      calls += 1;
      if (calls === 1) return json({ code: 'http.400', detail: 'boom' }, 400);
      if (calls === 2) {
        await gate;
        return json({ code: 'http.400', detail: 'boom' }, 400);
      }
      return oneMachine;
    });
    s.mock.on('GET', '/api/v1/compute/machines', () => ({ items: [] }));
    const view = await open(s);
    // Nothing is saved, so the cloud is the place: Start is offered even while the list fails.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Start training' })).toBeEnabled(), { timeout: 10000 });
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await waitFor(() => expect(s.mock.callsTo('/api/v1/compute/targets')).toHaveLength(2), { timeout: 10000 });
    expect(screen.getByRole('button', { name: 'Start training' })).toBeEnabled();
    release();
    // A refetch while a fetch is in flight is folded into the one under way, so wait for the
    // released call to be answered before asking for another one.
    await waitFor(() => expect(view.queryClient.getQueryState(computeKeys.targets('training.run'))?.fetchStatus).toBe('idle'), { timeout: 10000 });
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Start training' })).toBeEnabled(), { timeout: 10000 });
    focusManager.setFocused(undefined);
  }, 20000);

  it('shows the new choice again when the person comes back before the save has answered', async () => {
    const s = server();
    s.mock.on('GET', '/api/v1/compute/targets', () => oneMachine);
    s.mock.on('GET', '/api/v1/compute/machines', () => ({ items: [] }));
    // The save never answers.
    s.mock.on('PATCH', '/api/v1/me/preferences', () => new Promise<Response>(() => {}));
    const { router } = await open(s);
    await userEvent.click(await screen.findByRole('radio', { name: /Linked Resources/ }));
    const list = await screen.findByRole('radiogroup', { name: 'Linked Resources' });
    expect(within(list).getByRole('radio', { name: /Desk PC/ })).toBeChecked();
    // Leave and come back: the optimistic choice is still shown.
    await act(async () => {
      await router.navigate({ to: '/jobs' });
    });
    await act(async () => {
      await router.navigate({ to: '/datasets/$datasetId/$versionId/$optionId', params: { datasetId: 'ds_1', versionId: 'dsv_2', optionId: 'train' } });
    });
    const listAgain = await screen.findByRole('radiogroup', { name: 'Linked Resources' });
    expect(within(listAgain).getByRole('radio', { name: /Desk PC/ })).toBeChecked();
  });
});

describe('the GPU pick on Train', () => {
  // One machine with two GPUs: the picker shows its GPU step under the machine row.
  const twoGpus = {
    default: 'cloud',
    targets: [
      { type: 'cloud', available: true },
      {
        type: 'machine',
        machineId: 'AG01',
        name: 'DESK-PC',
        available: true,
        devices: [
          { deviceId: 'GPU-0', name: 'NVIDIA GeForce RTX 3090', vramMb: 24576, freeVramMb: 21000, available: true },
          { deviceId: 'GPU-1', name: 'NVIDIA GeForce RTX 3060', vramMb: 12288, freeVramMb: 12288, available: true },
        ],
      },
    ],
  };

  it('sends the pinned GPU with the run', async () => {
    const s = server();
    s.mock.on('GET', '/api/v1/compute/targets', () => twoGpus);
    await open(s);
    await userEvent.click(await screen.findByRole('radio', { name: /Linked Resources/ }));
    const step = await screen.findByRole('radiogroup', { name: 'GPU on DESK-PC' });
    await userEvent.click(within(step).getByRole('radio', { name: /RTX 3090/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Start training' }));
    await waitFor(() => expect(s.starts).toHaveLength(1));
    expect(s.starts[0]!.body).toEqual(expect.objectContaining({ target: { type: 'machine', machineId: 'AG01', deviceId: 'GPU-0' } }));
  });

  it('sends no device id for Any GPU', async () => {
    const s = server();
    s.mock.on('GET', '/api/v1/compute/targets', () => twoGpus);
    await open(s);
    await userEvent.click(await screen.findByRole('radio', { name: /Linked Resources/ }));
    const step = await screen.findByRole('radiogroup', { name: 'GPU on DESK-PC' });
    await userEvent.click(within(step).getByRole('radio', { name: /RTX 3090/ }));
    await userEvent.click(within(step).getByRole('radio', { name: /Any GPU/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Start training' }));
    await waitFor(() => expect(s.starts).toHaveLength(1));
    expect(s.starts[0]!.body).toEqual(expect.objectContaining({ target: { type: 'machine', machineId: 'AG01' } }));
  });

  it('sends no device id for a one-GPU machine', async () => {
    const s = server();
    s.mock.on('GET', '/api/v1/compute/targets', () => ({
      default: 'cloud',
      targets: [
        { type: 'cloud', available: true },
        { type: 'machine', machineId: 'AG01', name: 'DESK-PC', available: true, devices: [{ deviceId: 'GPU-0', name: 'RTX 3060', vramMb: 12288, freeVramMb: 12288, available: true }] },
      ],
    }));
    await open(s);
    await userEvent.click(await screen.findByRole('radio', { name: /Linked Resources/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Start training' }));
    await waitFor(() => expect(s.starts).toHaveLength(1));
    expect(s.starts[0]!.body).toEqual(expect.objectContaining({ target: { type: 'machine', machineId: 'AG01' } }));
  });

  it('shows the refusal line under the picker, keeps Start enabled, and re-reads the targets', async () => {
    const s = server();
    s.mock.on('GET', '/api/v1/compute/targets', () => twoGpus);
    s.mock.on('POST', '/api/v1/datasets/:id/versions/:vid/training-runs', () => json({ code: 'compute.device_busy', detail: 'The GPU is busy.' }, 409));
    await open(s);
    await userEvent.click(await screen.findByRole('radio', { name: /Linked Resources/ }));
    const step = await screen.findByRole('radiogroup', { name: 'GPU on DESK-PC' });
    await userEvent.click(within(step).getByRole('radio', { name: /RTX 3090/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Start training' }));
    expect(await screen.findByText('RTX 3090 on DESK-PC is busy right now. Choose another GPU, or Any GPU.')).toBeInTheDocument();
    // Start stays enabled: the refusal is advice about the choice, not a lock on the button.
    expect(screen.getByRole('button', { name: 'Start training' })).toBeEnabled();
    // The targets are read again, so the list can show the GPU's new state.
    await waitFor(() => expect(s.mock.callsTo('/api/v1/compute/targets').length).toBeGreaterThanOrEqual(2));
  });
});

describe('the dataset files (Export on a job card)', () => {
  it('opens folders in place and previews a picture', async () => {
    await openExport(server());
    const tree = await screen.findByRole('tree', { name: 'Dataset' });
    await userEvent.click(within(tree).getByRole('treeitem', { name: /previews/ }));
    const folder = await screen.findByRole('group', { name: 'Files in previews' });
    await userEvent.click(within(folder).getByRole('treeitem', { name: /000000\.jpg/ }));
    expect(await screen.findByRole('img', { name: 'Preview of previews/000000.jpg' })).toBeInTheDocument();
    // Closing the folder hides its files again.
    await userEvent.click(within(tree).getByRole('treeitem', { name: /previews/, expanded: true }));
    expect(screen.queryByRole('group', { name: 'Files in previews' })).toBeNull();
  });

  it('shows a skeleton while the dataset loads, after the short delay', async () => {
    const s = server();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    // Hold the summary's answer open (the newest route wins).
    s.mock.on('GET', '/api/v1/jobs/:id/dataset', async () => {
      await gate;
      return datasetSummary;
    });
    await openExport(s);
    // No loose "Loading dataset…" text while the tree is on its way.
    expect(screen.queryByText(/Loading dataset/)).toBeNull();
    vi.useFakeTimers();
    try {
      expect(document.querySelector('.skeleton')).toBeNull();
      act(() => {
        vi.advanceTimersByTime(300);
      });
      expect(screen.getByRole('status', { name: 'Loading dataset' })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
    release();
    await waitFor(() => expect(document.querySelector('.skeleton')).toBeNull());
    expect(await screen.findByRole('tree', { name: 'Dataset' })).toBeInTheDocument();
  });

  it('says so when tracking has not produced a dataset yet', async () => {
    const s = server();
    s.mock.on('GET', '/api/v1/jobs/:id/dataset', () => json({ code: 'http.404', detail: 'This job has no dataset yet.' }, 404));
    await openExport(s);
    expect(await screen.findByText(/dataset is empty/i)).toBeInTheDocument();
  });

  it('shows a text file as text', async () => {
    const s = server();
    s.mock.on('GET', '/api/v1/jobs/:id/dataset/files/content', () => new Response('{"objects":[]}', { headers: { 'content-type': 'application/json' } }));
    await openExport(s);
    const tree = await screen.findByRole('tree', { name: 'Dataset' });
    await userEvent.click(within(tree).getByRole('treeitem', { name: /objects\.json/ }));
    expect(await screen.findByText('{"objects":[]}')).toBeInTheDocument();
  });
});

describe('the form rules', () => {
  it('accepts the usual values and names the field that is wrong', () => {
    expect(validateForm({ epochs: '50', batchSize: '16', imageSize: '640' })).toEqual({});
    expect(Object.keys(validateForm({ epochs: '0', batchSize: '300', imageSize: '10.5' }))).toEqual(['epochs', 'batchSize', 'imageSize']);
    expect(validateForm({ epochs: '', batchSize: '16', imageSize: '640' }).epochs).toBeDefined();
  });
});

describe('the readiness line in the Setup box', () => {
  const withReadiness = (s: Server, readiness: unknown) =>
    s.mock.on('GET', '/api/v1/datasets/:id/versions/:vid', () => ({
      versionId: 'dsv_2', jobId: '1001', datasetId: 'ds_1', number: 2, name: 'v2', state: 'ready', frameCount: 300, classCounts: { car: 3, bus: 1 }, split: { train: 240, val: 60 },
      ...(readiness === undefined ? {} : { readiness }),
    }));
  const items = readinessFixture.items[0]!.readiness;

  it('starts collapsed above the presets, opens with Show, and links to the dataset', async () => {
    const s = server();
    withReadiness(s, items);
    await open(s);
    const setup = screen.getByRole('region', { name: 'Training setup' });
    const line = await within(setup).findByRole('group', { name: 'Dataset readiness' });
    expect(line).toHaveTextContent('2 things to check about this dataset');
    expect(setup.querySelector('.train-setup')!.firstElementChild).toBe(line);
    const toggle = within(line).getByRole('button', { name: 'Show' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(within(line).queryByRole('list')).toBeNull();
    await userEvent.click(toggle);
    expect(within(line).getByRole('button', { name: 'Hide' })).toHaveAttribute('aria-expanded', 'true');
    expect(within(line).getAllByRole('listitem')[0]).toHaveTextContent('Warning: Only 3 frames are labelled.');
    expect(within(line).getByRole('link', { name: 'Open dataset' })).toHaveAttribute('href', '/datasets/ds_1?version=dsv_2');
    await userEvent.click(within(line).getByRole('button', { name: 'Hide' }));
    expect(within(line).getByRole('button', { name: 'Show' })).toHaveAttribute('aria-expanded', 'false');
  });

  it('never disables Start training, even with warnings showing', async () => {
    const s = server();
    withReadiness(s, items);
    await open(s);
    const line = await screen.findByRole('group', { name: 'Dataset readiness' });
    await userEvent.click(within(line).getByRole('button', { name: 'Show' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Start training' })).toBeEnabled());
  });

  it.each([
    ['an empty list', []],
    ['null', null],
    ['an older API without the field', undefined],
  ])('shows no line for %s', async (_name, readiness) => {
    const s = server();
    withReadiness(s, readiness);
    await open(s);
    await screen.findByText('on Street v2 · 300 frames · 240 train / 60 validation · 2 classes');
    expect(screen.queryByRole('group', { name: 'Dataset readiness' })).toBeNull();
  });

  it('stays readable while a run locks the form', async () => {
    const s = server([run()]);
    withReadiness(s, items);
    await open(s, '?run=run-1');
    const line = await screen.findByRole('group', { name: 'Dataset readiness' });
    await userEvent.click(within(line).getByRole('button', { name: 'Show' }));
    expect(within(line).getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Start training' })).toBeDisabled(); // by the run, not by readiness
  });
});
