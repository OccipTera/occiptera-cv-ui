import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { json, mockApi } from '@/test/mockApi.ts';
import { renderApp } from '@/test/renderApp.tsx';
import contractFixture from '@/test/fixtures/training-contract.json';
import modelsFixture from '@/test/fixtures/training-models.json';
import runsFixture from '@/test/fixtures/runs-list.json';

type RunRow = Record<string, unknown>;
const fixture = (runsFixture.items as RunRow[]).map((run) => ({ ...run }));

/** The runs list the fixture holds, filtered the way the API filters it: kind repeats, status and datasetId are single. */
function filterRuns(request: Request): RunRow[] {
  const url = new URL(request.url);
  const kinds = url.searchParams.getAll('kind');
  const status = url.searchParams.get('status');
  const datasetId = url.searchParams.get('datasetId');
  return fixture.filter((run) => {
    if (kinds.length > 0 && !kinds.includes(String(run.kind))) return false;
    if (status && String(run.state).toLowerCase() !== status) return false;
    if (datasetId && run.datasetId !== datasetId) return false;
    return true;
  });
}

function server(over: { runs?: RunRow[]; activity?: RunRow[]; datasets?: RunRow[]; models?: RunRow[]; outputs?: RunRow[] } = {}) {
  const mock = mockApi();
  mock.on('GET', '/api/v1/me/notifications', () => ({ items: [], unreadCount: 0, nextCursor: null }));
  mock.on('GET', '/api/v1/runs', (request) => ({ items: over.runs ?? filterRuns(request), nextCursor: null }));
  mock.on('POST', '/api/v1/training-runs/:runId/cancel', () => ({ state: 'CANCELLING' }));
  mock.on('GET', '/api/v1/me/activity', () => ({ items: over.activity ?? [] }));
  mock.on('GET', '/api/v1/datasets', () => ({ items: over.datasets ?? [{ datasetId: 'ds_1', name: 'segment_sample_DATA', newestVersion: { name: 'v1' } }] }));
  // The tick boxes read the tier rule: the contract and the catalogue, and the version's outputs.
  mock.on('GET', '/api/v1/catalog/training-contract', () => contractFixture);
  mock.on('GET', '/api/v1/catalog/training-models', () => over.models ?? modelsFixture);
  mock.on('GET', '/api/v1/datasets/:datasetId/versions/:versionId/outputs', () => ({ items: over.outputs ?? [] }));
  return mock;
}

const main = () => screen.getByRole('main');
const runsRequests = (mock: ReturnType<typeof mockApi>) => mock.callsTo('/api/v1/runs').map((call) => call.url);
const lastRunsQuery = (mock: ReturnType<typeof mockApi>) => new URL(runsRequests(mock).at(-1) ?? 'http://x/runs').searchParams;
/** The table's rows, once the list has landed. */
const openLinks = () => within(main()).getAllByRole('link', { name: /^Open / });

beforeEach(() => window.localStorage.clear());

