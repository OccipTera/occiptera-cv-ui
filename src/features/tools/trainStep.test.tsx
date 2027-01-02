import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import contractFixture from '@/test/fixtures/training-contract.json';
import modelsFixture from '@/test/fixtures/training-models.json';
import { json, mockApi, type MockApi } from '@/test/mockApi.ts';
import { renderApp } from '@/test/renderApp.tsx';

/** One dataset as the library list carries it. */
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
    newestVersion: { versionId: 'dsv_1', jobId: '1003', datasetId: 'ds_1', number: 1, name: 'v1', notes: '', createdAt: '2026-12-20T00:00:00Z', source: 'draft', state: 'ready', error: null, frameCount: 492, classCounts: { car: 400 }, split: { train: 400, val: 92 }, sizeBytes: 1572864 },
    ...over,
  };
}

/** The version the dataset's newest one is, as the versions list carries it. */
const version = { versionId: 'dsv_1', jobId: '1003', datasetId: 'ds_1', number: 1, name: 'v1', notes: '', createdAt: '2026-12-20T00:00:00Z', source: 'draft', state: 'ready', error: null, frameCount: 492, classCounts: { car: 400 }, split: { train: 400, val: 92 }, sizeBytes: 1572864 };

function server(datasets: Array<Record<string, unknown>> = [dataset()]): MockApi {
  const mock = mockApi();
  mock.on('GET', '/api/v1/datasets', () => ({ items: datasets }));
  mock.on('GET', '/api/v1/datasets/:datasetId', (_request, params) => datasets.find((d) => d.datasetId === params.datasetId) ?? json({ code: 'http.404', detail: 'not found' }, 404));
  mock.on('GET', '/api/v1/datasets/:datasetId/versions', () => ({ items: [version] }));
  mock.on('GET', '/api/v1/datasets/:datasetId/versions/:versionId', () => version);
  mock.on('GET', '/api/v1/datasets/:datasetId/versions/:versionId/outputs', () => ({ items: [] }));
  mock.on('GET', '/api/v1/catalog/training-contract', () => contractFixture);
  mock.on('GET', '/api/v1/catalog/training-models', () => modelsFixture);
  return mock;
}

/** The scrolling area that holds the page, so the side panel's own dataset lines do not match. */
const slot = () => document.querySelector('.view-slot') as HTMLElement;
const readyRows = () => within(slot()).getAllByRole('link', { name: /images,/ });

