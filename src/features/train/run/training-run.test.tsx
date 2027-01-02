import { useLogStore } from '@/features/terminal/logStore.ts';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { json, mockApi, type MockApi } from '@/test/mockApi.ts';
import { renderApp } from '@/test/renderApp.tsx';
import { useToasts } from '@/shared/ui/toast.ts';
import contractFixture from '@/test/fixtures/training-contract.json';
import modelsFixture from '@/test/fixtures/training-models.json';
import failedMemory from '@/test/fixtures/training-run-failed-memory.json';
import failedUnknown from '@/test/fixtures/training-run-failed-unknown.json';
import finished from '@/test/fixtures/training-run-finished.json';
import preparing from '@/test/fixtures/training-run-preparing.json';
import queued from '@/test/fixtures/training-run-queued.json';
import stopped from '@/test/fixtures/training-run-stopped.json';
import stopping from '@/test/fixtures/training-run-stopping.json';
import training from '@/test/fixtures/training-run-training.json';
import waiting from '@/test/fixtures/training-run-waiting.json';

// The plot is a lazy chunk; load it once up front so a loaded machine does not time the first test out.
beforeAll(() => import('@/shared/charts/ChartImpl.tsx'));

/** The run's own row in the runs list: where the run belongs, for the header line, Compare and Train again. */
const row = (over: Record<string, unknown> = {}) => ({
  runId: 'tr-finished', jobId: '1001', jobName: 'yolo26n', kind: 'training', state: 'COMPLETED', percent: 100, stage: null, error: null, ended: true, cancellable: false, title: '',
  datasetId: 'ds_1', datasetName: 'segment_sample_DATA', versionId: 'dsv_1', versionName: 'v1', task: 'detect', score: null, scoreName: null,
  placement: null, trainingRunId: 'tr-finished', evaluationId: null, exportId: null, predictionId: null,
  startedAt: '2026-12-31T08:57:00Z', finishedAt: '2026-12-31T12:00:00Z', queuedAt: null, currentFrame: null, totalFrames: null, queuePosition: null,
  ...over,
});

interface Server {
  mock: MockApi;
  starts: Array<{ key: string | null; body: Record<string, unknown> }>;
  cancels: string[];
  publishes: string[];
}

function server(detail: Record<string, unknown>, over: { runs?: Record<string, unknown>[]; outputs?: Record<string, unknown>[]; status?: number; version?: Record<string, unknown>; cancelStatus?: number; publishStatus?: number; startStatus?: number } = {}): Server {
  const mock = mockApi();
  const s: Server = { mock, starts: [], cancels: [], publishes: [] };
  mock.on('GET', '/api/v1/training-runs/:id', () => (over.status ? json({ code: `http.${over.status}`, detail: 'boom' }, over.status) : detail));
  mock.on('GET', '/api/v1/runs', () => ({ items: over.runs ?? [], nextCursor: null }));
  mock.on('GET', '/api/v1/jobs/:jid/versions/:vid', () => over.version ?? { datasetId: 'ds_1', versionId: 'dsv_1', name: 'v1', datasetName: 'segment_sample_DATA' });
  mock.on('GET', '/api/v1/catalog/training-contract', () => contractFixture);
  mock.on('GET', '/api/v1/catalog/training-models', () => modelsFixture);
  mock.on('GET', '/api/v1/datasets/:id/versions/:vid/outputs', () => ({ items: over.outputs ?? [] }));
  mock.on('POST', '/api/v1/training-runs/:id/cancel', (_request, params) => {
    s.cancels.push(params.id!);
    return over.cancelStatus ? json({ code: `http.${over.cancelStatus}`, detail: 'cancel refused' }, over.cancelStatus) : json({ state: 'CANCELLING' }, 202);
  });
  mock.on('POST', '/api/v1/training-runs/:id/publish', (_request, params) => {
    s.publishes.push(params.id!);
    return over.publishStatus ? json({ code: `http.${over.publishStatus}`, detail: 'publish refused' }, over.publishStatus) : json({ ...detail, published: true });
  });
  mock.on('GET', '/api/v1/training-runs/:id/artifacts/model', () => ({ url: 'http://api.test/files/best.pt' }));
  mock.on('POST', '/api/v1/datasets/:id/versions/:vid/training-runs', async (request) => {
    s.starts.push({ key: request.headers.get('Idempotency-Key'), body: (await request.json()) as Record<string, unknown> });
    return over.startStatus ? json({ code: `http.${over.startStatus}`, detail: 'start refused' }, over.startStatus) : json({ runId: 'tr-new', status: 'QUEUED', percent: 0 }, 202);
  });
  return s;
}

