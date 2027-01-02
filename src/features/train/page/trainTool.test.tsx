import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import contractFixture from '@/test/fixtures/training-contract.json';
import modelsFixture from '@/test/fixtures/training-models.json';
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
