import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import contractFixture from '@/test/fixtures/training-contract.json';
import modelsFixture from '@/test/fixtures/training-models.json';
import { useToasts } from '@/shared/ui/toast.ts';
import { json, mockApi, type MockApi } from '@/test/mockApi.ts';
import { renderApp } from '@/test/renderApp.tsx';

/** One dataset as the library list carries it, with four sample pictures. */
function dataset(over: Record<string, unknown> = {}) {
  return {
    datasetId: 'ds_1',
    name: 'segment_sample_DATA',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-20T00:00:00Z',
    sourceJobIds: ['1003'],
    sourceVideo: 'witcher.mp4',
    jobDeleted: false,
    jobName: 'test_with_multi',
    versionCount: 1,
    frameCount: 492,
    classCounts: { car: 400, person: 92 },
    classColors: {},
    outputsCount: 1,
    sizeBytes: 1572864,
    samples: [0, 1, 2, 3].map((frame) => ({ frame, jobId: '1003', split: 'train', previewUrl: `/api/v1/jobs/1003/frames/${frame}`, boxes: [], findings: [] })),
    newestVersion: { versionId: 'dsv_1', jobId: '1003', datasetId: 'ds_1', number: 1, name: 'v1', notes: '', createdAt: '2026-12-20T00:00:00Z', source: 'draft', state: 'ready', error: null, frameCount: 492, classCounts: { car: 400, person: 92 }, split: { train: 400, val: 92 }, sizeBytes: 1572864 },
    ...over,
  };
}

/** The version the dataset's newest one is, as the versions list carries it. */
const version = { versionId: 'dsv_1', jobId: '1003', datasetId: 'ds_1', number: 1, name: 'v1', notes: '', createdAt: '2026-12-20T00:00:00Z', source: 'draft', state: 'ready', error: null, frameCount: 492, classCounts: { car: 400, person: 92 }, split: { train: 400, val: 92 }, sizeBytes: 1572864 };

/** One train output of the version, as the outputs list carries it. */
function trainOutput(over: Record<string, unknown> = {}) {
  return {
    outputId: 'out_1',
    jobId: '1003',
    kind: 'training',
    tool: 'train',
    state: 'COMPLETED',
    percent: 100,
    settings: { modelId: 'yolo26n', preset: 'fast', parameters: { epochs: 10, batchSize: 4, imageSize: 640 } },
    result: null,
    createdAt: '2026-12-20T00:00:00Z',
    endedAt: '2026-12-20T01:00:00Z',
    error: null,
    versionId: 'dsv_1',
    ...over,
  };
}

function server(datasets: Array<Record<string, unknown>> = [dataset()], outputs: Array<Record<string, unknown>> = []): MockApi {
  const mock = mockApi();
  mock.on('GET', '/api/v1/datasets', () => ({ items: datasets }));
  mock.on('GET', '/api/v1/datasets/:datasetId', (_request, params) => datasets.find((d) => d.datasetId === params.datasetId) ?? json({ code: 'http.404', detail: 'not found' }, 404));
  mock.on('GET', '/api/v1/datasets/:datasetId/versions', () => ({ items: [version] }));
  mock.on('GET', '/api/v1/datasets/:datasetId/versions/:versionId', () => version);
  mock.on('GET', '/api/v1/datasets/:datasetId/versions/:versionId/outputs', () => ({ items: outputs }));
  mock.on('GET', '/api/v1/catalog/training-contract', () => contractFixture);
  mock.on('GET', '/api/v1/catalog/training-models', () => modelsFixture);
  mock.on('GET', '/api/v1/jobs/:id/frames/:frame', () => new Response(new Uint8Array([137, 80, 78, 71]), { headers: { 'content-type': 'image/png' } }));
  return mock;
}

const slot = () => document.querySelector('.view-slot') as HTMLElement;
const startButton = () => screen.getByRole('button', { name: 'Start training' });