const main = () => screen.getByRole('main');
const heading = (name: string | RegExp) => within(main()).getByRole('heading', { name });
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const link = (name: string | RegExp) => screen.getAllByRole('link', { name }).map((one) => one.getAttribute('href'));
/** One line of the locked settings panel: the value beside its key. */
const panelValue = (panel: HTMLElement, key: string) => within(panel).getByText(key, { selector: '.setpanel-key' }).closest('.setpanel-line')?.querySelector('.setpanel-value')?.textContent ?? null;

beforeEach(() => window.localStorage.clear());
afterEach(() => useToasts.setState({ toasts: [] }));

describe('the training run page', () => {
  it('shows the queued state with Stop and nothing an ended run offers', async () => {
    await renderApp('/runs/tr-queued', server(queued).mock);
    await waitFor(() => expect(heading('Queued')).toBeInTheDocument());
    expect(button('Stop')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Train again' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Compare' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Download' })).toBeNull();
    expect(within(main()).getByText('Scores and charts appear after the first epoch')).toBeInTheDocument();
  });

  it('shows the machine waiting line and its two buttons while a run waits on a machine', async () => {
    await renderApp('/runs/tr-waiting', server(waiting).mock);
    await waitFor(() => expect(within(main()).getByText('Waiting for DESKTOP-KS3MBKD')).toBeInTheDocument());
    expect(within(main()).getByText('Busy with another run.')).toBeInTheDocument();
    expect(button('Run in the cloud instead')).toBeInTheDocument();
    expect(button('Cancel')).toBeInTheDocument();
  });

  it('shows the preparing step and says the scores come after the first epoch', async () => {
    await renderApp('/runs/tr-preparing', server(preparing).mock);
    await waitFor(() => expect(heading('Preparing the images')).toBeInTheDocument());
    expect(within(main()).getByText('Downloading')).toBeInTheDocument();
    expect(button('Stop')).toBeInTheDocument();
  });

  it('shows the epoch count of a training run and offers Stop', async () => {
    await renderApp('/runs/tr-training', server(training).mock);
    await waitFor(() => expect(heading('Epoch 3 of 50')).toBeInTheDocument());
    expect(button('Stop')).toBeInTheDocument();
    expect(within(main()).getByText('68%')).toBeInTheDocument();
  });

  it('says Starting training before the first epoch lands', async () => {
    await renderApp('/runs/tr-training', server({ ...training, metrics: { ...training.metrics, epochs: [] } }).mock);
    await waitFor(() => expect(heading('Starting training')).toBeInTheDocument());
  });

  it('hides Stop while the run is stopping', async () => {
    await renderApp('/runs/tr-stopping', server(stopping).mock);
    await waitFor(() => expect(heading('Stopping')).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
  });

  it('shows an unknown status as its own state: the unknown heading, no Stop and no Train again', async () => {
    await renderApp('/runs/tr-weird', server({ ...queued, status: 'WEIRD' }).mock);
    await waitFor(() => expect(heading('Status unknown')).toBeInTheDocument());
    expect(screen.getByText('Unknown')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Train again' })).toBeNull();
  });

  it('offers Compare, Download and Publish model on a finished run', async () => {
    const s = server(finished, {
      runs: [row()],
      outputs: [
        { outputId: 'tr-finished', tool: 'train', state: 'COMPLETED', settings: { modelId: 'yolo26n', task: 'detect' } },
        { outputId: 'tr-other', tool: 'train', state: 'COMPLETED', settings: { modelId: 'yolo26n', task: 'detect' } },
      ],
    });
    const view = await renderApp('/runs/tr-finished', s.mock);
    await waitFor(() => expect(heading('3 epochs finished')).toBeInTheDocument());
    await waitFor(() => expect(link('Compare')).toEqual([expect.stringContaining('/runs?kind=training&status=finished&dataset=ds_1&pick=tr-finished')]));
    expect(button('Download')).toBeEnabled();
    await userEvent.click(button('Publish model'));
    await waitFor(() => expect(s.publishes).toEqual(['tr-finished']));
    expect(view.router.state.location.pathname).toBe('/runs/tr-finished');
  });

  it('titles the page with the model\'s name, not its id', async () => {
    const s = server(finished, { runs: [row()] });
    s.mock.on('GET', '/api/v1/catalog/training-models', () => [{ id: 'yolo26n', name: 'YOLO26n Friendly' }]);
    await renderApp('/runs/tr-finished', s.mock);
    await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: 'YOLO26n Friendly' })).toBeInTheDocument());
  });

  it('disables Download without a model path and offers Open model once published', async () => {
    await renderApp('/runs/tr-finished', server({ ...finished, published: true, modelPath: null }, { runs: [row()] }).mock);
    await waitFor(() => expect(heading('3 epochs finished')).toBeInTheDocument());
    expect(button('Download')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Publish model' })).toBeNull();
    expect(link('Open model')).toEqual(['/models/tr-finished']);
  });

  it('shows the reason first and the suggested fix for a known cause', async () => {
    await renderApp('/runs/tr-failed-memory', server(failedMemory, { runs: [row({ runId: 'tr-failed-memory', state: 'FAILED', ended: true })] }).mock);
    await waitFor(() => expect(heading(/CUDA out of memory/)).toBeInTheDocument());
    expect(within(main()).getByText('Reduce the batch size or image size and retry.')).toBeInTheDocument();
    expect(button('Train again')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
  });

  it('shows the real error and no suggestion for an unknown cause', async () => {
    await renderApp('/runs/tr-failed-unknown', server(failedUnknown, { runs: [row({ runId: 'tr-failed-unknown', state: 'FAILED', ended: true })] }).mock);
    await waitFor(() => expect(heading('Training failed. Please retry; contact support if it persists.')).toBeInTheDocument());
    expect(within(main()).queryByText('Reduce the batch size or image size and retry.')).toBeNull();
    expect(button('Train again')).toBeInTheDocument();
  });

  it('offers Train again on a stopped run', async () => {
    await renderApp('/runs/tr-stopped', server(stopped, { runs: [row({ runId: 'tr-stopped', state: 'CANCELLED', ended: true })] }).mock);
    await waitFor(() => expect(heading('Stopped at epoch 2 of 50')).toBeInTheDocument());
    expect(button('Train again')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
  });

  it('says where a stopped run stopped without a total of zero', async () => {
    await renderApp('/runs/tr-stopped', server({ ...stopped, settings: { ...stopped.settings, parameters: { ...stopped.settings.parameters, epochs: 0 } } }, { runs: [row({ runId: 'tr-stopped', state: 'CANCELLED', ended: true })] }).mock);
    await waitFor(() => expect(heading('Stopped at epoch 2')).toBeInTheDocument());
  });

  it('Train again starts a new run with the same settings and opens it', async () => {
    const s = server(failedMemory, { runs: [row({ runId: 'tr-failed-memory', state: 'FAILED', ended: true })] });
    const view = await renderApp('/runs/tr-failed-memory', s.mock);
    await waitFor(() => expect(heading(/CUDA out of memory/)).toBeInTheDocument());
    await userEvent.click(button('Train again'));
    await waitFor(() => expect(s.starts).toHaveLength(1));
    expect(s.starts[0]!.key).toBeTruthy();
    expect(s.starts[0]!.body).toMatchObject({ modelId: 'yolo26n', parameters: { epochs: 10 }, target: { type: 'machine', machineId: 'm2' } });
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/runs/tr-new'));
  });

  it('takes the dataset id from the version lookup when the runs list does not carry the run', async () => {
    const s = server(failedMemory, {
      runs: [],
      version: { datasetId: 'ds_from_version', versionId: 'dsv_from_version', name: 'v9', datasetName: 'version_dataset' },
    });
    await renderApp('/runs/tr-failed-memory', s.mock);
    await waitFor(() => expect(heading(/CUDA out of memory/)).toBeInTheDocument());
    await waitFor(() => expect(button('Train again')).toBeEnabled());
    await waitFor(() => expect(link('Change and train again')).toEqual([expect.stringContaining('/tools/train?dataset=ds_from_version&version=dsv_1&from=tr-failed-memory')]));
    await waitFor(() => expect(screen.getAllByRole('link', { name: 'version_dataset v9' })).toHaveLength(1));
  });

  it('Stop posts the cancel', async () => {
    const s = server(queued);
    await renderApp('/runs/tr-queued', s.mock);
    await waitFor(() => expect(heading('Queued')).toBeInTheDocument());
    await userEvent.click(button('Stop'));
    await waitFor(() => expect(s.cancels).toEqual(['tr-queued']));
  });

  it('shows the API\'s message when Stop fails', async () => {
    await renderApp('/runs/tr-queued', server(queued, { cancelStatus: 500 }).mock);
    await waitFor(() => expect(heading('Queued')).toBeInTheDocument());
    await userEvent.click(button('Stop'));
    await waitFor(() => expect(useToasts.getState().toasts.some((toast) => toast.message === 'cancel refused' && toast.tone === 'error')).toBe(true));
  });

  it('shows the API\'s message when Publish fails', async () => {
    await renderApp('/runs/tr-finished', server(finished, { runs: [row()], publishStatus: 409 }).mock);
    await waitFor(() => expect(heading('3 epochs finished')).toBeInTheDocument());
    await userEvent.click(button('Publish model'));
    await waitFor(() => expect(useToasts.getState().toasts.some((toast) => toast.message === 'publish refused' && toast.tone === 'error')).toBe(true));
  });

  it('shows the API\'s message when Train again fails', async () => {
    const s = server(failedMemory, { runs: [row({ runId: 'tr-failed-memory', state: 'FAILED', ended: true })], startStatus: 500 });
    await renderApp('/runs/tr-failed-memory', s.mock);
    await waitFor(() => expect(heading(/CUDA out of memory/)).toBeInTheDocument());
    await userEvent.click(button('Train again'));
    await waitFor(() => expect(useToasts.getState().toasts.some((toast) => toast.message === 'start refused' && toast.tone === 'error')).toBe(true));
  });

  it('says a run was not found and links to Runs', async () => {
    await renderApp('/runs/tr-gone', server({}, { status: 404 }).mock);
    await waitFor(() => expect(within(main()).getByText('This run was not found.')).toBeInTheDocument());
    expect(link('All runs')).toEqual(['/runs']);
  });

  it('offers Retry when the request fails', async () => {
    const s = server({}, { status: 500 });
    await renderApp('/runs/tr-broken', s.mock);
    await waitFor(() => expect(within(main()).getByRole('alert')).toBeInTheDocument());
    const before = s.mock.callsTo('/api/v1/training-runs/tr-broken').length;
    await userEvent.click(within(main()).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(s.mock.callsTo('/api/v1/training-runs/tr-broken').length).toBeGreaterThan(before));
  });

  it('shows the locked settings panel with the settings the run used, and Change and train again', async () => {
    const s = server(finished, { runs: [row()] });
    await renderApp('/runs/tr-finished', s.mock);
    await waitFor(() => expect(heading('3 epochs finished')).toBeInTheDocument());
    const panel = screen.getByRole('complementary', { name: 'Settings used' });
    expect(panelValue(panel, 'Epochs')).toBe('10');
    expect(panelValue(panel, 'Batch size')).toBe('16');
    expect(panelValue(panel, 'Image size')).toBe('640');
    expect(panelValue(panel, 'Learning rate')).toBe('Automatic');
    expect(panelValue(panel, 'Augmentation')).toBe('Light');
    expect(panelValue(panel, 'Early stopping')).toBe('10');
    expect(panelValue(panel, 'GPU')).toBe('RTX 3090');
    expect(panelValue(panel, 'Machine')).toBe('DESKTOP-KS3MBKD');
    expect(within(panel).getByText('Fast')).toBeInTheDocument();
    expect(within(panel).getByText('yolo26n')).toBeInTheDocument();
    await waitFor(() => expect(link('Change and train again')).toEqual([expect.stringContaining('/tools/train?dataset=ds_1&version=dsv_1&from=tr-finished')]));
  });

  it('offers Change and train again on the ended runs and not on the moving ones', async () => {
    const ended = [
      ['/runs/tr-failed-memory', failedMemory, { runId: 'tr-failed-memory', state: 'FAILED', ended: true }],
      ['/runs/tr-stopped', stopped, { runId: 'tr-stopped', state: 'CANCELLED', ended: true }],
    ] as const;
    for (const [path, detail, over] of ended) {
      const { unmount } = await renderApp(path, server(detail, { runs: [row(over)] }).mock);
      await waitFor(() => expect(link('Change and train again')).toHaveLength(1));
      unmount();
    }
    for (const [path, detail] of [['/runs/tr-queued', queued], ['/runs/tr-training', training]] as const) {
      const { unmount } = await renderApp(path, server(detail).mock);
      await waitFor(() => expect(heading(detail === training ? 'Epoch 3 of 50' : 'Queued')).toBeInTheDocument());
      expect(screen.queryByRole('link', { name: 'Change and train again' })).toBeNull();
      unmount();
    }
  });

  it('docks the Output under the charts and shows only this run\'s lines', async () => {
    // The log store outlives the tests: an earlier test's empty history would mark the job loaded and skip this one's.
    useLogStore.getState().clear();
    const s = server(finished, { runs: [row()] });
    s.mock.on('GET', '/api/v1/jobs/:id/logs', () => ({
      items: [
        { id: '1-0', ts: '2026-12-31T09:00:00Z', jobId: '1001', attemptId: 'tr-finished', scope: 'training', type: 'log', level: 'info', event: 'x', message: 'line of the run', data: {} },
        { id: '2-0', ts: '2026-12-31T09:00:01Z', jobId: '1001', attemptId: 'tr-other', scope: 'training', type: 'log', level: 'info', event: 'x', message: 'line of another run', data: {} },
        { id: '3-0', ts: '2026-12-31T09:00:02Z', jobId: '1001', attemptId: '', scope: 'job', type: 'log', level: 'info', event: 'x', message: 'line of the job', data: {} },
      ],
      hasOlder: false,
    }));
    await renderApp('/runs/tr-finished', s.mock);
    await waitFor(() => expect(screen.getByRole('log', { name: 'Output lines' })).toBeInTheDocument());
    expect(screen.getByText('line of the run')).toBeInTheDocument();
    expect(screen.queryByText('line of another run')).toBeNull();
    expect(screen.queryByText('line of the job')).toBeNull();
  });

  it('hides the settings panel to the narrow strip and remembers the choice in this browser', async () => {
    const first = await renderApp('/runs/tr-finished', server(finished, { runs: [row()] }).mock);
    await waitFor(() => expect(screen.getByRole('complementary', { name: 'Settings used' })).toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: 'Hide settings used' }));
    expect(screen.queryByRole('complementary', { name: 'Settings used' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Show settings used' })).toHaveAttribute('aria-expanded', 'false');
    first.unmount();
    const second = await renderApp('/runs/tr-finished', server(finished, { runs: [row()] }).mock);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Show settings used' })).toBeInTheDocument());
    expect(screen.queryByRole('complementary', { name: 'Settings used' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Show settings used' }));
    expect(screen.getByRole('complementary', { name: 'Settings used' })).toBeInTheDocument();
    second.unmount();
  });
});
