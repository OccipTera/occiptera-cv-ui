import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { toEChartsOption, type ChartTheme } from '@/shared/charts/echartsOption.ts';
import contractFixture from '@/test/fixtures/training-contract.json';
import { json, mockApi } from '@/test/mockApi.ts';
import { renderApp } from '@/test/renderApp.tsx';
import { heatmapSpecFor } from '@/features/train/results/specs.ts';
import { evaluationPolling } from './queries.ts';

// The plot is a lazy chunk; load it once up front so a loaded machine does not time the first test out.
beforeAll(() => import('@/shared/charts/ChartImpl.tsx'));
beforeEach(() => {
  evaluationPolling.ms = 25;
});
afterEach(() => {
  evaluationPolling.ms = 2000;
});

const HOSTILE = '<img src=x onerror=alert(1)>';

const version = {
  versionId: 'dsv_3', jobId: '1001', datasetId: 'ds_1', number: 3, name: 'v3', notes: '', createdAt: '2026-11-18T10:00:00+00:00', source: 'draft',
  state: 'ready', error: null, frameCount: 3200, classCounts: { '0': 50 }, split: { train: 2560, val: 640 },
};

const SPLITS = [
  { id: 'val', label: 'Validation', help: '', frames: 640 },
  { id: 'train', label: 'Training', help: '', frames: 2560 },
  { id: 'all', label: 'All frames', help: '', frames: 3200 },
];

function candidate(runId: string, over: Record<string, unknown> = {}) {
  return {
    runId, baseModel: 'yolo26s', family: 'ultralytics.detect', task: 'detect', evaluable: true, disabledReason: null, disabledMessage: null, placement: 'machine',
    sameVersion: false, sameVideo: false, finishedAt: '2026-12-18T12:00:00+00:00', finalMetrics: { map5095: 0.61 },
    trainedOn: { datasetId: 'ds_1', datasetName: 'Parking lot cams', versionId: 'dsv_3', versionName: 'v3', versionNumber: 3 },
    classes: { model: 4, shared: 4, modelOnly: [], versionOnly: [] },
    ...over,
  };
}

const CANDIDATES = {
  models: [
    candidate('train-a'),
    candidate('train-b', { baseModel: 'yolo26n', finishedAt: '2026-12-09T12:00:00+00:00', finalMetrics: { map5095: 0.57 }, classes: { model: 4, shared: 2, modelOnly: ['bus'], versionOnly: ['truck', 'bike'] } }),
    candidate('train-c', { baseModel: 'yolo26m', placement: 'cloud', evaluable: false, disabledReason: 'not-yet', disabledMessage: 'This model was trained in the cloud and cannot be evaluated yet.' }),
    candidate('train-d', { baseModel: 'rfdetr-base', family: 'rfdetr.detect', evaluable: false, disabledReason: 'family', disabledMessage: 'This kind of model cannot be evaluated yet.' }),
  ],
  splits: SPLITS,
};

const NAMES = ['car', 'person', 'truck', 'bike'];

function box(classId: number, outcome: string, x = 0.1, confidence?: number) {
  return { classId, box: [x, 0.2, x + 0.2, 0.5], outcome, ...(confidence != null ? { confidence } : {}) };
}

/** The 24 worst frames: every one has a missed box and a false alarm, the first also a wrong class. */
function worstFrames(n = 24) {
  return Array.from({ length: n }, (_, i) => ({
    index: i + 1, frame: 1204 + i, width: 1920, height: 1080, misses: 2, falseAlarms: 1,
    truths: i === 0 ? [box(0, 'missed'), box(1, 'missed', 0.5), box(2, 'wrong-class', 0.7), box(3, 'found', 0.3)] : [box(0, 'missed'), box(1, 'found', 0.5)],
    predictions: i === 0 ? [box(1, 'false-alarm', 0.6, 0.43), box(3, 'wrong-class', 0.7, 0.51), box(3, 'found', 0.3, 0.9)] : [box(2, 'false-alarm', 0.6, 0.43), box(1, 'found', 0.5, 0.8)],
  }));
}

function document(over: Record<string, unknown> = {}, names: string[] = NAMES) {
  return {
    type: 'evaluation', version: 1, scorerVersion: 1, evaluationId: 'ev_0123456789abcdef', split: 'val',
    classes: names.map((name) => ({ name, inModel: true, inVersion: true })),
    frames: { evaluated: 640, inSplit: 640, sampled: false },
    settings: { confidence: 0.42, iou: 0.7, collectConfidence: 0.001, maxDetections: 100, imageSize: 640 },
    metrics: { precision: 0.86, recall: 0.79, map50: 0.83, map5095: 0.58 },
    perClass: names.map((_, classId) => ({ classId, objects: 4812 - classId * 1000, frames: 598 - classId * 100, precision: 0.93 - classId * 0.05, recall: 0.92 - classId * 0.08, map50: 0.96 - classId * 0.07, map5095: 0.72 - classId * 0.1 })),
    unmatched: { modelOnly: [], versionOnly: [] },
    confusion: { confidence: 0.42, iou: 0.5, classes: [...names, 'background'], matrix: [...names, 'background'].map((_, r, all) => all.map((__, c) => (r === c ? 40 : 3))) },
    worst: worstFrames(),
    errorFrames: Array.from({ length: 312 }, (_, i) => [i, 1, 0]),
    ...over,
  };
}

