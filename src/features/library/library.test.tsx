import { createMemoryHistory } from '@tanstack/react-router';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import contractFixture from '@/test/fixtures/training-contract.json';
import { json, mockApi } from '@/test/mockApi.ts';
import { renderApp } from '@/test/renderApp.tsx';

function dataset(over: Record<string, unknown>) {
  return {
    datasetId: 'ds_1', name: 'street', createdAt: '2026-11-10T10:00:00+00:00', updatedAt: '2026-11-18T10:00:00+00:00', sourceJobIds: ['1001'],
    sourceVideo: 'street.mp4', jobDeleted: false, versionCount: 2, frameCount: 240, classCounts: { '0': 10, '1': 4 }, outputsCount: 3,
    newestVersion: { versionId: 'dsv_2', jobId: '1001', datasetId: 'ds_1', number: 2, name: 'v2', state: 'ready', createdAt: '2026-11-18T10:00:00+00:00' },
    ...over,
  };
}

const DATASETS = [
  dataset({}),
  dataset({
    datasetId: 'ds_2', name: 'harbour', updatedAt: '2026-11-10T10:00:00+00:00', sourceJobIds: ['1002'], sourceVideo: 'harbour.mp4', versionCount: 1, frameCount: 90,
    classCounts: { '0': 5 }, outputsCount: 0, newestVersion: { versionId: 'dsv_7', jobId: '1002', datasetId: 'ds_2', number: 1, name: 'v1', state: 'ready', createdAt: '2026-11-10T10:00:00+00:00' },
  }),
];
const MODELS = [
  { runId: 'train-a', jobId: '1001', datasetId: 'ds_1', datasetName: 'street', versionId: 'dsv_2', versionName: 'v2', versionNumber: 2, modelId: 'yolov8n', startedAt: '2026-11-19T10:00:00+00:00', finishedAt: '2026-11-19T11:00:00+00:00', finalMetrics: { map50: 0.712 } },
  { runId: 'train-b', jobId: '1002', datasetId: 'ds_2', datasetName: 'harbour', versionId: 'dsv_7', versionName: 'v1', versionNumber: 1, modelId: 'yolov8s', startedAt: '2026-11-01T10:00:00+00:00', finishedAt: null, finalMetrics: null },
];

function server() {
  const mock = mockApi();
  mock.on('GET', '/api/v1/datasets', () => ({ items: DATASETS }));
  mock.on('GET', '/api/v1/models', () => MODELS);
  mock.on('GET', '/api/v1/runs', () => ({ items: [], nextCursor: null }));
  return mock;
}

