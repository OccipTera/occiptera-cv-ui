import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { json, mockApi } from '@/test/mockApi.ts';
import { renderApp } from '@/test/renderApp.tsx';
import contractFixture from '@/test/fixtures/training-contract.json';
import modelsFixture from '@/test/fixtures/training-models.json';

function version(number: number, over: Record<string, unknown> = {}) {
  return {
    versionId: `dsv_${number}`, jobId: '1001', datasetId: 'ds_1', number, name: `v${number}`, notes: '', createdAt: '2026-11-18T10:00:00+00:00', source: 'draft',
    state: 'ready', error: null, frameCount: 120 * number, classCounts: { '0': 50 }, split: { train: 96, val: 24 }, ...over,
  };
}

function dataset(over: Record<string, unknown> = {}) {
  return {
    datasetId: 'ds_1', name: 'Street', sourceJobIds: ['1001'], jobDeleted: false, frameCount: 240, classCounts: { '0': 50 }, sizeBytes: 5 * 1024 * 1024,
    newestVersion: { versionId: 'dsv_1', jobId: '1001', datasetId: 'ds_1', number: 1, name: 'v1', notes: '', createdAt: '2026-11-18T10:00:00+00:00', source: 'draft', state: 'ready', error: null, frameCount: 120, classCounts: { '0': 50 }, split: { train: 96, val: 24 } },
    ...over,
  };
}

function exportOutput(id: string, over: Record<string, unknown> = {}) {
  return {
    outputId: id, tool: 'export', kind: 'export', jobId: '1001', versionId: 'dsv_2', settings: { format: 'yolo', includeFrames: false },
    state: 'COMPLETED', percent: 100, createdAt: '2026-11-19T10:00:00+00:00', endedAt: '2026-11-19T10:05:00+00:00', error: null,
    result: { downloadPath: `/api/v1/datasets/ds_1/exports/${id}/download` }, ...over,
  };
}

/**
 * The mock server for the Export tool page: the datasets list, the dataset's versions, the version's outputs,
 * its health and the start call. The start call records the body and the Idempotency-Key it was sent with.
 */
function server(opts: { outputs?: Record<string, unknown[]>; datasets?: Array<Record<string, unknown>>; versions?: Array<Record<string, unknown>>; failDatasets?: boolean; failVersionsOnce?: boolean; versionsPending?: boolean } = {}) {
  const mock = mockApi();
  const started: Array<{ body: { format: string; includeFrames: boolean } | null; idempotencyKey: string | null }> = [];
  mock.on('GET', '/api/v1/me/notifications', () => ({ items: [], unreadCount: 0, nextCursor: null }));
  mock.on('GET', '/api/v1/runs', () => ({ items: [], nextCursor: null }));
  // The runs table's tick boxes read the tier rule: the contract and the catalogue.
  mock.on('GET', '/api/v1/catalog/training-contract', () => contractFixture);
  mock.on('GET', '/api/v1/catalog/training-models', () => modelsFixture);
  mock.on('GET', '/api/v1/datasets', () => (opts.failDatasets ? json({ code: 'http.500', detail: 'boom' }, 500) : { items: opts.datasets ?? [dataset()] }));
  let versionReads = 0;
  mock.on('GET', '/api/v1/datasets/:id/versions', () => {
    versionReads += 1;
    if (opts.failVersionsOnce && versionReads === 1) return json({ code: 'http.500', detail: 'boom' }, 500);
    if (opts.versionsPending) return new Promise(() => undefined);
    return { items: opts.versions ?? [version(2), version(1)] };
  });
  mock.on('GET', '/api/v1/datasets/:id/versions/:vid/outputs', (_request, params) => ({ items: opts.outputs?.[params.vid!] ?? [] }));
  mock.on('GET', '/api/v1/datasets/:id/versions/:vid/health', () => ({ state: 'ready', report: { summary: { warnings: 4 } } }));
  mock.on('POST', '/api/v1/datasets/:id/versions/:vid/exports', async (request) => {
    const body = ((await request.json()) as { format: string; includeFrames: boolean }) ?? null;
    started.push({ body, idempotencyKey: request.headers.get('Idempotency-Key') });
    const output = exportOutput('exp_started', { state: 'RUNNING', percent: 0, settings: body ?? { format: 'yolo', includeFrames: false }, endedAt: null, result: { downloadPath: null } });
    return json(output, 202);
  });
  return { ...mock, started };
}