function evaluation(over: Record<string, unknown> = {}) {
  return {
    evaluationId: 'ev_0123456789abcdef', datasetId: 'ds_1', versionId: 'dsv_3', state: 'COMPLETED', stage: null, percent: 100, error: null, placement: 'machine', split: 'val',
    createdAt: '2026-12-22T12:08:00+00:00', finishedAt: '2026-12-22T12:12:00+00:00', classes: NAMES,
    model: { baseModel: 'yolo26s', deleted: false, family: 'ultralytics.detect', runId: 'train-a', task: 'detect', trainedOnDataset: 'Parking lot cams', trainedOnVersion: 'v3', weightsSha256: 'a'.repeat(64) },
    document: document(),
    ...over,
  };
}

type Opts = { candidates?: unknown | Promise<unknown>; evaluations?: Array<Record<string, unknown>>; get?: () => Record<string, unknown>; jobDeleted?: boolean; start?: (body: unknown) => Response | unknown; versions?: unknown | Promise<unknown>; failVersionsOnce?: boolean };

/** The dataset as the library list carries it, so the tool page's first step can name it. */
const datasetItem = {
  datasetId: 'ds_1', name: 'Parking lot cams', createdAt: '2026-11-18T10:00:00+00:00', updatedAt: '2026-11-18T10:00:00+00:00', sourceJobIds: ['1001'],
  sourceVideo: 'lot.mp4', jobDeleted: false, versionCount: 1, newestVersion: version, frameCount: 3200, classCounts: { '0': 50 }, outputsCount: 0, sizeBytes: 1572864,
};

function server(opts: Opts = {}) {
  const mock = mockApi();
  const started: Array<{ body: { modelRunId: string; split: string }; key: string | null }> = [];
  const posts = { cancel: 0, reviewOpened: 0 };
  const frameCalls = { n: 0 };
  mock.on('GET', '/api/v1/me/notifications', () => ({ items: [], unreadCount: 0, nextCursor: null }));
  // The Evaluate tool's dataset step and its recent-evaluations card.
  mock.on('GET', '/api/v1/datasets', () => ({ items: [datasetItem] }));
  let versionReads = 0;
  mock.on('GET', '/api/v1/datasets/:id/versions', () => {
    versionReads += 1;
    if (opts.failVersionsOnce && versionReads === 1) return json({ code: 'http.500', detail: 'boom' }, 500);
    return opts.versions ?? { items: [version] };
  });
  mock.on('GET', '/api/v1/runs', () => ({ items: [], nextCursor: null }));
  mock.on('GET', '/api/v1/catalog/training-contract', () => contractFixture);
  mock.on('GET', '/api/v1/datasets/:id', () => ({ datasetId: 'ds_1', name: 'Parking lot cams', sourceJobIds: ['1001'], jobDeleted: opts.jobDeleted ?? false }));
  mock.on('GET', '/api/v1/datasets/:id/versions/:vid', () => version);
  mock.on('GET', '/api/v1/datasets/:id/versions/:vid/outputs', () => ({ items: [] }));
  // Hovering a link to Review preloads the job; the tests do not follow it.
  mock.on('GET', '/api/v1/jobs/:id', () => json({ code: 'http.404', detail: 'Job not found.' }, 404));
  mock.on('GET', '/api/v1/datasets/:id/versions/:vid/evaluations', () => ({ items: opts.evaluations ?? [] }));
  mock.on('GET', '/api/v1/datasets/:id/versions/:vid/evaluations/:eid', () => (opts.get ? opts.get() : evaluation()));
  mock.on('GET', '/api/v1/datasets/:id/versions/:vid/evaluations/candidates', async () => opts.candidates ?? CANDIDATES);
  mock.on('GET', '/api/v1/datasets/:id/versions/:vid/evaluations/:eid/frames', () => {
    frameCalls.n += 1;
    return { frames: Array.from({ length: 24 }, (_, i) => ({ index: i + 1, frame: 1204 + i, url: `https://img.test/set-${frameCalls.n}/${i + 1}.jpg` })) };
  });
  mock.on('POST', '/api/v1/datasets/:id/versions/:vid/evaluations', async (request) => {
    const body = (await request.json()) as { modelRunId: string; split: string };
    started.push({ body, key: request.headers.get('Idempotency-Key') });
    if (opts.start) {
      const reply = opts.start(body);
      if (reply instanceof Response) return reply;
    }
    return json(evaluation({ state: 'QUEUED', percent: 0, document: null }), 202);
  });
  mock.on('POST', '/api/v1/datasets/:id/versions/:vid/evaluations/:eid/cancel', () => {
    posts.cancel += 1;
    return json(evaluation({ state: 'CANCELLED', document: null }), 202);
  });
  mock.on('POST', '/api/v1/datasets/:id/versions/:vid/evaluations/:eid/review-opened', () => {
    posts.reviewOpened += 1;
    return new Response(null, { status: 204 });
  });
  return { ...mock, started, posts, frameCalls };
}

const open = (id = 'ev_0123456789abcdef') => `/datasets/ds_1/dsv_3/evaluate-model?evaluation=${id}`;