describe('the Datasets library', () => {
  it('colours the class mix with the job class colours and falls back to the palette', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/datasets', () => ({ items: [dataset({ classColors: { '0': '#ff0000' } })] }));
    mock.on('GET', '/api/v1/models', () => MODELS);
    await renderApp('/datasets', mock);
    const table = await screen.findByRole('table');
    const segments = table.querySelectorAll('.class-mix-bar i');
    expect(segments[0]).toHaveStyle({ background: '#ff0000' });
    expect(segments[1]).not.toHaveStyle({ background: '#ff0000' });
  });

  it('lists one row per dataset with where it came from, and opens its page', async () => {
    await renderApp('/datasets', server());
    const table = await screen.findByRole('table');
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('street');
    expect(rows[0]).toHaveTextContent('v2, from street.mp4');
    expect(rows[0]).toHaveTextContent('240');
    expect(within(rows[0]!).getByRole('link', { name: 'street' })).toHaveAttribute('href', '/datasets/ds_1');
    expect(within(rows[1]!).getByRole('link', { name: 'harbour' })).toHaveAttribute('href', '/datasets/ds_2');
  });

  it('names the job under the name when the dataset has one, and the video otherwise', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/datasets', () => ({
      items: [
        dataset({ datasetId: 'ds_1', name: 'street', jobName: 'Street cars', sourceVideo: 'street.mp4' }),
        dataset({ datasetId: 'ds_2', name: 'harbour', sourceJobIds: ['1002'], sourceVideo: 'harbour.mp4', jobName: null }),
      ],
    }));
    mock.on('GET', '/api/v1/runs', () => ({ items: [], nextCursor: null }));
    await renderApp('/datasets', mock);
    const table = await screen.findByRole('table');
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows[0]).toHaveTextContent('v2, from Street cars');
    expect(rows[1]).toHaveTextContent('v2, from harbour.mp4');
  });

  it('shows each dataset size in a readable unit in the preview, and a dash when the size is not known', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/datasets', () => ({
      items: [
        dataset({ datasetId: 'ds_1', sizeBytes: 1572864 }),
        dataset({ datasetId: 'ds_2', name: 'harbour', sizeBytes: null }),
        dataset({ datasetId: 'ds_3', name: 'bridge' }),
      ],
    }));
    mock.on('GET', '/api/v1/runs', () => ({ items: [], nextCursor: null }));
    await renderApp('/datasets', mock);
    const table = await screen.findByRole('table');
    const rows = within(table).getAllByRole('row').slice(1);
    const fact = () => screen.getByRole('complementary', { name: 'Preview' }).querySelector('.ds-fact')?.textContent;
    expect(fact()).toContain('1.5 MB');
    await userEvent.click(rows[1]!);
    expect(fact()).toContain('—');
    await userEvent.click(rows[0]!);
    expect(fact()).toContain('1.5 MB');
  });

  it('marks a dataset whose newest version is queued or publishing, and not one that is ready', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/datasets', () => ({
      items: [
        dataset({ datasetId: 'ds_1', name: 'street', newestVersion: { versionId: 'dsv_3', jobId: '1001', datasetId: 'ds_1', number: 3, name: 'v3', state: 'queued', createdAt: '2026-11-19T10:00:00+00:00' } }),
        dataset({ datasetId: 'ds_2', name: 'harbour', newestVersion: { versionId: 'dsv_7', jobId: '1002', datasetId: 'ds_2', number: 1, name: 'v1', state: 'publishing', createdAt: '2026-11-19T10:00:00+00:00' } }),
        dataset({ datasetId: 'ds_3', name: 'bridge', newestVersion: { versionId: 'dsv_9', jobId: '1003', datasetId: 'ds_3', number: 1, name: 'v1', state: 'ready', createdAt: '2026-11-19T10:00:00+00:00' } }),
      ],
    }));
    await renderApp('/datasets', mock);
    const table = await screen.findByRole('table');
    const rows = within(table).getAllByRole('row').slice(1);
    expect(within(rows[0]!).getByText('Queued')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('Publishing')).toBeInTheDocument();
    // A ready dataset carries no badge at all.
    expect(within(rows[2]!).queryByText('Queued')).toBeNull();
    expect(within(rows[2]!).queryByText('Publishing')).toBeNull();
  });

  it('says so when the job a dataset came from has been deleted', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/datasets', () => ({ items: [dataset({ jobDeleted: true, sourceVideo: null })] }));
    await renderApp('/datasets', mock);
    const row = (await screen.findAllByRole('row'))[1]!;
    expect(row).toHaveTextContent('job deleted');
  });

  it('selects the newest row at first and fills the preview without leaving the list', async () => {
    const { router } = await renderApp('/datasets', server());
    const table = await screen.findByRole('table');
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows[0]).toHaveAttribute('data-selected', 'true');
    expect(screen.getByRole('complementary', { name: 'Preview' })).toHaveTextContent('street');
    await userEvent.click(rows[1]!);
    expect(rows[1]).toHaveAttribute('data-selected', 'true');
    expect(rows[0]).not.toHaveAttribute('data-selected', 'true');
    expect(screen.getByRole('complementary', { name: 'Preview' })).toHaveTextContent('harbour');
    expect(router.state.location.pathname).toBe('/datasets');
  });

  it('words the health in the row and in the preview: the warning count, Passed, or Not checked', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/datasets', () => ({
      items: [
        dataset({ datasetId: 'ds_1', health: { state: 'ready', warnings: 4 } }),
        dataset({ datasetId: 'ds_2', name: 'harbour', health: { state: 'ready', warnings: 0 } }),
        dataset({ datasetId: 'ds_3', name: 'bridge', health: null }),
      ],
    }));
    mock.on('GET', '/api/v1/runs', () => ({ items: [], nextCursor: null }));
    await renderApp('/datasets', mock);
    const table = await screen.findByRole('table');
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows[0]).toHaveTextContent('4 warnings');
    expect(rows[1]).toHaveTextContent('Passed');
    expect(rows[2]).toHaveTextContent('Not checked');
    expect(screen.getByRole('complementary', { name: 'Preview' })).toHaveTextContent('4 warnings');
  });

  it('says why there are no pictures in the preview', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/datasets', () => ({
      items: [
        dataset({ datasetId: 'ds_1', samples: null }),
        dataset({ datasetId: 'ds_2', name: 'harbour', jobDeleted: true, samples: [] }),
      ],
    }));
    mock.on('GET', '/api/v1/runs', () => ({ items: [], nextCursor: null }));
    await renderApp('/datasets', mock);
    await screen.findByRole('table');
    const preview = screen.getByRole('complementary', { name: 'Preview' });
    expect(preview).toHaveTextContent('No pictures yet');
    const table = await screen.findByRole('table');
    await userEvent.click(within(table).getAllByRole('row')[2]!);
    expect(screen.getByRole('complementary', { name: 'Preview' })).toHaveTextContent('The source job was deleted');
  });

  it('lists the three latest runs of the selected dataset, and says so when there are none', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/datasets', () => ({ items: DATASETS }));
    const asked: string[] = [];
    mock.on('GET', '/api/v1/runs', (request) => {
      asked.push(String(new URL(request.url).searchParams.get('datasetId')));
      return { items: [], nextCursor: null };
    });
    await renderApp('/datasets', mock);
    await screen.findByRole('table');
    await vi.waitFor(() => expect(screen.getByRole('complementary', { name: 'Preview' })).toHaveTextContent('No runs in this list yet.'));
    expect(asked).toContain('ds_1');
    const table = await screen.findByRole('table');
    await userEvent.click(within(table).getAllByRole('row')[2]!);
    await vi.waitFor(() => expect(asked).toContain('ds_2'));
  });

  it('shows the score or the status on the right of each latest run', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/datasets', () => ({ items: [dataset({})] }));
    mock.on('GET', '/api/v1/runs', () => ({
      items: [
        { runId: 'tr-a', jobId: '1001', kind: 'training', state: 'COMPLETED', percent: 100, ended: true, jobName: 'yolo26n', datasetId: 'ds_1', versionId: 'dsv_2', versionName: 'v2', score: 0.712, scoreName: 'mAP50', startedAt: '2026-11-19T10:00:00+00:00', finishedAt: '2026-11-19T11:00:00+00:00' },
        { runId: 'tr-b', jobId: '1001', kind: 'training', state: 'RUNNING', percent: 68, ended: false, jobName: 'yolo26n', datasetId: 'ds_1', startedAt: '2026-11-19T10:00:00+00:00' },
        { runId: 'tr-c', jobId: '1001', kind: 'training', state: 'FAILED', percent: 0, ended: true, jobName: 'yolo26n', datasetId: 'ds_1', startedAt: '2026-11-19T10:00:00+00:00' },
      ],
      nextCursor: null,
    }));
    await renderApp('/datasets', mock);
    const preview = await screen.findByRole('complementary', { name: 'Preview' });
    await vi.waitFor(() => expect(preview).toHaveTextContent('mAP50 0.71'));
    expect(preview).toHaveTextContent('68%');
    expect(preview).toHaveTextContent('Failed');
  });

  it('links Train and Export when the newest version is ready', async () => {
    await renderApp('/datasets', server());
    await screen.findByRole('table');
    const preview = screen.getByRole('complementary', { name: 'Preview' });
    expect(within(preview).getByRole('link', { name: 'Open' })).toHaveAttribute('href', '/datasets/ds_1');
    expect(within(preview).getByRole('link', { name: 'Train' })).toHaveAttribute('href', '/tools/train?dataset=ds_1&version=dsv_2');
    expect(within(preview).getByRole('link', { name: 'Export' })).toHaveAttribute('href', '/tools/export?dataset=ds_1&version=dsv_2');
  });

  it('disables Train and Export with the reason when the newest version is not ready', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/datasets', () => ({
      items: [
        dataset({ datasetId: 'ds_1', newestVersion: { versionId: 'dsv_3', jobId: '1001', datasetId: 'ds_1', number: 3, name: 'v3', state: 'queued', createdAt: '2026-11-19T10:00:00+00:00' } }),
        dataset({ datasetId: 'ds_2', name: 'harbour', newestVersion: { versionId: 'dsv_7', jobId: '1002', datasetId: 'ds_2', number: 1, name: 'v1', state: 'publishing', createdAt: '2026-11-19T10:00:00+00:00' } }),
        dataset({ datasetId: 'ds_3', name: 'bridge', newestVersion: { versionId: 'dsv_9', jobId: '1003', datasetId: 'ds_3', number: 1, name: 'v1', state: 'failed', createdAt: '2026-11-19T10:00:00+00:00' } }),
        dataset({ datasetId: 'ds_4', name: 'empty', newestVersion: null }),
      ],
    }));
    mock.on('GET', '/api/v1/runs', () => ({ items: [], nextCursor: null }));
    await renderApp('/datasets', mock);
    await screen.findByRole('table');
    const preview = () => screen.getByRole('complementary', { name: 'Preview' });
    // The first row is selected at first: its newest version is queued.
    expect(within(preview()).getByRole('button', { name: 'Train' })).toBeDisabled();
    expect(within(preview()).getByRole('button', { name: 'Export' })).toBeDisabled();
    expect(preview()).toHaveTextContent('The newest version is queued.');
    const table = await screen.findByRole('table');
    const rows = within(table).getAllByRole('row').slice(1);
    await userEvent.click(rows[1]!);
    expect(within(preview()).getByRole('button', { name: 'Train' })).toBeDisabled();
    expect(within(preview()).getByRole('button', { name: 'Export' })).toBeDisabled();
    expect(preview()).toHaveTextContent('The newest version is publishing.');
    await userEvent.click(rows[2]!);
    expect(within(preview()).getByRole('button', { name: 'Train' })).toBeDisabled();
    expect(within(preview()).getByRole('button', { name: 'Export' })).toBeDisabled();
    expect(preview()).toHaveTextContent('The newest version is failed.');
    await userEvent.click(rows[3]!);
    expect(within(preview()).getByRole('button', { name: 'Train' })).toBeDisabled();
    expect(within(preview()).getByRole('button', { name: 'Export' })).toBeDisabled();
    expect(preview()).toHaveTextContent('There is no version yet.');
  });

  it('selects a row from the keyboard: Space on its preview button fills the preview', async () => {
    await renderApp('/datasets', server());
    await screen.findByRole('table');
    const first = screen.getByRole('button', { name: 'Preview street' });
    first.focus();
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'street' }));
    await userEvent.tab();
    const second = screen.getByRole('button', { name: 'Preview harbour' });
    expect(document.activeElement).toBe(second);
    await userEvent.keyboard(' ');
    expect(second).toHaveAttribute('aria-pressed', 'true');
    expect(first).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('complementary', { name: 'Preview' })).toHaveTextContent('harbour');
  });

  it('opens the dataset from the name link with Enter, exactly once', async () => {
    const history = createMemoryHistory({ initialEntries: ['/datasets'] });
    const mock = server();
    mock.on('GET', '/api/v1/datasets/:id', (_request, params) => DATASETS.find((d) => d.datasetId === params.id)!);
    mock.on('GET', '/api/v1/datasets/:id/versions', (_request, params) => {
      const d = DATASETS.find((x) => x.datasetId === params.id)!;
      return { items: d.newestVersion ? [d.newestVersion] : [], nextCursor: null };
    });
    mock.on('GET', '/api/v1/datasets/:id/versions/:versionId/health', () => ({ state: 'none', percent: 0 }));
    mock.on('GET', '/api/v1/datasets/:id/versions/:versionId/outputs', () => ({ items: [], nextCursor: null }));
    const { router } = await renderApp('/datasets', mock, {}, history);
    await screen.findByRole('table');
    screen.getByRole('link', { name: 'harbour' }).focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(router.state.location.pathname).toBe('/datasets/ds_2'));
    expect(history.length).toBe(2);
    expect(await screen.findByRole('heading', { level: 1, name: /harbour/ })).toBeInTheDocument();
  });

  it('clicking the name link opens that dataset page', async () => {
    const mock = server();
    mock.on('GET', '/api/v1/datasets/:id', (_request, params) => DATASETS.find((d) => d.datasetId === params.id)!);
    mock.on('GET', '/api/v1/datasets/:id/versions', (_request, params) => {
      const d = DATASETS.find((x) => x.datasetId === params.id)!;
      return { items: d.newestVersion ? [d.newestVersion] : [], nextCursor: null };
    });
    mock.on('GET', '/api/v1/datasets/:id/versions/:versionId/health', () => ({ state: 'none', percent: 0 }));
    mock.on('GET', '/api/v1/datasets/:id/versions/:versionId/outputs', () => ({ items: [], nextCursor: null }));
    const { router } = await renderApp('/datasets', mock);
    await screen.findByRole('table');
    await userEvent.click(screen.getByRole('link', { name: 'harbour' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/datasets/ds_2'));
  });

  it('narrows by what is typed, and says when nothing matches or nothing exists', async () => {
    await renderApp('/datasets', server());
    await screen.findByRole('table');
    await userEvent.type(screen.getByLabelText('Search datasets'), 'harbour');
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(2);
    await userEvent.clear(screen.getByLabelText('Search datasets'));
    await userEvent.type(screen.getByLabelText('Search datasets'), 'zzz');
    expect(screen.getByText('No dataset matches that search.')).toBeInTheDocument();
  });

  it('explains an empty library', async () => {
    const mock = server();
    mock.on('GET', '/api/v1/datasets', () => ({ items: [] }));
    await renderApp('/datasets', mock);
    expect(await screen.findByText(/Publish a job to make your first dataset/)).toBeInTheDocument();
  });

  it('marks the sidebar entry as the current page', async () => {
    await renderApp('/datasets', server());
    await screen.findByRole('table');
    expect(screen.getByRole('link', { name: 'Datasets' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Models' })).not.toHaveAttribute('aria-current');
  });
});

describe('the Models library', () => {
  it('lists every model with the dataset version it was trained on and its main number', async () => {
    await renderApp('/models', server());
    const table = await screen.findByRole('table');
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows[0]).toHaveTextContent('yolov8n');
    expect(rows[0]).toHaveTextContent('0.71');
    expect(within(rows[0]!).getByRole('link', { name: 'yolov8n' })).toHaveAttribute('href', '/models/train-a');
    expect(within(rows[0]!).getByRole('link', { name: 'street v2' })).toHaveAttribute('href', '/datasets/ds_1?version=dsv_2');
    expect(within(rows[0]!).getByRole('link', { name: 'Open' })).toHaveAttribute('href', '/models/train-a');
    expect(within(rows[0]!).getByRole('link', { name: 'Compare runs of yolov8n on street v2' })).toHaveAttribute('href', '/runs?kind=training&status=finished&dataset=ds_1&pick=train-a');
  });

  it('shows each model size in a readable unit, and a dash when the size is not known', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/models', () => [
      { runId: 'train-a', jobId: '1001', datasetId: 'ds_1', datasetName: 'street', versionId: 'dsv_2', versionName: 'v2', versionNumber: 2, modelId: 'yolov8n', startedAt: '2026-11-19T10:00:00+00:00', finishedAt: '2026-11-19T11:00:00+00:00', finalMetrics: { map50: 0.712 }, sizeBytes: 1572864 },
      { runId: 'train-b', jobId: '1002', datasetId: 'ds_2', datasetName: 'harbour', versionId: 'dsv_7', versionName: 'v1', versionNumber: 1, modelId: 'yolov8s', startedAt: '2026-11-01T10:00:00+00:00', finishedAt: null, finalMetrics: null, sizeBytes: null },
      { runId: 'train-c', jobId: '1003', datasetId: 'ds_3', datasetName: 'bridge', versionId: 'dsv_9', versionName: 'v1', versionNumber: 1, modelId: 'yolov8m', startedAt: '2026-10-01T10:00:00+00:00', finishedAt: '2026-10-02T10:00:00+00:00', finalMetrics: null },
    ]);
    await renderApp('/models', mock);
    const table = await screen.findByRole('table');
    const headers = within(table).getAllByRole('columnheader').map((header) => header.textContent);
    // The Size column sits right after Score.
    expect(headers[headers.indexOf('Size') - 1]).toBe('Score');
    // The cell is found by the position of the Size header, so a dash of another column cannot satisfy the test.
    const size = headers.indexOf('Size');
    const rows = within(table).getAllByRole('row').slice(1);
    const sizeCell = (row: HTMLElement) => row.children[size]!;
    expect(sizeCell(rows[0]!)).toHaveTextContent('1.5 MB');
    expect(sizeCell(rows[1]!)).toHaveTextContent('—');
    expect(sizeCell(rows[2]!)).toHaveTextContent('—');
  });

  it('shows each model\'s family by its contract label, a dash when unknown, and finds it by search', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/catalog/training-contract', () => contractFixture);
    mock.on('GET', '/api/v1/models', () => [
      { ...MODELS[0]!, family: 'ultralytics.detect' },
      { ...MODELS[1]!, family: null },
      { ...MODELS[0]!, runId: 'train-x', modelId: 'resnet18', family: 'timm.classify' },
      { ...MODELS[0]!, runId: 'train-y', modelId: 'other', family: 'gone.family' },
    ]);
    await renderApp('/models', mock);
    const table = await screen.findByRole('table');
    const headers = within(table).getAllByRole('columnheader').map((header) => header.textContent);
    const family = headers.indexOf('Family');
    expect(family).toBeGreaterThan(-1);
    const cells = () => within(table).getAllByRole('row').slice(1).map((row) => row.children[family]!.textContent);
    await vi.waitFor(() => expect(cells()).toEqual(['Object detection (YOLO)', '—', 'Image classification (timm)', 'gone.family']));
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search models' }), 'timm');
    expect(cells()).toEqual(['Image classification (timm)']);
  });

  it('reads the training worker\'s mAP50 key for a model score', async () => {
    const mock = server();
    mock.on('GET', '/api/v1/models', () => [
      { runId: 'train-c', jobId: '1001', datasetId: 'ds_1', datasetName: 'street', versionId: 'dsv_2', versionName: 'v2', versionNumber: 2, modelId: 'yolov8n', startedAt: '2026-11-19T10:00:00+00:00', finishedAt: '2026-11-19T11:00:00+00:00', finalMetrics: { val_mAP50: 0.62 } },
    ]);
    await renderApp('/models', mock);
    const row = (await screen.findAllByRole('row'))[1]!;
    expect(within(row).getByText('0.62')).toBeInTheDocument();
  });

  it('shows top-1 accuracy for a classifier and mAP50 for a detector, each named', async () => {
    const mock = server();
    mock.on('GET', '/api/v1/models', () => [
      { runId: 'train-a', jobId: '1001', datasetId: 'ds_1', datasetName: 'street', versionId: 'dsv_2', versionName: 'v2', versionNumber: 2, modelId: 'yolov8n', startedAt: '2026-11-19T10:00:00+00:00', finishedAt: '2026-11-19T11:00:00+00:00', finalMetrics: { map50: 0.712 } },
      { runId: 'train-k', jobId: '1002', datasetId: 'ds_1', datasetName: 'street', versionId: 'dsv_2', versionName: 'v2', versionNumber: 2, modelId: 'resnet18', startedAt: '2026-11-19T10:00:00+00:00', finishedAt: '2026-11-19T11:00:00+00:00', finalMetrics: { val_top1_accuracy: 0.92 } },
    ]);
    await renderApp('/models', mock);
    const rows = (await screen.findAllByRole('row')).slice(1);
    expect(within(rows[0]!).getByRole('cell', { name: /mAP50 0\.71/ })).toHaveTextContent('0.71');
    expect(within(rows[1]!).getByRole('cell', { name: /Top-1 accuracy 0\.92/ })).toHaveTextContent('0.92');
  });

  it('downloads the weights through a short link, asked for without a redirect', async () => {
    const mock = server();
    mock.on('GET', '/api/v1/training-runs/:id/artifacts/model', () => json({ url: 'https://files.example/best.pt' }));
    await renderApp('/models', mock);
    const row = (await screen.findAllByRole('row'))[1]!;
    await userEvent.click(within(row).getByRole('button', { name: 'Download' }));
    await screen.findByRole('table');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(mock.calls.some((c) => c.url.pathname.endsWith('/train-a/artifacts/model') && c.url.searchParams.get('redirect') === 'false')).toBe(true);
  });

  it('explains an empty library', async () => {
    const mock = server();
    mock.on('GET', '/api/v1/models', () => []);
    await renderApp('/models', mock);
    expect(await screen.findByText(/Train a model from a dataset to see it here/)).toBeInTheDocument();
  });
});