describe('the Export tool page', () => {
  it('starts as YOLO without frames when nothing has been exported', async () => {
    await renderApp('/tools/export?dataset=ds_1&version=dsv_2', server({ outputs: { dsv_2: [] } }));
    expect(await screen.findByRole('radio', { name: /YOLO/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Include the images cut from the video' })).not.toBeChecked();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Export' })).toBeEnabled());
  });

  it('pre-fills the format and frames from the output named by ?from=', async () => {
    const items = [
      exportOutput('exp_new', { settings: { format: 'voc', includeFrames: true } }),
      exportOutput('exp_old', { settings: { format: 'coco', includeFrames: false } }),
    ];
    await renderApp('/tools/export?dataset=ds_1&version=dsv_2&from=exp_old', server({ outputs: { dsv_2: items } }));
    // The outputs load after mount; wait until the form adopts the ?from= output's settings.
    await waitFor(() => expect(screen.getByRole('radio', { name: /COCO JSON/ })).toBeChecked());
    expect(screen.getByRole('checkbox', { name: 'Include the images cut from the video' })).not.toBeChecked();
  });

  it('pre-fills from the newest export when there is no ?from=', async () => {
    const items = [exportOutput('exp_new', { settings: { format: 'masks', includeFrames: true } })];
    await renderApp('/tools/export?dataset=ds_1&version=dsv_2', server({ outputs: { dsv_2: items } }));
    await waitFor(() => expect(screen.getByRole('radio', { name: /Mask PNGs/ })).toBeChecked());
    expect(screen.getByRole('checkbox', { name: 'Include the images cut from the video' })).toBeChecked();
  });

  it('posts the chosen format and includeFrames with an Idempotency-Key, then goes to the Runs page', async () => {
    const mock = server({ outputs: { dsv_2: [] } });
    const view = await renderApp('/tools/export?dataset=ds_1&version=dsv_2', mock);
    await screen.findByRole('radio', { name: /YOLO/ });
    await userEvent.click(screen.getByRole('radio', { name: /Pascal VOC/ }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Include the images cut from the video' }));
    await userEvent.click(screen.getByRole('button', { name: 'Export' }));
    await waitFor(() => expect(mock.started).toHaveLength(1));
    expect(mock.started[0]!.body).toEqual({ format: 'voc', includeFrames: true });
    expect(mock.started[0]!.idempotencyKey).toBeTruthy();
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/runs'));
    expect(view.router.state.location.search.kind).toBe('export');
    expect(view.router.state.location.search.dataset).toBe('ds_1');
  });

  it('shows one progress bar and a busy button while an export is running', async () => {
    const items = [exportOutput('exp_run', { state: 'RUNNING', percent: 42, endedAt: null, result: { downloadPath: null } })];
    await renderApp('/tools/export?dataset=ds_1&version=dsv_2', server({ outputs: { dsv_2: items } }));
    const bar = await screen.findByRole('progressbar');
    expect(bar).toHaveAttribute('aria-valuenow', '42');
    expect(screen.getByRole('button', { name: 'Export' })).toBeDisabled();
  });

  it('offers Download for a completed export, asked for without a redirect', async () => {
    const items = [exportOutput('exp_done', { settings: { format: 'coco', includeFrames: true } })];
    const mock = server({ outputs: { dsv_2: items } });
    mock.on('GET', '/api/v1/datasets/:id/exports/:eid/download', () => json({ url: 'https://files.example/exp_done.zip' }));
    await renderApp('/tools/export?dataset=ds_1&version=dsv_2', mock);
    const download = await screen.findByRole('button', { name: 'Download' });
    expect(within(screen.getByRole('region', { name: 'Latest export' })).getByText(/COCO JSON, with frames/)).toBeInTheDocument();
    await userEvent.click(download);
    await waitFor(() => expect(mock.calls.some((c) => c.url.pathname.endsWith('/exports/exp_done/download') && c.url.searchParams.get('redirect') === 'false')).toBe(true));
  });

  it('shows the error of a failed export', async () => {
    const items = [exportOutput('exp_fail', { state: 'FAILED', error: 'The export worker crashed.', endedAt: null, result: { downloadPath: null } })];
    await renderApp('/tools/export?dataset=ds_1&version=dsv_2', server({ outputs: { dsv_2: items } }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The export worker crashed.');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Export' })).toBeEnabled());
  });

  it('says it is waiting to retry after a failed attempt', async () => {
    const items = [exportOutput('exp_retry', { state: 'QUEUED', percent: 0, error: 'The job failed unexpectedly.', endedAt: null, result: { downloadPath: null } })];
    await renderApp('/tools/export?dataset=ds_1&version=dsv_2', server({ outputs: { dsv_2: items } }));
    expect(await screen.findByText('Waiting to retry')).toBeInTheDocument();
    expect(screen.getByText('The last attempt failed: The job failed unexpectedly. It is tried again by itself in a few minutes.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export' })).toBeDisabled();
  });
});