describe('the Evaluate a model page: starting', () => {
  it('shows placeholders while the models load and keeps Start evaluation off', async () => {
    const never = new Promise(() => undefined);
    await renderApp('/datasets/ds_1/dsv_3/evaluate-model', server({ candidates: never }));
    expect(await screen.findByRole('status', { name: 'Loading your models' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start evaluation' })).toBeDisabled();
  });

  it('waits behind a skeleton while the versions load, and says so with Retry when they fail', async () => {
    const pending = await renderApp('/tools/evaluate?dataset=ds_1', server({ versions: new Promise(() => undefined) }));
    expect(await screen.findByRole('status', { name: 'Loading the versions' })).toBeInTheDocument();
    expect(screen.queryByText('No version is ready yet')).not.toBeInTheDocument();
    pending.unmount();
    const failing = server({ failVersionsOnce: true });
    await renderApp('/tools/evaluate?dataset=ds_1', failing);
    // The app-wide error toast is also a role="alert"; the step's own alert is the one holding the sentence.
    expect((await screen.findByText('The versions could not be loaded.')).closest('[role="alert"]')).not.toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('radiogroup', { name: 'Model to evaluate' })).toBeInTheDocument();
  });

  it('says there is no trained model yet and points to Train', async () => {
    await renderApp('/datasets/ds_1/dsv_3/evaluate-model', server({ candidates: { models: [], splits: SPLITS } }));
    expect(await screen.findByText('You have no trained model yet.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Train a model on this version' })).toHaveAttribute('href', '/datasets/ds_1/dsv_3/train');
  });

  it('lists the models with how their classes meet the version, disabled ones with the API reason, and the summary with where the pick runs', async () => {
    await renderApp('/datasets/ds_1/dsv_3/evaluate-model', server({ evaluations: [evaluation(), evaluation({ evaluationId: 'ev_aaaaaaaaaaaaaaaa', state: 'FAILED', model: { ...evaluation().model, baseModel: 'yolo26n' }, split: 'all' })] }));
    const group = await screen.findByRole('radiogroup', { name: 'Model to evaluate' });
    const rows = within(group).getAllByRole('radio');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toBeChecked();
    expect(rows[0]).toHaveTextContent('yolo26s');
    expect(rows[0]).toHaveTextContent(/4 of 4 classes match, trained .+/);
    expect(rows[1]).toHaveTextContent('2 of 4 classes match. Not in this version: bus. Only in this version: truck, bike.');
    // The models that cannot be evaluated sit behind one button, outside the radiogroup, with the API reason.
    await userEvent.click(screen.getByRole('button', { name: 'Show 2 models that cannot be evaluated' }));
    const blocked = within(screen.getByRole('list', { name: 'Models that cannot be evaluated' })).getAllByRole('listitem');
    expect(blocked).toHaveLength(2);
    expect(blocked[0]).toHaveAttribute('aria-disabled', 'true');
    expect(blocked[0]).toHaveTextContent('This model was trained in the cloud and cannot be evaluated yet.');
    expect(blocked[1]).toHaveTextContent('This kind of model cannot be evaluated yet.');
    // A disabled card cannot be picked.
    await userEvent.click(blocked[0]!);
    expect(rows[0]).toBeChecked();
    // The image-set cards carry the counts; Start evaluation is the one primary button.
    const split = screen.getByRole('radiogroup', { name: 'Images to score' });
    expect(within(split).getByRole('radio', { name: /Validation/ })).toHaveTextContent('640 images');
    expect(within(split).getByRole('radio', { name: /All/ })).toHaveTextContent('3,200 images');
    expect(screen.getByRole('button', { name: 'Start evaluation' })).toBeEnabled();
    // The summary names the dataset and its version, the model with its training score, the image set and where it runs.
    const summary = screen.getByRole('region', { name: 'Summary' });
    expect(summary).toHaveTextContent('Parking lot cams v3');
    expect(summary).toHaveTextContent('yolo26s, training mAP50-95 0.61');
    expect(summary).toHaveTextContent('Your machine');
    // The recent evaluations card offers the whole list.
    const recent = screen.getByRole('region', { name: 'Recent evaluations' });
    expect(within(recent).getByRole('link', { name: 'All runs' })).toHaveAttribute('href', '/runs?kind=evaluation');
  });

  it('moves the pick with the arrow keys over the models that can be evaluated', async () => {
    await renderApp('/datasets/ds_1/dsv_3/evaluate-model', server());
    const rows = within(await screen.findByRole('radiogroup', { name: 'Model to evaluate' })).getAllByRole('radio');
    rows[0]!.focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(rows[1]).toBeChecked();
    await userEvent.keyboard('{ArrowDown}');
    expect(rows[0]).toBeChecked();
    expect(rows).toHaveLength(2);
  });

  it('moves the image-set pick with the arrow keys over the splits that have frames', async () => {
    const zeroVal = [{ id: 'val', label: 'Validation', help: '', frames: 0 }, ...SPLITS.slice(1)];
    await renderApp('/tools/evaluate?dataset=ds_1&version=dsv_3', server({ candidates: { models: [candidate('train-a')], splits: zeroVal } }));
    const train = await screen.findByRole('radio', { name: /Training/ });
    expect(train).toBeChecked();
    train.focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('radio', { name: /All/ })).toBeChecked();
    await userEvent.keyboard('{ArrowLeft}');
    expect(screen.getByRole('radio', { name: /Training/ })).toBeChecked();
  });

  it('keeps the models that cannot be evaluated out of the radiogroup behind a counted disclosure', async () => {
    await renderApp('/datasets/ds_1/dsv_3/evaluate-model', server());
    const group = await screen.findByRole('radiogroup', { name: 'Model to evaluate' });
    expect(within(group).queryByText('rfdetr-base')).not.toBeInTheDocument();
    const toggle = screen.getByRole('button', { name: 'Show 2 models that cannot be evaluated' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('list', { name: 'Models that cannot be evaluated' })).not.toBeInTheDocument();
    await userEvent.click(toggle);
    const hide = screen.getByRole('button', { name: 'Hide the 2 models that cannot be evaluated' });
    expect(hide).toHaveAttribute('aria-expanded', 'true');
    expect(within(screen.getByRole('list', { name: 'Models that cannot be evaluated' })).getByText('rfdetr-base')).toBeInTheDocument();
    await userEvent.click(hide);
    expect(screen.queryByRole('list', { name: 'Models that cannot be evaluated' })).not.toBeInTheDocument();
  });

  it('says "1 model" for a single model that cannot be evaluated and shows no disclosure when there is none', async () => {
    const one = server({ candidates: { models: [candidate('train-a'), CANDIDATES.models[2]], splits: SPLITS } });
    await renderApp('/datasets/ds_1/dsv_3/evaluate-model', one);
    expect(await screen.findByRole('button', { name: 'Show 1 model that cannot be evaluated' })).toBeInTheDocument();
  });

  it('shows no disclosure when every model can be evaluated', async () => {
    await renderApp('/datasets/ds_1/dsv_3/evaluate-model', server({ candidates: { models: [candidate('train-a')], splits: SPLITS } }));
    await screen.findByRole('radiogroup', { name: 'Model to evaluate' });
    expect(screen.queryByRole('button', { name: /cannot be evaluated/ })).not.toBeInTheDocument();
  });

  it('starts the list of models that cannot be evaluated open when none can be evaluated', async () => {
    await renderApp('/datasets/ds_1/dsv_3/evaluate-model', server({ candidates: { models: [CANDIDATES.models[2], CANDIDATES.models[3]], splits: SPLITS } }));
    const hide = await screen.findByRole('button', { name: 'Hide the 2 models that cannot be evaluated' });
    expect(hide).toHaveAttribute('aria-expanded', 'true');
    expect(within(screen.getByRole('list', { name: 'Models that cannot be evaluated' })).getAllByRole('listitem')).toHaveLength(2);
  });

  it('shows one card per evaluable model and picks the one that is clicked', async () => {
    const twins = server({ candidates: { models: [candidate('run_20261224_1e6a9c2f'), candidate('run_20261224_77b0d4e1')], splits: SPLITS } });
    await renderApp('/datasets/ds_1/dsv_3/evaluate-model', twins);
    const rows = within(await screen.findByRole('radiogroup', { name: 'Model to evaluate' })).getAllByRole('radio');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toBeChecked();
    await userEvent.click(rows[1]!);
    expect(rows[1]).toBeChecked();
    expect(rows[0]).not.toBeChecked();
  });

  it('says models with no class in common with this dataset are listed as unavailable', async () => {
    await renderApp('/tools/evaluate?dataset=ds_1&version=dsv_3', server());
    expect(await screen.findByText('Models with no class in common with this dataset are listed as unavailable.')).toBeInTheDocument();
  });

  it('tells two otherwise identical models apart by the end of their run id', async () => {
    const twins = server({ candidates: { models: [candidate('run_20261224_1e6a9c2f'), candidate('run_20261224_77b0d4e1')], splits: SPLITS } });
    await renderApp('/tools/evaluate?dataset=ds_1&version=dsv_3', twins);
    const rows = within(await screen.findByRole('radiogroup', { name: 'Model to evaluate' })).getAllByRole('radio');
    expect(rows[0]).toHaveTextContent('run 1e6a9c2f');
    expect(rows[1]).toHaveTextContent('run 77b0d4e1');
    expect(rows[0]).not.toHaveTextContent('run_20261224');
  });

  it('names where a model trained and its training score on the card', async () => {
    await renderApp('/tools/evaluate?dataset=ds_1&version=dsv_3', server());
    const rows = within(await screen.findByRole('radiogroup', { name: 'Model to evaluate' })).getAllByRole('radio');
    expect(rows[0]).toHaveTextContent('trained on Parking lot cams v3');
    expect(rows[0]).toHaveTextContent('training mAP50-95 0.61');
  });

  it('warns when the model trained on the frames being scored, and when the version shares the video', async () => {
    const own = server({ candidates: { models: [candidate('train-a', { sameVersion: true })], splits: SPLITS } });
    await renderApp('/datasets/ds_1/dsv_3/evaluate-model', own);
    await screen.findByRole('radiogroup', { name: 'Model to evaluate' });
    expect(screen.queryByText(/so the scores will look better than they are/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: /Training/ }));
    const notes = await screen.findAllByRole('status');
    expect(notes.some((note) => note.textContent === 'The model trained on these frames, so the scores will look better than they are.')).toBe(true);
  });

  it('shows the same-video note for another version of the video the model trained on', async () => {
    await renderApp('/datasets/ds_1/dsv_3/evaluate-model', server({ candidates: { models: [candidate('train-a', { sameVideo: true })], splits: SPLITS } }));
    await waitFor(() => expect(screen.getAllByRole('status').some((note) => note.textContent?.includes('This version comes from the same video the model trained on'))).toBe(true));
  });

  it('starts the evaluation with the pick, the split and one Idempotency-Key, and goes to Runs', async () => {
    const mock = server({ get: () => evaluation({ state: 'QUEUED', percent: 0, placement: 'cloud', document: null }) });
    const { router } = await renderApp('/datasets/ds_1/dsv_3/evaluate-model', mock);
    await screen.findByRole('radiogroup', { name: 'Model to evaluate' });
    await userEvent.click(screen.getAllByRole('radio', { name: /yolo26n/ })[0]!);
    await userEvent.click(screen.getByRole('radio', { name: /Training/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Start evaluation' }));
    await waitFor(() => expect(mock.started).toHaveLength(1));
    expect(mock.started[0]!.body).toEqual({ modelRunId: 'train-b', split: 'train' });
    expect(mock.started[0]!.key).toBeTruthy();
    await waitFor(() => expect(router.state.location.pathname).toBe('/runs'));
    expect(router.state.location.search).toMatchObject({ kind: 'evaluation', dataset: 'ds_1' });
  });

  it('shows the API message under the button when a start is refused (an evaluation is already running)', async () => {
    const mock = server({ start: () => json({ code: 'http.409', detail: 'An evaluation is already running.' }, 409) });
    await renderApp('/datasets/ds_1/dsv_3/evaluate-model', mock);
    await screen.findByRole('radiogroup', { name: 'Model to evaluate' });
    await userEvent.click(screen.getByRole('button', { name: 'Start evaluation' }));
    expect((await screen.findByText('An evaluation is already running.')).closest('[role="alert"]')).not.toBeNull();
    // Still on the start part, and the button is usable again for a new attempt.
    expect(screen.getByRole('button', { name: 'Start evaluation' })).toBeEnabled();
  });

  it('shows a rate-limit refusal as the API words it', async () => {
    const mock = server({ start: () => json({ code: 'http.429', detail: 'Too many evaluations started in a minute.' }, 429) });
    await renderApp('/datasets/ds_1/dsv_3/evaluate-model', mock);
    await screen.findByRole('radiogroup', { name: 'Model to evaluate' });
    await userEvent.click(screen.getByRole('button', { name: 'Start evaluation' }));
    expect((await screen.findByText('Too many evaluations started in a minute.')).closest('[role="alert"]')).not.toBeNull();
  });

  it('renders a model name and class names as text, never as markup', async () => {
    const hostile = { models: [candidate('train-a', { baseModel: HOSTILE, classes: { model: 2, shared: 1, modelOnly: [HOSTILE], versionOnly: [] } })], splits: SPLITS };
    const { container } = await renderApp('/datasets/ds_1/dsv_3/evaluate-model', server({ candidates: hostile }));
    const row = within(await screen.findByRole('radiogroup', { name: 'Model to evaluate' })).getByRole('radio');
    expect(row).toHaveTextContent(HOSTILE);
    expect(container.querySelector('img[onerror]')).toBeNull();
  });
});

describe('the Evaluate a model page: one evaluation', () => {
  it('waits for a GPU worker while queued, and polls', async () => {
    const mock = server({ get: () => evaluation({ state: 'QUEUED', stage: null, percent: 0, placement: 'cloud', document: null }) });
    await renderApp(open(), mock);
    expect(await screen.findByRole('progressbar', { name: 'Evaluation: Waiting for a GPU worker' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Evaluate again' })).not.toBeInTheDocument();
    await waitFor(() => expect(mock.calls.filter((c) => c.method === 'GET' && /evaluations\/ev_/.test(c.url.pathname)).length).toBeGreaterThan(2));
  });

  it('says it waits for your machine when a machine run is queued', async () => {
    await renderApp(open(), server({ get: () => evaluation({ state: 'QUEUED', percent: 0, document: null }) }));
    expect(await screen.findByRole('progressbar', { name: 'Evaluation: Waiting for your machine' })).toBeInTheDocument();
  });

  it('shows the stage and percent while running, with the steps', async () => {
    await renderApp(open(), server({ get: () => evaluation({ state: 'RUNNING', stage: 'predicting', percent: 46, document: null }) }));
    expect(await screen.findByRole('progressbar', { name: 'Evaluation: Predicting · 46%' })).toHaveAttribute('aria-valuenow', '46');
    const steps = screen.getByRole('list', { name: 'Steps' });
    expect(within(steps).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Preparing frames', 'Predicting', 'Scoring', 'Saving']);
    expect(within(steps).getByText('Predicting').closest('li')).toHaveAttribute('aria-current', 'step');
  });

  it('cancels a running evaluation and then shows it as cancelled', async () => {
    let cancelled = false;
    const mock = server({ get: () => (cancelled ? evaluation({ state: 'CANCELLED', document: null }) : evaluation({ state: 'RUNNING', stage: 'scoring', percent: 80, document: null })) });
    mock.on('POST', '/api/v1/datasets/:id/versions/:vid/evaluations/:eid/cancel', () => {
      cancelled = true;
      mock.posts.cancel += 1;
      return json(evaluation({ state: 'CANCELLED', document: null }), 202);
    });
    await renderApp(open(), mock);
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(mock.posts.cancel).toBe(1));
    expect(await screen.findByText('This evaluation was cancelled.')).toBeInTheDocument();
  });

  it('says why it failed, in the API words, and offers Evaluate again with the same model and split', async () => {
    const mock = server({ get: () => evaluation({ state: 'FAILED', error: 'The model could not be evaluated.', document: null, split: 'all' }) });
    await renderApp(open(), mock);
    expect((await screen.findByText('The model could not be evaluated.')).closest('[role="alert"]')).not.toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Evaluate again' }));
    await waitFor(() => expect(mock.started).toHaveLength(1));
    expect(mock.started[0]!.body).toEqual({ modelRunId: 'train-a', split: 'all' });
  });

  it('shows a cancelled evaluation with Evaluate again as the one primary button', async () => {
    await renderApp(open(), server({ get: () => evaluation({ state: 'CANCELLED', document: null }) }));
    expect(await screen.findByText('This evaluation was cancelled.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Evaluate again' })).toHaveClass('btn-primary');
  });

  it('does not poll once it is over', async () => {
    const mock = server();
    await renderApp(open(), mock);
    await screen.findByRole('list', { name: 'Scores' });
    const reads = () => mock.calls.filter((c) => c.method === 'GET' && /evaluations\/ev_/.test(c.url.pathname) && !c.url.pathname.endsWith('/frames')).length;
    const before = reads();
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(reads()).toBe(before);
  });

  it('shows four tiles with the contract words, the confidence line, the class table weakest first and the matrix', async () => {
    await renderApp(open(), server());
    const tiles = await screen.findByRole('list', { name: 'Scores' });
    expect(within(tiles).getAllByRole('listitem').map((tile) => tile.querySelector('.res-tile-label')?.textContent)).toEqual(['Precision', 'Recall', 'mAP50', 'mAP50-95']);
    expect(within(tiles).getAllByRole('listitem')[0]).toHaveTextContent('0.86');
    expect(within(tiles).getAllByRole('listitem')[0]).toHaveTextContent('Good');
    expect(within(tiles).getAllByRole('listitem')[3]).toHaveTextContent('Fair');
    expect(screen.getByText('Precision and recall are measured at 42% confidence, where this model scores best.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'yolo26s on Parking lot cams v3 · Validation · 640 frames' })).toBeInTheDocument();
    expect(screen.getByText(/^Started 22 Dec, \d\d:08 · Evaluated on your machine$/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Evaluate another model' })).toHaveAttribute('href', '/tools/evaluate?dataset=ds_1&version=dsv_3');
    // Weakest class first: bike has the lowest mAP50-95.
    const table = within(screen.getByRole('region', { name: 'Scores by class' })).getByRole('table');
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.map((row) => within(row).getAllByRole('cell')[0]!.textContent)).toEqual(['bike', 'truck', 'person', 'car']);
    expect(within(rows[0]!).getAllByRole('cell')[1]).toHaveTextContent('1,812');
    // The matrix carries the contract's sentence with the confidence.
    expect(await screen.findByText(/^Counted at 42% confidence; a box counts as found when it overlaps a labelled box by at least 50%\. "Background" means no box: its row counts boxes the model drew where nothing was labelled \(false alarms\), its column counts labelled boxes the model did not find \(misses\)\.$/)).toBeInTheDocument();
    expect(screen.getAllByText('What the model got right and wrong').length).toBeGreaterThan(0);
  });

  it('shows a class notice when the class sets differ', async () => {
    const names = ['car', 'person', 'bus', 'truck'];
    const doc = document(
      {
        classes: [
          { name: 'car', inModel: true, inVersion: true }, { name: 'person', inModel: true, inVersion: true },
          { name: 'bus', inModel: true, inVersion: false }, { name: 'truck', inModel: false, inVersion: true },
        ],
        perClass: [0, 1].map((classId) => ({ classId, objects: 100, frames: 50, precision: 0.8, recall: 0.7, map50: 0.76, map5095: 0.5 })),
        unmatched: { modelOnly: [{ classId: 2, predicted: 37 }], versionOnly: [{ classId: 3, objects: 120 }] },
        confusion: { confidence: 0.38, iou: 0.5, classes: ['car', 'person', 'background'], matrix: [[5, 1, 2], [1, 6, 3], [2, 1, 0]] },
      },
      names,
    );
    await renderApp(open(), server({ get: () => evaluation({ classes: names, model: { ...evaluation().model, baseModel: 'yolo26n' }, document: doc }) }));
    const notice = await screen.findByText(/Scored on 2 shared classes \(car, person\)\./);
    expect(notice).toHaveTextContent('Not scored: bus (the model knows it; this version has no bus labels; it predicted 37 boxes), truck (120 objects in this version; the model was not trained on it).');
    expect(screen.getByText('Precision and recall are measured at 38% confidence, where this model scores best.')).toBeInTheDocument();
  });

  it('lists the most-confused pairs instead of a grid above 20 classes', async () => {
    const names = Array.from({ length: 22 }, (_, i) => `c${i}`);
    const classes = [...names, 'background'];
    const matrix = classes.map((_, r) => classes.map((__, c) => (r === c ? 9 : r === 0 && c === 1 ? 7 : 0)));
    const doc = document({ confusion: { confidence: 0.4, iou: 0.5, classes, matrix }, perClass: names.map((_, classId) => ({ classId, objects: 5, frames: 5, precision: 0.5, recall: 0.5, map50: 0.5, map5095: 0.4 })) }, names);
    await renderApp(open(), server({ get: () => evaluation({ classes: names, document: doc }) }));
    const pairs = await screen.findByText('c0 → c1');
    expect(pairs.closest('li')).toHaveTextContent('7');
  });

  it('shows the worst frames twelve to a page with the outcome, a pager and Open in Review', async () => {
    const mock = server();
    await renderApp(open(), mock);
    const card = await screen.findByRole('region', { name: 'Frames with the most errors' });
    expect(within(card).getByText('312 of 640 frames have at least one error. The worst 24 are listed.')).toBeInTheDocument();
    const frames = within(card).getAllByRole('listitem').filter((li) => li.classList.contains('ev-frame'));
    expect(frames).toHaveLength(12);
    expect(frames[0]).toHaveTextContent('Frame 1,204 · 2 missed, 1 false alarm, 1 wrong class');
    expect(frames[1]).toHaveTextContent('Frame 1,205 · 1 missed, 1 false alarm');
    const review = within(frames[0]!).getByRole('link', { name: 'Open in Review' });
    expect(review).toHaveAttribute('href', '/jobs/1001/review?filter=all&frame=1204');
    expect(within(card).getByText('1–12 of 24')).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Previous' })).toBeDisabled();
    await userEvent.click(within(card).getByRole('button', { name: 'Next' }));
    expect(within(card).getByText('13–24 of 24')).toBeInTheDocument();
    expect(within(card).getAllByText(/^Frame 1,2\d\d$/)).toHaveLength(12);
    expect(within(card).getByRole('button', { name: 'Next' })).toBeDisabled();
    // The pictures come from the short-lived links.
    await waitFor(() => expect(card.querySelectorAll('.ev-picture img').length).toBe(12));
    expect(card.querySelector('.ev-picture img')).toHaveAttribute('src', 'https://img.test/set-1/13.jpg');
  });

  it('tells the API when Review is opened from a frame', async () => {
    const mock = server();
    await renderApp(open(), mock);
    const card = await screen.findByRole('region', { name: 'Frames with the most errors' });
    const link = within(card).getAllByRole('link', { name: 'Open in Review' })[0]!;
    await userEvent.click(link);
    await waitFor(() => expect(mock.posts.reviewOpened).toBe(1));
  });

  it('does not link to Review once the job is deleted, and says why', async () => {
    await renderApp(open(), server({ jobDeleted: true }));
    const card = await screen.findByRole('region', { name: 'Frames with the most errors' });
    await waitFor(() => expect(card.querySelectorAll('.ev-nolink').length).toBe(12));
    expect(within(card).queryByRole('link', { name: 'Open in Review' })).not.toBeInTheDocument();
    expect(card.querySelector('.ev-nolink')).toHaveAttribute('title', expect.stringContaining('deleted'));
  });

  it('hides labels, predictions and names with the switches', async () => {
    await renderApp(open(), server());
    const card = await screen.findByRole('region', { name: 'Frames with the most errors' });
    const list = card.querySelector('.ev-scope')!;
    const switches = within(card).getByRole('group', { name: 'Show on the frames' });
    expect(list).toHaveAttribute('data-truths', 'on');
    await userEvent.click(within(switches).getByRole('button', { name: 'Labels' }));
    expect(list).toHaveAttribute('data-truths', 'off');
    expect(within(switches).getByRole('button', { name: 'Labels' })).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(within(switches).getByRole('button', { name: 'Predictions' }));
    expect(list).toHaveAttribute('data-predictions', 'off');
    expect(card.querySelectorAll('.res-label').length).toBeGreaterThan(0);
    await userEvent.click(within(switches).getByRole('button', { name: 'Names' }));
    expect(card.querySelectorAll('.res-label').length).toBe(0);
  });

  it('draws the labelled boxes dashed and the model boxes solid, in the outcome colours, with the names as text', async () => {
    await renderApp(open(), server());
    const card = await screen.findByRole('region', { name: 'Frames with the most errors' });
    const first = card.querySelector('.ev-frame')!;
    const rects = [...first.querySelectorAll('rect.res-box')];
    expect(rects.filter((r) => r.classList.contains('res-box-truth'))).toHaveLength(4);
    expect(rects.filter((r) => r.classList.contains('res-box-prediction'))).toHaveLength(3);
    expect(new Set(rects.map((r) => r.getAttribute('data-outcome')))).toEqual(new Set(['missed', 'wrong-class', 'found', 'false-alarm']));
    const labels = [...first.querySelectorAll('.res-label')].map((l) => l.textContent);
    expect(labels).toContain('car');
    expect(labels).toContain('person 0.43');
    expect(labels).toContain('bike (is truck)');
  });

  it('opens a larger view of a frame', async () => {
    await renderApp(open(), server());
    await userEvent.click(await screen.findByRole('button', { name: /Frame 1,204: .*Open a larger view/ }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Frame 1,204/)).toBeInTheDocument();
    expect(dialog.querySelectorAll('rect.res-box').length).toBeGreaterThan(0);
  });

  it('asks for new picture links when a picture fails, at most twice', async () => {
    const mock = server();
    await renderApp(open(), mock);
    const card = await screen.findByRole('region', { name: 'Frames with the most errors' });
    await waitFor(() => expect(card.querySelectorAll('.ev-picture img').length).toBe(12));
    for (let burst = 0; burst < 4; burst += 1) {
      const images = [...card.querySelectorAll('.ev-picture img')];
      for (const image of images.slice(0, 3)) fireEvent.error(image);
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    expect(mock.frameCalls.n).toBe(3);
  });

  it('renders a class name that holds markup as text in the table, the matrix and the frames', async () => {
    const names = [HOSTILE, 'person'];
    const doc = document({}, names);
    doc.confusion = { confidence: 0.42, iou: 0.5, classes: [...names, 'background'], matrix: [[5, 1, 2], [1, 6, 3], [2, 1, 0]] } as typeof doc.confusion;
    doc.worst = worstFrames(2).map((frame) => ({ ...frame, truths: [box(0, 'missed')], predictions: [box(1, 'false-alarm', 0.6, 0.4)] }));
    const { container } = await renderApp(open(), server({ get: () => evaluation({ classes: names, document: doc }) }));
    const table = (await screen.findAllByRole('table'))[0]!;
    expect(within(table).getByText(HOSTILE)).toBeInTheDocument();
    await screen.findAllByText('What the model got right and wrong');
    expect(container.querySelector('img[onerror]')).toBeNull();
    expect(container.querySelector('img[src="x"]')).toBeNull();
    // The labels on the frames are text.
    expect([...container.querySelectorAll('.res-label')].map((l) => l.textContent)).toContain(HOSTILE);
    // The heatmap's tooltip escapes it.
    const spec = heatmapSpecFor({ type: 'confusion-matrix', classes: names, matrix: [[5, 1], [1, 6]] }, 't', 'h', { row: 'Labelled', column: 'Predicted' })!;
    const theme: ChartTheme = { font: 'Inter', tokens: { '--accent': '#4f5df0', '--text': '#111', '--on-accent': '#fff', '--accent-soft': '#eef', '--surface': '#fff', '--border': '#ddd', '--border-strong': '#ccc', '--muted': '#666' } };
    const tip = ((toEChartsOption(spec, theme) as unknown as { tooltip: { formatter: (p: unknown) => string } }).tooltip.formatter)({ dataIndex: 0 });
    expect(tip).not.toContain('<img');
    expect(tip).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });

  it('says a model of another task cannot be shown yet', async () => {
    await renderApp(open(), server({ get: () => evaluation({ model: { ...evaluation().model, task: 'segment' } }) }));
    expect(await screen.findByText('This kind of model cannot be shown yet.')).toBeInTheDocument();
  });

  it('says so when a completed evaluation has no readable result', async () => {
    await renderApp(open(), server({ get: () => evaluation({ document: null, error: 'The evaluation result could not be read.' }) }));
    expect(await screen.findByText('The evaluation result could not be read.')).toBeInTheDocument();
  });

  it('says an evaluation that does not exist was not found', async () => {
    const mock = server();
    mock.on('GET', '/api/v1/datasets/:id/versions/:vid/evaluations/:eid', () => json({ code: 'http.404', detail: 'Evaluation not found.' }, 404));
    await renderApp(open('ev_ffffffffffffffff'), mock);
    expect(await screen.findByText(/This evaluation was not found/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'All evaluations' })).toHaveAttribute('href', '/runs?kind=evaluation&dataset=ds_1');
  });
});

describe('the Evaluate a model page: the rest of the app', () => {
  it('lists an evaluation in Made from and opens it', async () => {
    const mock = server();
    mock.on('GET', '/api/v1/datasets', () => ({ items: [] }));
    mock.on('GET', '/api/v1/datasets/:id/versions', () => ({ items: [{ ...version, datasetName: 'Parking lot cams' }] }));
    mock.on('GET', '/api/v1/datasets/:id/versions/:vid/outputs', () => ({
      items: [
        { outputId: 'ev_0123456789abcdef', tool: 'evaluate', kind: 'evaluation', jobId: '1001', versionId: 'dsv_3', settings: { modelRunId: 'train-a', split: 'val', baseModel: 'yolo26s' }, state: 'COMPLETED', percent: 100, createdAt: '2026-12-22T14:08:00+00:00', endedAt: '2026-12-22T14:12:00+00:00', error: null, result: { evaluationId: 'ev_0123456789abcdef' } },
      ],
    }));
    await renderApp('/datasets/ds_1', mock);
    const made = await screen.findByRole('region', { name: /Made from/ });
    expect(await within(made).findByText('Evaluate a model')).toBeInTheDocument();
    expect(within(made).getByText('yolo26s, Validation')).toBeInTheDocument();
    expect(within(made).getByRole('link', { name: 'Open the evaluation' })).toHaveAttribute('href', expect.stringContaining('/evaluate-model?evaluation=ev_0123456789abcdef'));
  });
});