describe('the runs table', () => {
  it('lists every kind the API sent, each row opening its run', async () => {
    const mock = server();
    await renderApp('/runs', mock);
    await waitFor(() => expect(openLinks()).toHaveLength(11));
    const opens = openLinks().map((link) => link.getAttribute('aria-label'));
    for (const label of ['Open Tracking', 'Open Training', 'Open Quality check', 'Open Re-annotating', 'Open Export', 'Open Model-export', 'Open Evaluation', 'Open Trying a model']) {
      expect(opens).toContain(label);
    }
  });

  it('opens a training row on the run page', async () => {
    await renderApp('/runs', server());
    await waitFor(() => expect(openLinks()).toHaveLength(11));
    const hrefs = within(main()).getAllByRole('link', { name: 'Open Training' }).map((link) => link.getAttribute('href'));
    // The running one has no training run id yet, so its own run id stands in; the finished one carries its training run id.
    expect(hrefs).toEqual(['/runs/run-train-1', '/runs/tr-1']);
  });

  it('puts the kind filter in the address and the request', async () => {
    const mock = server();
    const view = await renderApp('/runs', mock);
    await userEvent.click(within(within(main()).getByRole('group', { name: 'Kind' })).getByRole('button', { name: 'Training' }));
    await waitFor(() => expect(view.router.state.location.searchStr).toContain('kind=training'));
    await waitFor(() => expect(lastRunsQuery(mock).getAll('kind')).toEqual(['training']));
    // The table then holds only the training runs, not the other nine.
    await waitFor(() => expect(openLinks()).toHaveLength(2));
  });

  it('maps the status filter to the API word', async () => {
    const mock = server();
    await renderApp('/runs', mock);
    await userEvent.click(screen.getByRole('combobox', { name: 'Status' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Failed' }));
    await waitFor(() => expect(lastRunsQuery(mock).get('status')).toBe('failed'));
  });

  it('sends the dataset id the dataset filter names', async () => {
    const mock = server();
    await renderApp('/runs', mock);
    await userEvent.click(screen.getByRole('combobox', { name: 'Dataset' }));
    await userEvent.click(await screen.findByRole('option', { name: 'segment_sample_DATA' }));
    await waitFor(() => expect(lastRunsQuery(mock).get('datasetId')).toBe('ds_1'));
  });

  it('shows Stop only on the cancellable training run and posts its cancel', async () => {
    const mock = server();
    await renderApp('/runs', mock);
    await waitFor(() => expect(openLinks()).toHaveLength(11));
    const stops = within(main()).getAllByRole('button', { name: /^Stop / });
    expect(stops.map((stop) => stop.getAttribute('aria-label'))).toEqual(['Stop Training']);
    await userEvent.click(stops[0]!);
    await waitFor(() => expect(mock.calls.some((call) => call.url.pathname === '/api/v1/training-runs/run-train-1/cancel')).toBe(true));
  });

  it('downloads a finished export through the API', async () => {
    const mock = server();
    mock.on('GET', '/api/v1/datasets/:datasetId/exports/:exportId/download', () => ({ url: 'http://api.test/files/export.zip' }));
    await renderApp('/runs', mock);
    await waitFor(() => expect(openLinks()).toHaveLength(11));
    const download = within(main()).getByRole('button', { name: 'Download export' });
    await userEvent.click(download);
    await waitFor(() => expect(mock.calls.some((call) => call.url.pathname === '/api/v1/datasets/ds_1/exports/exp_1/download')).toBe(true));
  });

  it('points Run again at the tool that starts the work', async () => {
    await renderApp('/runs', server());
    await waitFor(() => expect(openLinks()).toHaveLength(11));
    const hrefs = (name: string) => within(main()).getAllByRole('link', { name }).map((link) => link.getAttribute('href'));
    // Training names the session with ?from=: the running one has no training run id yet, the finished one does.
    expect(hrefs('Run Training again')).toEqual(['/tools/train?dataset=ds_1&version=dsv_1&from=run-train-1', '/tools/train?dataset=ds_1&version=dsv_1&from=tr-1']);
    expect(hrefs('Run Tracking again')).toEqual(['/jobs/1002/track', '/jobs/1002/track']);
    expect(hrefs('Run Trying a model again')).toEqual(['/models']);
    // Both exports carry their version, so both offer Run again, each at its own version on the Export tool.
    expect(hrefs('Run Export again')).toEqual(['/tools/export?dataset=ds_2&version=dsv_2', '/tools/export?dataset=ds_1&version=dsv_1']);
  });

  it('shows the filtered empty state and clears the filters', async () => {
    const mock = server();
    const view = await renderApp('/runs?kind=quality&status=failed', mock);
    await waitFor(() => expect(within(main()).getByText('No runs match these filters')).toBeInTheDocument());
    await userEvent.click(within(main()).getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(view.router.state.location.search).toEqual({ kind: '', dataset: '', status: '' }));
    await waitFor(() => expect(openLinks()).toHaveLength(11));
  });

  it('offers the two starts when there are no runs at all', async () => {
    await renderApp('/runs', server({ runs: [] }));
    await waitFor(() => expect(within(main()).getByText(/No runs yet\./)).toBeInTheDocument());
    expect(within(main()).getByRole('link', { name: 'tracking from a job' })).toHaveAttribute('href', '/jobs');
    expect(within(main()).getByRole('link', { name: 'train a model from a dataset' })).toHaveAttribute('href', '/datasets');
  });

  it('says a failed list failed and offers Retry', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/me/notifications', () => ({ items: [], unreadCount: 0, nextCursor: null }));
    mock.on('GET', '/api/v1/runs', () => json({ code: 'http.500', detail: 'boom' }, 500));
    await renderApp('/runs', mock);
    expect(await within(main()).findByRole('alert')).toHaveTextContent('The runs could not be loaded.');
    expect(within(main()).getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('pages with the cursor the API sends', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/me/notifications', () => ({ items: [], unreadCount: 0, nextCursor: null }));
    let pages = 0;
    mock.on('GET', '/api/v1/runs', (request) => {
      pages += 1;
      const cursor = new URL(request.url).searchParams.get('cursor');
      if (cursor) return { items: fixture.slice(5), nextCursor: null };
      return { items: fixture.slice(0, 5), nextCursor: 'c2' };
    });
    await renderApp('/runs', mock);
    await waitFor(() => expect(openLinks()).toHaveLength(5));
    await userEvent.click(within(main()).getByRole('button', { name: 'Show more' }));
    await waitFor(() => expect(within(main()).getAllByRole('link', { name: /^Open / })).toHaveLength(11));
    expect(pages).toBeGreaterThanOrEqual(2);
  });
});

describe('the tick boxes and the compare bar', () => {
  /** A finished training run row, as the runs list carries it. */
  const trainRun = (trainingRunId: string, over: RunRow = {}): RunRow => ({
    runId: trainingRunId, jobId: '1001', jobName: 'yolo26n', kind: 'training', state: 'COMPLETED', percent: 100, stage: null, error: null, ended: true, cancellable: false, title: '',
    datasetId: 'ds_1', datasetName: 'segment_sample_DATA', versionId: 'dsv_1', versionName: 'v1', task: 'detect', score: null, scoreName: null,
    placement: null, trainingRunId, evaluationId: null, exportId: null, predictionId: null, startedAt: '2026-12-27T08:00:00Z', finishedAt: '2026-12-27T12:00:00Z', queuedAt: null, currentFrame: null, totalFrames: null, queuePosition: null,
    ...over,
  });
  const boxes = () => within(main()).getAllByRole('checkbox');
  const bar = () => within(main()).getByRole('region', { name: 'Compare runs' });

  it('gives a tick box only to the finished training runs', async () => {
    await renderApp('/runs', server());
    await waitFor(() => expect(openLinks()).toHaveLength(11));
    expect(boxes()).toHaveLength(1);
    expect(boxes()[0]).toHaveAttribute('aria-label', expect.stringMatching(/^Choose yolo26n finished /));
    expect(within(main()).getByText('Showing 11 runs. Tick finished training runs of one dataset to compare them.')).toBeInTheDocument();
  });

  it('fixes the version and the task with the first tick, and the others say why', async () => {
    const runs = [
      trainRun('tr-a'),
      trainRun('tr-b'),
      trainRun('tr-d', { task: 'segment' }),
      trainRun('tr-o', { datasetId: 'ds_2', datasetName: 'test_with_multi', versionId: 'dsv_2', versionName: 'v1' }),
    ];
    await renderApp('/runs', server({ runs }));
    await waitFor(() => expect(boxes()).toHaveLength(4));
    await userEvent.click(boxes()[0]!);
    await waitFor(() => expect(boxes()[0]).toBeChecked());
    expect(boxes()[2]).toBeDisabled();
    expect(boxes()[2]!.closest('tr')).toHaveTextContent('Different task: segment');
    expect(boxes()[3]).toBeDisabled();
    expect(boxes()[3]!.closest('tr')).toHaveTextContent('Different dataset version');
    expect(boxes()[1]).toBeEnabled();
  });

  it('disables the sixth run after five ticks', async () => {
    const runs = Array.from({ length: 6 }, (_, i) => trainRun(`tr-${i}`, { finishedAt: `2026-12-${String(i + 1).padStart(2, '0')}T12:00:00Z` }));
    await renderApp('/runs', server({ runs }));
    await waitFor(() => expect(boxes()).toHaveLength(6));
    for (let i = 0; i < 5; i += 1) await userEvent.click(boxes()[i]!);
    expect(boxes()[5]).toBeDisabled();
    expect(boxes()[5]!.closest('tr')).toHaveTextContent('Five runs at most');
    expect(bar()).toHaveTextContent('5 runs selected');
  });

  it('keeps the ticks in the address and counts them in the bar', async () => {
    const runs = [trainRun('tr-a'), trainRun('tr-b')];
    const view = await renderApp('/runs', server({ runs }));
    await waitFor(() => expect(boxes()).toHaveLength(2));
    await userEvent.click(boxes()[0]!);
    await waitFor(() => expect(view.router.state.location.search).toEqual({ kind: '', dataset: '', status: '', pick: 'tr-a' }));
    expect(bar()).toHaveTextContent('1 run selected');
    expect(within(bar()).getByRole('button', { name: 'Compare' })).toBeDisabled();
    expect(within(bar()).getByText('Tick at least two')).toBeInTheDocument();
    await userEvent.click(boxes()[1]!);
    await waitFor(() => expect(view.router.state.location.search).toEqual({ kind: '', dataset: '', status: '', pick: 'tr-a,tr-b' }));
    expect(bar()).toHaveTextContent('2 runs selected');
    expect(bar()).toHaveTextContent('segment_sample_DATA v1');
    expect(within(bar()).getByRole('button', { name: 'Compare' })).toBeEnabled();
  });

  it('opens the comparison with the ticked runs, oldest first', async () => {
    const runs = [trainRun('tr-new', { finishedAt: '2026-12-20T12:00:00Z' }), trainRun('tr-old', { finishedAt: '2026-12-01T12:00:00Z' })];
    const view = await renderApp('/runs', server({ runs }));
    await waitFor(() => expect(boxes()).toHaveLength(2));
    await userEvent.click(boxes()[0]!);
    await userEvent.click(boxes()[1]!);
    await userEvent.click(within(bar()).getByRole('button', { name: 'Compare' }));
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/runs/compare'));
    expect(view.router.state.location.search).toEqual({ dataset: 'ds_1', version: 'dsv_1', runs: 'tr-old,tr-new' });
  });

  it('hides the tick of a licensed run the account lacks', async () => {
    const models = [{ id: 'licensed-one', family: 'ultralytics.detect', tier: 'licensed' }];
    const outputs = [{ outputId: 'tr-a', settings: { modelId: 'licensed-one', task: 'detect' }, state: 'COMPLETED' }];
    await renderApp('/runs', server({ runs: [trainRun('tr-a'), trainRun('tr-b')], models, outputs }));
    await waitFor(() => expect(openLinks()).toHaveLength(2));
    expect(boxes()).toHaveLength(1);
    expect(boxes()[0]).toHaveAttribute('aria-label', expect.stringMatching(/^Choose yolo26n finished /));
  });

  it('ends the old experiment address on the runs with the tick, or on the comparison', async () => {
    const runs = [trainRun('tr-a'), trainRun('tr-b')];
    const view = await renderApp('/datasets/ds_1/dsv_1/experiment?pick=tr-a', server({ runs }));
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/runs'));
    expect(view.router.state.location.search).toEqual({ kind: 'training', status: 'finished', dataset: 'ds_1', pick: 'tr-a' });
    await waitFor(() => expect(boxes()[0]).toBeChecked());
    view.unmount();
    const other = await renderApp('/datasets/ds_1/dsv_1/experiment?runs=tr-a,tr-b', server({ runs }));
    await waitFor(() => expect(other.router.state.location.pathname).toBe('/runs/compare'));
    expect(other.router.state.location.search).toEqual({ dataset: 'ds_1', version: 'dsv_1', runs: 'tr-a,tr-b' });
  });
});

describe('the panel Runs line', () => {
  it('shows the number of active runs, and no badge when none are', async () => {
    const active = fixture.slice(0, 3);
    const busy = await renderApp('/runs', server({ activity: active }));
    const line = () => within(screen.getByRole('complementary', { name: 'Navigation' })).getByRole('link', { name: /^Runs/ });
    expect(await within(line()).findByText('3 active')).toBeInTheDocument();
    expect(line()).toHaveAttribute('aria-current', 'page');
    busy.unmount();
    await renderApp('/runs', server());
    await waitFor(() => expect(line()).not.toHaveTextContent('active'));
  });
});