/** The ready rows of the dataset step, as links. */
const readyRows = () => within(screen.getByRole('region', { name: 'Dataset' })).getAllByRole('link', { name: /images,/ });

describe('the Export tool page with no dataset chosen', () => {
  it('shows the searchable list, an inert format step and a start that is off', async () => {
    await renderApp('/tools/export', server());
    expect(await screen.findByRole('searchbox', { name: 'Search datasets' })).toBeInTheDocument();
    expect(await within(screen.getByRole('region', { name: 'Dataset' })).findByRole('link', { name: /images,/ })).toHaveAttribute('href', '/tools/export?dataset=ds_1&version=dsv_1');
    expect(screen.getByRole('button', { name: 'Export' })).toBeDisabled();
    expect(screen.getByRole('radio', { name: /YOLO/ })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: 'Include the images cut from the video' })).toBeDisabled();
    expect(screen.getByRole('region', { name: 'Summary' })).toHaveTextContent('Choose a dataset');
  });

  it('choosing a ready row fills the address with the dataset and its newest ready version', async () => {
    const view = await renderApp('/tools/export', server());
    await waitFor(() => expect(readyRows()).toHaveLength(1));
    await userEvent.click(readyRows()[0]!);
    await waitFor(() => expect(view.router.state.location.search.dataset).toBe('ds_1'));
    expect(view.router.state.location.search.version).toBe('dsv_1');
  });

  it('a dataset in the address without a version gets the newest ready one, written to the address', async () => {
    const view = await renderApp('/tools/export?dataset=ds_1', server());
    await waitFor(() => expect(view.router.state.location.search.version).toBe('dsv_2'));
    expect(await screen.findByRole('radio', { name: /YOLO/ })).toBeEnabled();
  });

  it('Change clears the dataset and version and shows the list again', async () => {
    const view = await renderApp('/tools/export?dataset=ds_1&version=dsv_2', server());
    await screen.findByRole('button', { name: 'Change' });
    await userEvent.click(screen.getByRole('button', { name: 'Change' }));
    await waitFor(() => expect(view.router.state.location.search.dataset).toBeUndefined());
    expect(await screen.findByRole('searchbox', { name: 'Search datasets' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export' })).toBeDisabled();
  });

  it('a dataset with no ready version says so and the start stays off', async () => {
    await renderApp('/tools/export?dataset=ds_1', server({ versions: [version(1, { state: 'processing' })] }));
    expect(await screen.findByText('No version is ready yet')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export' })).toBeDisabled();
  });

  it('waits behind a skeleton while the versions load, and says so with Retry when they fail', async () => {
    const pending = await renderApp('/tools/export?dataset=ds_1', server({ versionsPending: true }));
    expect(await screen.findByRole('status', { name: 'Loading the versions' })).toBeInTheDocument();
    expect(screen.queryByText('No version is ready yet')).not.toBeInTheDocument();
    pending.unmount();
    const failing = server({ failVersionsOnce: true });
    await renderApp('/tools/export?dataset=ds_1', failing);
    // The app-wide error toast is also a role="alert"; the step's own alert is the one holding the sentence.
    expect((await screen.findByText('The versions could not be loaded.')).closest('[role="alert"]')).not.toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Export', exact: true })).toBeEnabled());
  });

  it('the old export address redirects to the tool page, keeping the dataset, version and from', async () => {
    const view = await renderApp('/datasets/ds_1/dsv_2/export?from=exp_old', server());
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/tools/export'));
    expect(view.router.state.location.search.dataset).toBe('ds_1');
    expect(view.router.state.location.search.version).toBe('dsv_2');
    expect(view.router.state.location.search.from).toBe('exp_old');
  });

  it('the format radios move with the arrow keys', async () => {
    await renderApp('/tools/export?dataset=ds_1&version=dsv_2', server({ outputs: { dsv_2: [] } }));
    const yolo = await screen.findByRole('radio', { name: /YOLO/ });
    await waitFor(() => expect(yolo).toBeEnabled());
    await yolo.focus();
    await userEvent.keyboard('{ArrowDown}');
    await waitFor(() => expect(screen.getByRole('radio', { name: /COCO JSON/ })).toBeChecked());
    expect(screen.getByRole('radio', { name: /YOLO/ })).not.toBeChecked();
  });
});
