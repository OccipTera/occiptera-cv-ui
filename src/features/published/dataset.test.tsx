import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import healthFixture from '@/test/fixtures/dataset-health-ready.json';
import readinessFixture from '@/test/fixtures/dataset-versions-readiness.json';
import { json, mockApi } from '@/test/mockApi.ts';
import { renderApp } from '@/test/renderApp.tsx';

function version(number: number, over: Record<string, unknown> = {}) {
  return {
    versionId: `dsv_${number}`, jobId: '1001', datasetId: 'ds_1', number, name: `v${number}`, notes: '', createdAt: '2026-11-18T10:00:00+00:00', source: 'draft',
    state: 'ready', error: null, frameCount: 120 * number, classCounts: { car: 50, bus: 10 }, split: { train: 96, val: 24 }, ...over,
  };
}

function output(id: string, over: Record<string, unknown> = {}) {
  return {
    outputId: id, tool: 'train', kind: 'training', jobId: '1001', versionId: 'dsv_2', settings: { modelId: 'yolov8n', epochs: 50, imageSize: 640 },
    state: 'COMPLETED', percent: 100, createdAt: '2026-11-19T10:00:00+00:00', endedAt: '2026-11-19T11:00:00+00:00', error: null,
    result: { modelRunId: id, downloadPath: null }, ...over,
  };
}

function server(opts: { versions?: unknown[]; outputs?: Record<string, unknown[]>; dataset?: Record<string, unknown> } = {}) {
  const mock = mockApi();
  const versions = (opts.versions ?? [version(2), version(1)]) as Array<{ versionId: string; state: string }>;
  const dataset = {
    datasetId: 'ds_1', name: 'Street', createdAt: '2026-11-10T10:00:00+00:00', updatedAt: '2026-11-18T10:00:00+00:00', sourceJobIds: ['1001'],
    sourceVideo: 'street.mp4', jobDeleted: false, versionCount: versions.length, newestVersion: versions[0], frameCount: 240, classCounts: { car: 50, bus: 10 }, outputsCount: 0,
    ...opts.dataset,
  };
  mock.on('GET', '/api/v1/datasets/:id', () => dataset);
  mock.on('GET', '/api/v1/datasets/:id/versions', () => ({ items: versions }));
  mock.on('GET', '/api/v1/datasets/:id/versions/:vid', (_request, params) => versions.find((v) => v.versionId === params.vid) ?? json({ code: 'version.not_found' }, 404));
  mock.on('GET', '/api/v1/datasets/:id/versions/:vid/outputs', (_request, params) => ({ items: opts.outputs?.[params.vid!] ?? [] }));
  mock.on('GET', '/api/v1/datasets/:id/versions/:vid/images', () => ({ items: [], total: 0, nextCursor: null, filters: { splits: {}, classes: [], findings: { checked: true, message: null, truncated: false, items: [] } }, frame: { width: 320, height: 180 }, pictures: { available: true, message: null, reason: null }, indexTruncated: false, skippedFiles: 0, skippedLines: 0 }));
  return mock;
}