describe('the Train tool page', () => {
  it('with no dataset in the address the chooser takes the place of the card and Start training is off', async () => {
    await renderApp('/tools/train', server());
    expect(await within(slot()).findByRole('heading', { level: 2, name: 'Choose a dataset to train on' })).toBeInTheDocument();
    expect(startButton()).toBeDisabled();
    expect(within(slot()).getByText('Choose a dataset first.')).toBeInTheDocument();
  });

  it('with a dataset the card shows the four pictures, the version select, the boxes per class and the split', async () => {
    await renderApp('/tools/train?dataset=ds_1&version=dsv_1', server());
    // The Change button only exists on the loaded card, so it is the wait for the skeleton to be replaced.
    await within(slot()).findByRole('button', { name: 'Change' });
    const card = within(slot()).getByRole('region', { name: 'Dataset' });
    expect(card.querySelectorAll('.train-tool-pic img')).toHaveLength(4);
    expect(within(card).getByRole('combobox', { name: 'Dataset version' })).toBeInTheDocument();
    expect(await within(card).findByRole('button', { name: 'Change' })).toBeInTheDocument();
    expect(within(card).getByText('492 images, 492 boxes, 2 classes, 1.5 MB, from witcher.mp4')).toBeInTheDocument();
    expect(within(card).getByText('car')).toBeInTheDocument();
    expect(within(card).getByText('400')).toBeInTheDocument();
    expect(within(card).getByText(/400 train, 92 validation/)).toBeInTheDocument();
    // With a dataset chosen and no run going, Start training is on (the next brief wires what it does).
    expect(startButton()).toBeEnabled();
  });

  it('a dataset with no ready version keeps Start training off and asks for a version', async () => {
    const mock = server();
    mock.on('GET', '/api/v1/datasets/:datasetId/versions', () => ({ items: [] }));
    await renderApp('/tools/train?dataset=ds_1', mock);
    expect(await within(slot()).findByText('Choose a dataset version.')).toBeInTheDocument();
    expect(startButton()).toBeDisabled();
  });

  it('Change goes back to the chooser', async () => {
    await renderApp('/tools/train?dataset=ds_1&version=dsv_1', server());
    // The skeleton card is replaced by the real one, so the button is looked up through the slot, not a stale card.
    await userEvent.click(await within(slot()).findByRole('button', { name: 'Change' }));
    expect(await within(slot()).findByRole('heading', { level: 2, name: 'Choose a dataset to train on' })).toBeInTheDocument();
    expect(startButton()).toBeDisabled();
    expect(within(slot()).getByText('Choose a dataset first.')).toBeInTheDocument();
  });

  it('an active run on the version shows the banner with Open the run and keeps Start training off', async () => {
    await renderApp('/tools/train?dataset=ds_1&version=dsv_1', server([dataset()], [trainOutput({ outputId: 'out_live', state: 'TRAINING' })]));
    await waitFor(() => expect(document.querySelector('.train-tool-banner')).not.toBeNull());
    const banner = document.querySelector('.train-tool-banner') as HTMLElement;
    expect(banner).toHaveTextContent('A training run is already in progress.');
    expect(within(banner).getByRole('link', { name: 'Open the run' })).toHaveAttribute('href', '/runs/out_live');
    expect(startButton()).toBeDisabled();
    // The panel footer carries the same reason while Start is off.
    expect(document.querySelector('.train-tool-foot-warn')).toHaveTextContent('A training run is already in progress.');
  });

  it('Use settings copies the run into the panel and the row then reads In the panel', async () => {
    await renderApp('/tools/train?dataset=ds_1&version=dsv_1', server([dataset()], [trainOutput()]));
    const runs = await within(slot()).findByRole('region', { name: 'Earlier training runs' });
    expect(await within(runs).findByRole('button', { name: 'Use settings' })).toBeInTheDocument();
    await userEvent.click(await within(runs).findByRole('button', { name: 'Use settings' }));
    expect(await within(runs).findByRole('status')).toHaveTextContent('In the panel');
    expect(within(runs).queryByRole('button', { name: 'Use settings' })).toBeNull();
    // The panel now holds the run's settings: epochs 10, not the preset's 50.
    expect(screen.getByRole('spinbutton', { name: 'Epochs' })).toHaveValue(10);
  });

  it('?from= does the same on load', async () => {
    await renderApp('/tools/train?dataset=ds_1&version=dsv_1&from=out_1', server([dataset()], [trainOutput()]));
    const runs = await within(slot()).findByRole('region', { name: 'Earlier training runs' });
    expect(await within(runs).findByText('In the panel')).toBeInTheDocument();
    expect(screen.getByRole('spinbutton', { name: 'Epochs' })).toHaveValue(10);
  });
});