describe('the Train tool page, chooser', () => {
  it('lists each dataset with its fact line and version; the not-ready one is shown but not a link', async () => {
    await renderApp('/tools/train', server([
      dataset(),
      dataset({ datasetId: 'ds_2', name: 'test_with_multi', sourceVideo: null, frameCount: 419, classCounts: { car: 250 }, newestVersion: { versionId: 'dsv_2', name: 'v1', state: 'ready' } }),
      dataset({ datasetId: 'ds_3', name: 'processing_data', frameCount: 100, classCounts: { car: 50 }, newestVersion: { versionId: 'dsv_3', name: 'v1', state: 'processing' } }),
    ]));
    // The header carries the trail and the title.
    expect(screen.getByRole('heading', { level: 1, name: 'Train a model' })).toBeInTheDocument();
    expect(document.querySelector('.app-header-trail')).toHaveTextContent('Tools');
    // Two ready rows are links to the Train page with the dataset and version; the processing one is not a link and says why.
    await waitFor(() => expect(readyRows()).toHaveLength(2));
    expect(readyRows()[0]).toHaveAttribute('href', '/tools/train?dataset=ds_1&version=dsv_1');
    expect(within(slot()).getByText('Not ready: processing')).toBeInTheDocument();
    // The fact line reads "<n> images, <k> classes, from <video>", and drops "from" with no video.
    expect(within(slot()).getByText('492 images, 2 classes, from witcher.mp4')).toBeInTheDocument();
    expect(within(slot()).getByText('419 images, 1 class')).toBeInTheDocument();
  });

  it('search narrows the list by name and by source video', async () => {
    await renderApp('/tools/train', server([
      dataset(),
      dataset({ datasetId: 'ds_2', name: 'test_with_multi', sourceVideo: 'acceptance.mp4', frameCount: 419, classCounts: { car: 250 } }),
    ]));
    await waitFor(() => expect(readyRows()).toHaveLength(2));
    const search = screen.getByRole('searchbox', { name: 'Search datasets' });
    await userEvent.type(search, 'acceptance');
    await waitFor(() => expect(readyRows()).toHaveLength(1));
    expect(within(slot()).getByText('test_with_multi')).toBeInTheDocument();
    await userEvent.clear(search);
    await userEvent.type(search, 'witcher');
    await waitFor(() => expect(readyRows()).toHaveLength(1));
    expect(within(slot()).getByText('segment_sample_DATA')).toBeInTheDocument();
  });

  it('choosing a ready row opens the Train page for that dataset version', async () => {
    const view = await renderApp('/tools/train', server([dataset()]));
    await waitFor(() => expect(readyRows()).toHaveLength(1));
    await userEvent.click(readyRows()[0]!);
    await waitFor(() => expect(view.router.state.location.searchStr).toBe('?dataset=ds_1&version=dsv_1'));
    // The page now shows the dataset card for it.
    expect(await within(slot()).findByRole('heading', { level: 2, name: 'segment_sample_DATA' })).toBeInTheDocument();
  });

  it('Enter on a focused ready row opens it', async () => {
    const view = await renderApp('/tools/train', server([dataset()]));
    await waitFor(() => expect(readyRows()).toHaveLength(1));
    readyRows()[0]!.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(view.router.state.location.searchStr).toBe('?dataset=ds_1&version=dsv_1'));
  });

  it('an empty list says to publish a job and offers Open Jobs', async () => {
    await renderApp('/tools/train', server([]));
    expect(await within(slot()).findByText('Publish a job to make your first dataset.')).toBeInTheDocument();
    expect(within(slot()).getByRole('link', { name: 'Open Jobs' })).toHaveAttribute('href', '/jobs?status=all&q=');
  });

  it('a failing list shows the message with Retry, and Retry brings the rows back', async () => {
    let fail = true;
    const mock = mockApi();
    mock.on('GET', '/api/v1/datasets', () => (fail ? json({ code: 'http.500', detail: 'boom' }, 500) : { items: [dataset()] }));
    await renderApp('/tools/train', mock);
    const message = await within(slot()).findByText('The datasets could not be loaded.');
    expect(message.closest('[role="alert"]')).not.toBeNull();
    fail = false;
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(readyRows()).toHaveLength(1));
  });

  it('shows the loading skeleton while the list is pending', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/datasets', () => new Promise(() => undefined));
    await renderApp('/tools/train', mock);
    expect(screen.getByRole('status', { name: 'Loading datasets' })).toBeInTheDocument();
  });

  it('shows the first sample as a thumbnail and the health word at the right when the dataset carries them', async () => {
    await renderApp(
      '/tools/train',
      server([
        dataset({ samples: [{ frame: 1, jobId: '1003', previewUrl: '/api/v1/jobs/1003/thumbnail', boxes: [], findings: [], split: 'train' }], health: { state: 'ready', warnings: 2 } }),
        dataset({ datasetId: 'ds_2', name: 'no-sample', samples: [], health: null, newestVersion: { versionId: 'dsv_2', jobId: '1005', datasetId: 'ds_2', number: 1, name: 'v1', notes: '', createdAt: '2026-12-20T00:00:00Z', source: 'draft', state: 'ready', error: null, frameCount: 419, classCounts: { car: 250 }, split: null, sizeBytes: 0 } }),
      ]),
    );
    await waitFor(() => expect(readyRows()).toHaveLength(2));
    // The row with a sample shows its picture; the row without keeps the neutral placeholder.
    expect(document.querySelectorAll('.train-ds-pic img')).toHaveLength(1);
    expect(document.querySelectorAll('.train-ds-pic svg')).toHaveLength(1);
    // The health word uses the library's wording; a dataset without health keeps its version at the right.
    expect(within(slot()).getByText('2 warnings')).toBeInTheDocument();
    expect(within(slot()).getByText('v1')).toBeInTheDocument();
  });
});