describe('the dataset page', () => {
  it('opens on the newest ready version with what is in it, and shows what can be done with it', async () => {
    await renderApp('/datasets/ds_1?tab=overview', server());
    expect(await screen.findByRole('heading', { level: 1, name: /Street/ })).toBeInTheDocument();
    const contents = await screen.findByRole('list', { name: 'Contents of v2' });
    expect(within(contents).getByText('Frames')).toBeInTheDocument();
    expect(within(contents).getByText('240')).toBeInTheDocument();
    expect(within(contents).getByText('2')).toBeInTheDocument(); // classes
    expect(within(contents).getByText('96 train / 24 validation')).toBeInTheDocument();
    const balance = screen.getByRole('list', { name: 'Class balance' });
    expect(within(balance).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['car50', 'bus10']);
    expect(screen.getByRole('link', { name: 'Train a model on v2' })).toBeInTheDocument();
  });

  it('shows another version when it is picked, and remembers it in the address', async () => {
    const { router } = await renderApp('/datasets/ds_1?tab=overview', server());
    await screen.findByRole('list', { name: 'Contents of v2' });
    await userEvent.click(within(screen.getByRole('region', { name: 'Versions' })).getByRole('button', { name: /v1/ }));
    expect(await screen.findByRole('list', { name: 'Contents of v1' })).toBeInTheDocument();
    expect(router.state.location.search).toEqual({ version: 'dsv_1', tab: 'overview' });
    expect(screen.getByRole('link', { name: 'Train a model on v1' })).toHaveAttribute('href', '/datasets/ds_1/dsv_1/train');
  });

  it('renames the dataset in place', async () => {
    const mock = server();
    mock.on('PATCH', '/api/v1/datasets/:id', async (request) => ({ ...(await request.json() as object), datasetId: 'ds_1' }));
    await renderApp('/datasets/ds_1?tab=overview', mock);
    await userEvent.click(await screen.findByRole('button', { name: 'More actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Rename' }));
    const input = screen.getByLabelText('Dataset name');
    await userEvent.clear(input);
    await userEvent.type(input, 'Harbour');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mock.calls.some((c) => c.method === 'PATCH' && c.url.pathname === '/api/v1/datasets/ds_1')).toBe(true));
  });

  it('lists what was made from every version, with its state, an Open the run link on every train row and a Run again for each', async () => {
    const s = server({
      outputs: {
        dsv_2: [output('train-b', { state: 'FAILED', error: 'Out of memory.' }), output('exp_1', { tool: 'export', kind: 'export', settings: { format: 'coco', includeFrames: true }, result: { downloadPath: '/x' }, createdAt: '2026-11-19T09:00:00+00:00' })],
        dsv_1: [output('train-a', { versionId: 'dsv_1', createdAt: '2026-11-18T10:00:00+00:00' })],
      },
    });
    await renderApp('/datasets/ds_1?tab=overview', s);
    const table = await screen.findByRole('table');
    const rows = within(table).getAllByRole('row').slice(1); // the header row is first
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent('Failed');
    expect(rows[0]).toHaveTextContent('v2');
    expect(rows[0]).toHaveTextContent('Out of memory.');
    // Every train row opens its session, failed ones included; a completed one also keeps its link to the model.
    expect(within(rows[0]!).getByRole('link', { name: 'Open the run' })).toHaveAttribute('href', '/datasets/ds_1/dsv_2/train?run=train-b');
    expect(rows[1]).toHaveTextContent('COCO JSON, with frames');
    expect(within(rows[1]!).getByRole('button', { name: 'Download' })).toBeInTheDocument();
    expect(within(rows[2]!).getByRole('link', { name: 'Open the model' })).toHaveAttribute('href', '/models/train-a');
    expect(within(rows[2]!).getByRole('link', { name: 'Open the run' })).toHaveAttribute('href', '/datasets/ds_1/dsv_1/train?run=train-a');
    expect(rows[2]).toHaveTextContent('v1');
    expect(rows[2]).toHaveTextContent('yolov8n, 50 epochs, 640 px');
    expect(within(rows[0]!).getByRole('link', { name: 'Run again' })).toHaveAttribute('href', '/datasets/ds_1/dsv_2/train?from=train-b');
    expect(within(rows[1]!).getByRole('link', { name: 'Run again' })).toHaveAttribute('href', '/datasets/ds_1/dsv_2/export?from=exp_1');
  });

  it('shows a run that is still going with its progress, not a state badge', async () => {
    await renderApp('/datasets/ds_1?tab=overview', server({ outputs: { dsv_2: [output('train-r', { state: 'TRAINING', percent: 34 })] } }));
    expect(await screen.findByRole('progressbar')).toHaveAttribute('aria-valuenow', '34');
  });

  it('says Waiting to retry for an export that will be tried again', async () => {
    await renderApp('/datasets/ds_1?tab=overview', server({ outputs: { dsv_2: [output('exp_retry', { tool: 'export', kind: 'export', settings: { format: 'yolo', includeFrames: false }, state: 'QUEUED', percent: 0, error: 'The job failed unexpectedly.', endedAt: null, result: { downloadPath: null } })] } }));
    const table = await screen.findByRole('table');
    expect(within(table).getByText('Waiting to retry')).toBeInTheDocument();
    expect(within(table).getByRole('alert')).toHaveTextContent('The job failed unexpectedly.');
  });

  it('never marks the Train card as used, and marks a used Export only', async () => {
    await renderApp('/datasets/ds_1?tab=overview', server({ outputs: { dsv_2: [output('train-a'), output('exp_f', { tool: 'export', kind: 'export', state: 'FAILED' })] } }));
    // A completed train run does not mark the Train card: it always offers a fresh Start.
    const use = await screen.findByRole('region', { name: 'Use v2' });
    const work = within(use).getByRole('list', { name: 'Put this version to work' });
    expect(within(work).queryByText(/Used on/)).toBeNull();
    expect(screen.getByRole('link', { name: 'Train a model on v2' })).toHaveTextContent('Start');
    // A failed export does not count as used either, so no card carries the badge here.
    expect(screen.getByRole('link', { name: 'Export on v2' })).toHaveTextContent('Export');
  });

  it('says nothing has been made yet', async () => {
    await renderApp('/datasets/ds_1?tab=overview', server());
    expect(await screen.findByText(/Nothing has been made from this dataset yet/)).toBeInTheDocument();
  });

  it('downloads an export through a short link, asked for without a redirect', async () => {
    const s = server({ outputs: { dsv_2: [output('exp_1', { tool: 'export', kind: 'export', settings: { format: 'yolo', includeFrames: false }, result: { downloadPath: '/x' } })] } });
    s.on('GET', '/api/v1/datasets/:id/exports/:eid/download', () => json({ url: 'https://files.example/exp_1.zip' }));
    await renderApp('/datasets/ds_1?tab=overview', s);
    await userEvent.click(await screen.findByRole('button', { name: 'Download' }));
    await waitFor(() => expect(s.calls.some((c) => c.url.pathname.endsWith('/exports/exp_1/download') && c.url.searchParams.get('redirect') === 'false')).toBe(true));
  });

  it('links to the job it came from and its Review, to fix labels there', async () => {
    await renderApp('/datasets/ds_1?tab=overview', server());
    const origin = await screen.findByLabelText('Where it came from');
    expect(within(origin).getByRole('link', { name: /street\.mp4/ })).toHaveAttribute('href', '/jobs/1001');
    expect(within(origin).getByRole('link', { name: 'fix them in the job' })).toHaveAttribute('href', '/jobs/1001/review');
  });

  it('names the job in the source link when the dataset carries a job name', async () => {
    await renderApp('/datasets/ds_1?tab=overview', server({ dataset: { jobName: 'Street cars' } }));
    const origin = await screen.findByLabelText('Where it came from');
    expect(within(origin).getByRole('link', { name: 'Street cars' })).toHaveAttribute('href', '/jobs/1001');
  });

  it('says the job was deleted and offers no way back into it', async () => {
    await renderApp('/datasets/ds_1?tab=overview', server({ dataset: { jobDeleted: true, sourceVideo: null } }));
    // The header's notice is the one copy on every tab; the Source box is not rendered for the deleted case.
    expect(await screen.findByText('The job this dataset was made in has been deleted. The dataset and its models are kept.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Where it came from')).toBeNull();
  });

  it('offers no Train or Export for a version that is still being built, and says so', async () => {
    await renderApp('/datasets/ds_1?tab=overview', server({ versions: [version(1, { state: 'publishing', frameCount: 0 })] }));
    expect(await screen.findByText('Publishing…')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Train a model on v1' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Export on v1' })).toBeNull();
  });

  it('shows a queued version as Queued, in the header, the body and the version list', async () => {
    await renderApp('/datasets/ds_1?tab=overview', server({ versions: [version(1, { state: 'queued', frameCount: 0 })] }));
    // The header badge says Queued, the body explains it waits for the earlier one.
    expect(await screen.findByText('Queued')).toBeInTheDocument();
    expect(await screen.findByText('Queued: it publishes when your earlier one finishes.')).toBeInTheDocument();
    // The version list names the state of the queued version.
    const versions = screen.getByRole('region', { name: 'Versions' });
    expect(within(versions).getByRole('button', { name: /v1/ })).toHaveTextContent('queued');
    // Nothing can be done with a version that is not ready yet.
    expect(screen.queryByRole('link', { name: 'Train a model on v1' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Export on v1' })).toBeNull();
  });

  it('says so when the dataset is not there or not yours', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/datasets/:id', () => json({ code: 'dataset.not_found', detail: 'Dataset not found.' }, 404));
    mock.on('GET', '/api/v1/datasets/:id/versions', () => json({ code: 'dataset.not_found', detail: 'Dataset not found.' }, 404));
    await renderApp('/datasets/ds_9', mock);
    expect(await screen.findByText('This dataset could not be opened.')).toBeInTheDocument();
  });
});