/** One machine with two GPUs, the first of them busy: the shape the refusal line is read from. */
const twoGpusBusy = {
  default: 'cloud',
  targets: [
    { type: 'cloud', available: true },
    {
      type: 'machine',
      machineId: 'AG01',
      name: 'DESK-PC',
      available: true,
      devices: [
        { deviceId: 'GPU-0', name: 'RTX 3090', vramMb: 24576, freeVramMb: 0, available: false, reason: 'busy' },
        { deviceId: 'GPU-1', name: 'RTX 3060', vramMb: 12288, freeVramMb: 12288, available: true },
      ],
    },
  ],
};

/** One machine, no GPUs reported: the place a saved choice remembers. */
const oneMachine = {
  default: 'cloud',
  targets: [
    { type: 'cloud', available: true },
    { type: 'machine', machineId: 'AG01', name: 'DESK-PC', available: true },
  ],
};

/** The form server: every route the form reads, and the records of what the page sent. */
function formServer(
  over: {
    models?: unknown;
    contract?: unknown;
    targets?: unknown;
    machines?: unknown;
    workloads?: unknown;
    prefs?: unknown;
    outputs?: Array<Record<string, unknown>>;
  } = {},
) {
  const mock = mockApi();
  const starts: Array<{ key: string | null; body: Record<string, unknown> }> = [];
  const patches: Array<Record<string, unknown>> = [];
  mock.on('GET', '/api/v1/datasets', () => ({ items: [dataset()] }));
  mock.on('GET', '/api/v1/datasets/:datasetId', () => dataset());
  mock.on('GET', '/api/v1/datasets/:datasetId/versions', () => ({ items: [version] }));
  mock.on('GET', '/api/v1/datasets/:datasetId/versions/:versionId', () => version);
  mock.on('GET', '/api/v1/datasets/:datasetId/versions/:versionId/outputs', () => ({ items: over.outputs ?? [] }));
  mock.on('GET', '/api/v1/catalog/training-contract', () => over.contract ?? contractFixture);
  mock.on('GET', '/api/v1/catalog/training-models', () => over.models ?? modelsFixture);
  mock.on('GET', '/api/v1/compute/targets', () => over.targets ?? { default: 'cloud', targets: [{ type: 'cloud', available: true }] });
  mock.on('GET', '/api/v1/compute/machines', () => over.machines ?? { items: [] });
  mock.on('GET', '/api/v1/compute/workloads', () => over.workloads ?? []);
  mock.on('GET', '/api/v1/me/preferences', () => over.prefs ?? {});
  mock.on('PATCH', '/api/v1/me/preferences', async (request) => {
    patches.push((await request.json()) as Record<string, unknown>);
    return over.prefs ?? {};
  });
  mock.on('POST', '/api/v1/datasets/:datasetId/versions/:versionId/training-runs', async (request) => {
    starts.push({ key: request.headers.get('Idempotency-Key'), body: (await request.json()) as Record<string, unknown> });
    return json({ runId: 'run-2', status: 'QUEUED', percent: 0 }, 202);
  });
  // The run page that Start training navigates to.
  mock.on('GET', '/api/v1/runs', () => ({ items: [], nextCursor: null }));
  mock.on('GET', '/api/v1/training-runs/:id', () => ({ runId: 'run-2', status: 'QUEUED', percent: 0, jobId: '1003', versionId: 'dsv_1', metrics: { epochs: [] } }));
  mock.on('GET', '/api/v1/jobs/:id/versions/:versionId', () => ({ datasetId: 'ds_1', versionId: 'dsv_1', name: 'v1', datasetName: 'segment_sample_DATA' }));
  return { mock, starts, patches };
}