describe('the readiness advice on the dataset page', () => {
  const warn = (code: string, reason: string, classIds: string[] = []) => ({ code, severity: 'warn', reason, nextStep: `Next: ${code}`, classIds });
  const info = (code: string, reason: string) => ({ code, severity: 'info', reason, nextStep: `Next: ${code}`, classIds: [] });

  it('shows the panel with the fixture warnings, warn first, and a link to fix labels in the job', async () => {
    const readinessVersion = { ...version(1), ...readinessFixture.items[0], versionId: 'dsv_1', datasetId: 'ds_1', jobId: '1001' };
    await renderApp('/datasets/ds_1?tab=overview', server({ versions: [readinessVersion] }));
    expect(await screen.findByRole('heading', { name: '2 things to check before training' })).toBeInTheDocument();
    const panel = screen.getByRole('region', { name: 'Readiness' });
    const items = within(panel).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Warning: Only 3 frames are labelled.');
    expect(items[1]).toHaveTextContent('Note: Only one class is labelled (car).');
    expect(within(panel).getByText('Advice only: you can still train.')).toBeInTheDocument();
    expect(within(panel).getByRole('link', { name: 'Fix labels in the job' })).toHaveAttribute('href', '/jobs/1001/review');
  });

  it('shows the single-class advice for one unnamed class, with the class id as its name', async () => {
    const v = version(1, {
      classCounts: { '0': 640 },
      classNames: { '0': '0' },
      readiness: [warn('unnamed_class', 'Class 0 is named "0", so the trained model will report what it finds as "0".', ['0']), info('single_class', 'Only one class is labelled (0).')],
    });
    await renderApp('/datasets/ds_1?tab=overview', server({ versions: [v] }));
    expect(await screen.findByRole('heading', { name: '2 things to check before training' })).toBeInTheDocument();
    expect(screen.getByText(/Class 0 is named "0"/)).toBeInTheDocument();
    expect(screen.getByText('Next: single_class')).toBeInTheDocument();
  });

  it('colours each class in the balance card with its job colour and falls back for a missing or unsafe one', async () => {
    const v = version(1, {
      classCounts: { '0': 50, '1': 10, '2': 5 }, classNames: { '0': 'car', '1': 'bus', '2': 'van' },
      classColors: { '0': '#ff0000', '1': 'red; background: url(x)' }, readiness: [],
    });
    await renderApp('/datasets/ds_1?tab=overview', server({ versions: [v] }));
    const list = await screen.findByRole('list', { name: 'Class balance' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows[0]?.querySelector('.pd-balance-swatch')).toHaveStyle({ background: '#ff0000' });
    expect(rows[0]?.querySelector('.pd-balance-bar > span')).toHaveStyle({ background: '#ff0000' });
    expect(rows[1]?.querySelector('.pd-balance-swatch')).toBeNull();
    expect(rows[2]?.querySelector('.pd-balance-swatch')).toBeNull();
  });

  it('shows one quiet line when nothing is flagged', async () => {
    await renderApp('/datasets/ds_1?tab=overview', server({ versions: [version(1, { readiness: [] })] }));
    expect(await screen.findByText('Looks ready to train. Checked: frames, validation split and classes.')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Readiness' })).toBeNull();
  });

  it('shows nothing from an older API without the fields, and none for a version that is not ready', async () => {
    const view = await renderApp('/datasets/ds_1?tab=overview', server({ versions: [version(1)] }));
    await screen.findByRole('list', { name: 'Contents of v1' });
    expect(screen.queryByRole('region', { name: 'Readiness' })).toBeNull();
    expect(screen.queryByText(/Looks ready to train/)).toBeNull();
    view.unmount?.();
    await renderApp('/datasets/ds_1?tab=overview', server({ versions: [version(1, { state: 'publishing', readiness: null })] }));
    expect(await screen.findByText('Publishing…')).toBeInTheDocument();
    expect(screen.queryByText(/Looks ready to train/)).toBeNull();
  });

  it('renders an unknown code like any other', async () => {
    const v = version(1, { readiness: [info('brand_new_rule', 'Something new.')] });
    await renderApp('/datasets/ds_1?tab=overview', server({ versions: [v] }));
    expect(await screen.findByText('Something new.')).toBeInTheDocument();
    expect(screen.getByText('Next: brand_new_rule')).toBeInTheDocument();
  });

  it('leaves out the job link when the job is gone', async () => {
    const v = version(1, { readiness: [warn('few_frames', 'Only 3 frames.')] });
    await renderApp('/datasets/ds_1?tab=overview', server({ versions: [v], dataset: { jobDeleted: true } }));
    await screen.findByText('Only 3 frames.');
    expect(screen.queryByRole('link', { name: 'Fix labels in the job' })).toBeNull();
  });

  it('shows class names in Class balance and marks the rare class', async () => {
    const v = version(1, {
      classCounts: { '0': 200, '1': 6 },
      classNames: { '0': 'forklift', '1': 'pallet' },
      readiness: [warn('class_rare', 'pallet has 6 labelled boxes.', ['1'])],
    });
    await renderApp('/datasets/ds_1?tab=overview', server({ versions: [v] }));
    const balance = await screen.findByRole('list', { name: 'Class balance' });
    const [first, second] = within(balance).getAllByRole('listitem');
    expect(first).toHaveTextContent('forklift200');
    expect(within(first!).queryByRole('img', { name: 'Too few boxes' })).toBeNull();
    expect(within(second!).getByRole('img', { name: 'Too few boxes' })).toBeInTheDocument();
    expect(second).toHaveTextContent('pallet6');
    expect(within(second!).getByText('6')).toHaveClass('is-warn');
  });

  it('falls back to the class id when a name is unknown', async () => {
    const v = version(1, { classCounts: { '0': 5, car: 3 }, classNames: { '0': 'person' }, readiness: [] });
    await renderApp('/datasets/ds_1?tab=overview', server({ versions: [v] }));
    const balance = await screen.findByRole('list', { name: 'Class balance' });
    expect(within(balance).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['person5', 'car3']);
  });

  it('mentions the health warnings on the quiet line when the version health has them', async () => {
    const mock = server({ versions: [version(1, { readiness: [] })] });
    mock.on('GET', '/api/v1/datasets/:id/versions/:vid/health', () => healthFixture);
    await renderApp('/datasets/ds_1?tab=overview', mock);
    expect(await screen.findByText('Looks ready to train. Checked: frames, validation split and classes. Health found 4 warnings; they do not block training.')).toBeInTheDocument();
  });

  it('leaves the quiet line unchanged when the health is missing, still checking or none', async () => {
    // No health route at all: the query fails and the line stays as it is.
    const missing = await renderApp('/datasets/ds_1?tab=overview', server({ versions: [version(1, { readiness: [] })] }));
    expect(await screen.findByText('Looks ready to train. Checked: frames, validation split and classes.')).toBeInTheDocument();
    missing.unmount();

    const checking = server({ versions: [version(1, { readiness: [] })] });
    checking.on('GET', '/api/v1/datasets/:id/versions/:vid/health', () => ({ state: 'running', percent: 46, error: null, startedAt: null, finishedAt: null, report: null }));
    await renderApp('/datasets/ds_1?tab=overview', checking);
    expect(await screen.findByText('Looks ready to train. Checked: frames, validation split and classes.')).toBeInTheDocument();

    const none = server({ versions: [version(1, { readiness: [] })] });
    none.on('GET', '/api/v1/datasets/:id/versions/:vid/health', () => ({ state: 'none', percent: 0, error: null, startedAt: null, finishedAt: null, report: null }));
    await renderApp('/datasets/ds_1?tab=overview', none);
    expect(await screen.findByText('Looks ready to train. Checked: frames, validation split and classes.')).toBeInTheDocument();
  });
  describe('the Made from card with many outputs', () => {
    function many(n: number) {
      return Array.from({ length: n }, (_, i) =>
        output(`run-${i + 1}`, {
          tool: i % 3 === 0 ? 'export' : 'train',
          kind: i % 3 === 0 ? 'export' : 'training',
          settings: i % 3 === 0 ? { format: 'yolo', includeFrames: false } : { modelId: 'yolov8n', epochs: 50, imageSize: 640 },
          state: i % 4 === 0 ? 'FAILED' : 'COMPLETED',
          createdAt: `2026-11-19T10:${String(59 - i).padStart(2, '0')}:00+00:00`,
        }),
      );
    }

    it('shows one page of 10 with a pager and the filters, and the feature cards come before it', async () => {
      await renderApp('/datasets/ds_1?tab=overview', server({ outputs: { dsv_2: many(25) } }));
      const card = await screen.findByRole('region', { name: 'Made from Street' });
      expect(within(within(card).getByRole('table')).getAllByRole('row').slice(1)).toHaveLength(10);
      expect(within(card).getByText('1-10 of 25')).toBeInTheDocument();
      expect(within(card).getByRole('radiogroup', { name: 'Filter by kind' })).toBeInTheDocument();
      expect(within(card).getByRole('button', { name: 'Previous page' })).toBeDisabled();
      const use = screen.getByRole('region', { name: 'Use v2' });
      expect(use.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

      await userEvent.click(within(card).getByRole('button', { name: 'Next page' }));
      expect(within(card).getByText('11-20 of 25')).toBeInTheDocument();
      await userEvent.click(within(card).getByRole('button', { name: 'Next page' }));
      expect(within(card).getByText('21-25 of 25')).toBeInTheDocument();
      expect(within(card).getByRole('button', { name: 'Next page' })).toBeDisabled();
    });

    it('narrows by kind and status and goes back to the first page', async () => {
      await renderApp('/datasets/ds_1?tab=overview', server({ outputs: { dsv_2: many(25) } }));
      const card = await screen.findByRole('region', { name: 'Made from Street' });
      await userEvent.click(within(card).getByRole('button', { name: 'Next page' }));
      await userEvent.click(within(within(card).getByRole('radiogroup', { name: 'Filter by kind' })).getByRole('radio', { name: 'Export' }));
      // Indexes 0, 3, 6, ... 24 are exports: 9 of them, so one page.
      expect(within(card).getByText('1-9 of 9')).toBeInTheDocument();
      expect(within(card).getByText('9 of 25')).toBeInTheDocument();
      await userEvent.click(within(within(card).getByRole('radiogroup', { name: 'Filter by status' })).getByRole('radio', { name: 'Done' }));
      // Of those, 0, 12 and 24 fail (multiples of 4): 6 are done.
      expect(within(card).getByText('1-6 of 6')).toBeInTheDocument();
    });

    it('narrows to stopped runs', async () => {
      // Indexes 1, 6, 11 and 21 are stopped (16 is a failed index, so it stays failed).
      const outputs = many(25).map((o, i) => (i % 5 === 1 && i % 4 !== 0 ? { ...o, state: 'CANCELLED' } : o));
      await renderApp('/datasets/ds_1?tab=overview', server({ outputs: { dsv_2: outputs } }));
      const card = await screen.findByRole('region', { name: 'Made from Street' });
      const group = within(card).getByRole('radiogroup', { name: 'Filter by status' });
      await userEvent.click(within(group).getByRole('radio', { name: 'Stopped' }));
      expect(within(card).getByText('1-4 of 4')).toBeInTheDocument();
      const rows = within(within(card).getByRole('table')).getAllByRole('row').slice(1);
      expect(rows).toHaveLength(4);
      rows.forEach((r) => expect(r).toHaveTextContent('Stopped'));
      await userEvent.click(within(group).getByRole('radio', { name: 'Failed' }));
      expect(within(card).getByText('1-7 of 7')).toBeInTheDocument();
      await userEvent.click(within(group).getByRole('radio', { name: 'Running' }));
      expect(within(card).getByText(/Nothing matches these filters/)).toBeInTheDocument();
    });

    it('says nothing matches and clears the filters', async () => {
      await renderApp('/datasets/ds_1?tab=overview', server({ outputs: { dsv_2: many(12).map((o) => ({ ...o, state: 'COMPLETED' })) } }));
      const card = await screen.findByRole('region', { name: 'Made from Street' });
      await userEvent.click(within(within(card).getByRole('radiogroup', { name: 'Filter by status' })).getByRole('radio', { name: 'Failed' }));
      expect(within(card).getByText(/Nothing matches these filters/)).toBeInTheDocument();
      await userEvent.click(within(card).getByRole('button', { name: 'Clear filters' }));
      expect(within(card).getByText('1-10 of 12')).toBeInTheDocument();
    });

    it('has no filters or pager for one page of outputs', async () => {
      await renderApp('/datasets/ds_1?tab=overview', server({ outputs: { dsv_2: many(10) } }));
      const card = await screen.findByRole('region', { name: 'Made from Street' });
      expect(within(card).getAllByRole('row')).toHaveLength(11);
      expect(within(card).queryByRole('radiogroup', { name: 'Filter by kind' })).toBeNull();
      expect(within(card).queryByRole('button', { name: 'Next page' })).toBeNull();
    });
  });
});

describe('the tabs and the header of the dataset page', () => {
  it('opens on the Images tab, with the frame count of the version beside it, and no tab in the address', async () => {
    const { router } = await renderApp('/datasets/ds_1', server());
    expect(await screen.findByRole('tab', { name: /Images/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: /Images/ })).toHaveTextContent('240');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('This version has no images.');
    expect(screen.queryByRole('list', { name: 'Contents of v2' })).toBeNull();
    expect(router.state.location.search).toEqual({});
  });

  it('tab=overview shows the KPI list and selects the Overview tab', async () => {
    await renderApp('/datasets/ds_1?tab=overview', server());
    expect(await screen.findByRole('tab', { name: /Overview/ })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByRole('list', { name: 'Contents of v2' })).toBeInTheDocument();
    expect(screen.queryByText('Images come next.')).toBeNull();
  });

  it('the arrow keys move and select the tabs, and the address follows', async () => {
    const { router } = await renderApp('/datasets/ds_1', server());
    const images = await screen.findByRole('tab', { name: /Images/ });
    images.focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(await screen.findByRole('tab', { name: /Overview/ })).toHaveAttribute('aria-selected', 'true');
    expect(router.state.location.search).toEqual({ tab: 'overview' });
    expect(screen.getByRole('list', { name: 'Contents of v2' })).toBeInTheDocument();
    await userEvent.keyboard('{ArrowLeft}');
    await waitFor(() => expect(images).toHaveAttribute('aria-selected', 'true'));
    expect(router.state.location.search).toEqual({ tab: 'images' });
  });

  it('the version choice lists each version with its date or state and its notes, and a publishing version says so', async () => {
    await renderApp('/datasets/ds_1?tab=overview&version=dsv_1', server({ versions: [version(2, { notes: 'more frames', createdAt: new Date().toISOString() }), version(1, { state: 'publishing', frameCount: 0, notes: '', createdAt: new Date().toISOString() })] }));
    await userEvent.click(await screen.findByRole('combobox', { name: 'Version' }));
    const options = await screen.findAllByRole('option');
    expect(options[0]).toHaveTextContent('v2');
    expect(options[0]).toHaveTextContent('Just now');
    expect(options[0]).toHaveTextContent('more frames');
    expect(options[1]).toHaveTextContent('v1');
    expect(options[1]).toHaveTextContent('publishing');
    expect(screen.getByText('Publishing…')).toBeInTheDocument();
  });

  it('Rename opens from the More actions menu and saves', async () => {
    const mock = server();
    mock.on('PATCH', '/api/v1/datasets/:id', async (request) => ({ ...(await request.json() as object), datasetId: 'ds_1' }));
    await renderApp('/datasets/ds_1', mock);
    await userEvent.click(await screen.findByRole('button', { name: 'More actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Rename' }));
    const input = screen.getByLabelText('Dataset name');
    await userEvent.clear(input);
    await userEvent.type(input, 'Harbour');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mock.calls.some((c) => c.method === 'PATCH' && c.url.pathname === '/api/v1/datasets/ds_1')).toBe(true));
  });

  it('shows the job-deleted line in the header when the job is gone', async () => {
    await renderApp('/datasets/ds_1', server({ dataset: { jobDeleted: true, sourceVideo: null } }));
    expect(await screen.findByText('The job this dataset was made in has been deleted. The dataset and its models are kept.')).toBeInTheDocument();
  });

  it('disables Evaluate, Export and Train with the reason for a version that is not ready', async () => {
    await renderApp('/datasets/ds_1', server({ versions: [version(1, { state: 'publishing', frameCount: 0 })] }));
    for (const name of ['Evaluate', 'Export', 'Train']) {
      expect(await screen.findByRole('button', { name })).toBeDisabled();
      expect(screen.getByRole('button', { name })).toHaveAttribute('title', 'The version is publishing.');
    }
    expect(await screen.findByText('The version is publishing.')).toBeInTheDocument();
  });

  it('choosing another version drops the Images filters from the address and keeps the tab, the step and the labels', async () => {
    const { router } = await renderApp('/datasets/ds_1?tab=overview&split=train&cls=car&finding=tiny&frame=3&every=all&labels=off', server());
    await screen.findByRole('list', { name: 'Contents of v2' });
    await userEvent.click(within(screen.getByRole('region', { name: 'Versions' })).getByRole('button', { name: /v1/ }));
    expect(await screen.findByRole('list', { name: 'Contents of v1' })).toBeInTheDocument();
    expect(router.state.location.search).toEqual({ version: 'dsv_1', tab: 'overview', every: 'all', labels: 'off' });
  });
});