/** Opens the panel's base model list. */
async function openModels() {
  await userEvent.click(await screen.findByRole('button', { name: 'Base model' }));
}

describe('the Train tool page, the form rules', () => {
  beforeEach(() => useToasts.setState({ toasts: [] }));

  it('hides a licensed model from the list and never chooses it', async () => {
    const s = formServer({ models: [...modelsFixture, { id: 'licensed-x', name: 'licensed-x', family: 'ultralytics.detect', tier: 'licensed', licence: null }] });
    await renderApp('/tools/train?dataset=ds_1&version=dsv_1', s.mock);
    expect(await screen.findByRole('button', { name: 'Base model' })).toHaveTextContent('yolo26n');
    await openModels();
    expect(screen.queryByRole('option', { name: /licensed-x/ })).toBeNull();
  });

  it('hides the models of a licensed family when the model carries no tier of its own', async () => {
    const s = formServer({
      contract: { ...contractFixture, families: contractFixture.families.map((family) => (family.id === 'ultralytics.detect' ? { ...family, tier: 'licensed' } : family)) },
    });
    await renderApp('/tools/train?dataset=ds_1&version=dsv_1', s.mock);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Base model' })).toHaveTextContent('yolo26n-seg'));
    await openModels();
    expect(within(screen.getByRole('group', { name: 'Object detection' })).queryByRole('option', { name: /^yolo26/ })).toBeNull();
  });

  it('falls back to the first allowed model when an earlier run used a licensed one', async () => {
    const s = formServer({
      models: [...modelsFixture, { id: 'licensed-x', name: 'licensed-x', family: 'ultralytics.detect', tier: 'licensed', licence: null }],
      outputs: [trainOutput({ outputId: 'out_licensed', settings: { modelId: 'licensed-x' } })],
    });
    await renderApp('/tools/train?dataset=ds_1&version=dsv_1&from=out_licensed', s.mock);
    // The earlier run's model is hidden, so the first allowed one is chosen.
    expect(await screen.findByRole('button', { name: 'Base model' })).toHaveTextContent('yolo26n');
  });

  it('fills image size 224 and batch 64 for a classifier and starts the run with them', async () => {
    const s = formServer();
    await renderApp('/tools/train?dataset=ds_1&version=dsv_1', s.mock);
    await openModels();
    await userEvent.click(await screen.findByRole('option', { name: /ConvNeXt-Tiny/ }));
    expect(screen.getByRole('spinbutton', { name: 'Image size' })).toHaveValue(224);
    expect(screen.getByRole('spinbutton', { name: 'Batch size' })).toHaveValue(64);
    await userEvent.click(screen.getByRole('button', { name: 'Start training' }));
    await waitFor(() => expect(s.starts).toHaveLength(1));
    expect(s.starts[0]!.body).toMatchObject({ modelId: 'timm-convnext-tiny', parameters: { imageSize: 224, batchSize: 64 } });
  });

  it('will not start with settings the server would refuse', async () => {
    const s = formServer();
    await renderApp('/tools/train?dataset=ds_1&version=dsv_1', s.mock);
    // The form arrives with the contract: wait for the field before touching it.
    await screen.findByRole('spinbutton', { name: 'Epochs' });
    await userEvent.clear(screen.getByRole('spinbutton', { name: 'Epochs' }));
    await userEvent.type(screen.getByRole('spinbutton', { name: 'Epochs' }), '0');
    expect(await screen.findByText('Enter a whole number from 1 to 1000.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start training' })).toBeDisabled();
    expect(s.starts).toHaveLength(0);
  });

  it('shows the refusal line under the picker, keeps Start enabled, and re-reads the targets', async () => {
    const s = formServer({ targets: twoGpusBusy, prefs: { computeTargets: { 'training.run': 'machine:AG01:GPU-0' } } });
    s.mock.on('POST', '/api/v1/datasets/:datasetId/versions/:versionId/training-runs', () => json({ code: 'compute.device_busy', detail: 'The GPU is busy.' }, 409));
    await renderApp('/tools/train?dataset=ds_1&version=dsv_1', s.mock);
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

  it('asks to confirm a long cloud run, and sends nothing on Cancel', async () => {
    const s = formServer();
    await renderApp('/tools/train?dataset=ds_1&version=dsv_1', s.mock);
    await userEvent.click(await screen.findByRole('radio', { name: /Best/ }));
    // The warning line above Start names the chosen preset and the default one.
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
    const s = formServer({ targets: oneMachine, prefs: { computeTargets: { 'training.run': 'machine:AG01' } } });
    await renderApp('/tools/train?dataset=ds_1&version=dsv_1', s.mock);
    await userEvent.click(await screen.findByRole('radio', { name: /Best/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Start training' }));
    await waitFor(() => expect(s.starts).toHaveLength(1));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(s.starts[0]!.body).toEqual(expect.objectContaining({ target: { type: 'machine', machineId: 'AG01' } }));
  });

  it('shows Run on your own GPU when no machine is linked', async () => {
    await renderApp('/tools/train?dataset=ds_1&version=dsv_1', formServer().mock);
    expect(await screen.findByRole('link', { name: 'Run on your own GPU' })).toHaveAttribute('href', '/settings/machines');
  });

  it('holds Start and says so when the places to run could not be checked', async () => {
    const s = formServer({ targets: json({ code: 'http.500', detail: 'boom' }, 500), prefs: json({ code: 'http.500', detail: 'boom' }, 500) });
    await renderApp('/tools/train?dataset=ds_1&version=dsv_1', s.mock);
    expect(await screen.findByText('Could not check where to run. Trying again.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start training' })).toBeDisabled();
    expect(s.starts).toHaveLength(0);
  });

  it('holds Start while the targets list loads', async () => {
    const s = formServer();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    s.mock.on('GET', '/api/v1/compute/targets', async () => {
      await gate;
      return { default: 'cloud', targets: [{ type: 'cloud', available: true }] };
    });
    await renderApp('/tools/train?dataset=ds_1&version=dsv_1', s.mock);
    expect(screen.getByRole('button', { name: 'Start training' })).toBeDisabled();
    release();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Start training' })).toBeEnabled());
  });

  it('choosing a preset fills the values, and a changed one shows "Custom, from …" with a Reset', async () => {
    const s = formServer();
    await renderApp('/tools/train?dataset=ds_1&version=dsv_1', s.mock);
    await userEvent.click(await screen.findByRole('radio', { name: /Fast/ }));
    // Fast fills epochs 20.
    expect(screen.getByRole('spinbutton', { name: 'Epochs' })).toHaveValue(20);
    // A changed value shows "Custom, from Fast" and a reset that puts it back.
    await userEvent.clear(screen.getByRole('spinbutton', { name: 'Epochs' }));
    await userEvent.type(screen.getByRole('spinbutton', { name: 'Epochs' }), '30');
    expect(screen.getByText(/Custom, from Fast/, { selector: '.train-tool-custom' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.getByRole('spinbutton', { name: 'Epochs' })).toHaveValue(20);
    expect(screen.queryByText(/Custom, from Fast/)).toBeNull();
  });

  it('remembers the chosen preset like the other defaults', async () => {
    const s = formServer();
    await renderApp('/tools/train?dataset=ds_1&version=dsv_1', s.mock);
    await userEvent.click(await screen.findByRole('radio', { name: /Fast/ }));
    await waitFor(() => expect(s.patches).toEqual([{ trainingDefaults: { preset: 'fast' } }]));
  });

  it('groups the base models by their family\'s task, in the contract\'s task order, and the search narrows them', async () => {
    await renderApp('/tools/train?dataset=ds_1&version=dsv_1', formServer().mock);
    await openModels();
    // The contract's tasks are the groups, each with its models under its label.
    const detection = screen.getByRole('group', { name: 'Object detection' });
    const segmentation = screen.getByRole('group', { name: 'Instance segmentation' });
    const oriented = screen.getByRole('group', { name: 'Oriented object detection' });
    expect(within(detection).getAllByRole('option')[0]).toHaveTextContent('yolo26n');
    expect(within(segmentation).getAllByRole('option')[0]).toHaveTextContent('yolo26n-seg');
    expect(within(oriented).getAllByRole('option')[0]).toHaveTextContent('yolo26n-obb');
    // The search narrows the list to the models whose name or hint matches.
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search base models' }), 'yolo26n-seg');
    expect(screen.getAllByRole('option')).toHaveLength(1);
    expect(screen.getAllByRole('option')[0]).toHaveTextContent('yolo26n-seg');
  });

  it('says "No models match" for a search that matches nothing', async () => {
    await renderApp('/tools/train?dataset=ds_1&version=dsv_1', formServer().mock);
    await openModels();
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search base models' }), 'zzz');
    expect(screen.getByText('No models match')).toBeInTheDocument();
    expect(screen.queryAllByRole('option')).toHaveLength(0);
  });

  it('works without the hint field: the rows carry the name and the licence only', async () => {
    const s = formServer({ models: modelsFixture.map(({ hint: _hint, ...model }) => model) });
    await renderApp('/tools/train?dataset=ds_1&version=dsv_1', s.mock);
    await openModels();
    expect(screen.getAllByRole('option')[0]).toHaveTextContent('yolo26nAGPL-3.0');
    expect(screen.getByRole('button', { name: 'Base model' })).toHaveTextContent('yolo26n');
  });

  it('Start opens the new run in the address, with the body and an idempotency key', async () => {
    const s = formServer();
    const { router } = await renderApp('/tools/train?dataset=ds_1&version=dsv_1', s.mock);
    await userEvent.click(await screen.findByRole('button', { name: 'Start training' }));
    await waitFor(() => expect(s.starts).toHaveLength(1));
    // No machines are paired, so the run goes to the cloud; the body carries the preset and every parameter.
    expect(s.starts[0]!.body).toEqual({
      modelId: 'yolo26n',
      preset: 'balanced',
      parameters: { epochs: 50, batchSize: 16, imageSize: 640, learningRate: 'auto', augmentation: 'standard', patience: 20 },
      target: { type: 'cloud' },
    });
    expect(s.starts[0]!.key).toMatch(/[0-9a-f-]{36}/);
    await waitFor(() => expect(router.state.location.pathname).toBe('/runs/run-2'));
    expect(await screen.findByText('Training started.')).toBeInTheDocument();
  });

  it('shows the family help, the recommended value and the licence line of the chosen model', async () => {
    await renderApp('/tools/train?dataset=ds_1&version=dsv_1', formServer().mock);
    // The detection family is the first task's: the plain hint; every field shows the preset's recommended value.
    expect(await screen.findByText('The weights to fine-tune')).toBeInTheDocument();
    expect(screen.getAllByText(/Recommended:/).length).toBeGreaterThan(0);
    expect(screen.getByText(/AGPL-3\.0/, { selector: '.licence-text' })).toBeInTheDocument();
    // A segmentation model's family help replaces the plain hint.
    await openModels();
    await userEvent.click(await screen.findByRole('option', { name: /yolo26n-seg/ }));
    expect(screen.getByText('Finds each object of the classes you labelled and outlines its exact shape, in every frame.')).toBeInTheDocument();
  });

  it('offers no model and blocks Start when the contract query failed', async () => {
    const s = formServer({ contract: json({ code: 'http.500', detail: 'boom' }, 500) });
    await renderApp('/tools/train?dataset=ds_1&version=dsv_1', s.mock);
    expect(await screen.findByText('The training contract could not be loaded.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start training' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Base model' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });
});
