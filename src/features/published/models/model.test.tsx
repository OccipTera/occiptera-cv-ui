import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import contractFixture from '@/test/fixtures/training-contract.json';
import { json, mockApi } from '@/test/mockApi.ts';
import { renderApp } from '@/test/renderApp.tsx';

// The plot is a lazy chunk; load it once up front so a loaded machine does not time the first test out.
beforeAll(() => import('@/shared/charts/ChartImpl.tsx'));

function model(over: Record<string, unknown> = {}) {
  return {
    runId: 'train-a', jobId: '1001', datasetId: 'ds_1', datasetName: 'Street', versionId: 'dsv_2', versionName: 'v2', versionNumber: 2,
    modelId: 'yolov8n', status: 'COMPLETED', settings: { modelId: 'yolov8n', epochs: 50, batchSize: 16, imageSize: 640 },
    startedAt: '2026-11-19T10:00:00+00:00', finishedAt: '2026-11-19T11:00:00+00:00', finalMetrics: { map50: 0.87, map5095: 0.61 }, hasWeights: true,
    ...over,
  };
}

function server(opts: { model?: Record<string, unknown>; epochs?: Array<Record<string, unknown>>; metrics?: Record<string, unknown> } = {}) {
  const mock = mockApi();
  mock.on('GET', '/api/v1/models/:id', () => opts.model ?? model());
  mock.on('GET', '/api/v1/catalog/training-contract', () => contractFixture);
  mock.on('GET', '/api/v1/training-runs/:id', () => ({
    runId: 'train-a', status: 'COMPLETED', modelPath: 'blob://training/train-a/models/best.pt',
    metrics: opts.metrics ?? { epochs: opts.epochs ?? [], finalMetrics: { map50: 0.87, map5095: 0.61 } },
  }));
  mock.on('GET', '/api/v1/training-runs/:id/artifacts/model', () => json({ url: 'https://blob.test/training/best.pt?sig=abc' }));
  return mock;
}

describe('the model page', () => {
  it('shows what the model was trained on, its settings and its preset', async () => {
    await renderApp('/models/train-a', server());
    expect(await screen.findByRole('heading', { name: 'yolov8n' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'You are here' })).toHaveTextContent('Models › yolov8n');
    const trained = screen.getByLabelText('Trained on');
    expect(within(trained).getByRole('link', { name: 'Street v2' })).toHaveAttribute('href', '/datasets/ds_1?version=dsv_2');
    // The kpis row is the first list named "Scores"; the panel's tiles are the second.
    const scores = (await screen.findAllByRole('list', { name: 'Scores' }))[0]!;
    expect(within(scores).getByText('mAP50')).toBeInTheDocument(); // the contract's first two score tiles lead the row
    expect(within(scores).getByText('mAP50-95')).toBeInTheDocument();
    expect(within(scores).queryByText('Preset')).not.toBeInTheDocument();
    expect(within(scores).getByText('50')).toBeInTheDocument(); // epochs
    expect(within(scores).getByText('16')).toBeInTheDocument(); // batch
    expect(within(scores).getByText('640 px')).toBeInTheDocument(); // image size
  });

  it('shows the best epoch\'s scores in the header', async () => {
    await renderApp('/models/train-a', server({ epochs: [{ epoch: 1, map50: 0.4, map5095: 0.2 }, { epoch: 2, map50: 0.91, map5095: 0.64 }] }));
    const scores = (await screen.findAllByRole('list', { name: 'Scores' }))[0]!;
    expect(await within(scores).findByText('0.91')).toBeInTheDocument();
    expect(within(scores).getByText('0.64')).toBeInTheDocument();
  });

  it('draws the results panel when the run has per-epoch results', async () => {
    await renderApp('/models/train-a', server({ epochs: [{ epoch: 1, trainBoxLoss: 1.2, valBoxLoss: 1.4, map5095: 0.1 }, { epoch: 2, trainBoxLoss: 0.9, valBoxLoss: 1.1, map5095: 0.25 }] }));
    expect(await screen.findByRole('img', { name: /^Loss\./ })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /^Accuracy \(mAP\)\./ })).toBeInTheDocument();
    // #151: each chart names its line.
    expect(screen.getByRole('button', { name: 'Training' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'mAP50-95' })).toBeInTheDocument();
  });

  it('shows the task of a segmentation run\'s family in the Run card, and its mask scores as the headline', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/models/:id', () => model());
    mock.on('GET', '/api/v1/catalog/training-contract', () => contractFixture);
    mock.on('GET', '/api/v1/training-runs/:id', () => ({ runId: 'train-a', status: 'COMPLETED', modelPath: null, metrics: { epochs: [{ epoch: 1, maskMap5095: 0.61, maskMap50: 0.87 }], finalMetrics: {}, family: 'ultralytics.segment', bestEpoch: 1 } }));
    await renderApp('/models/train-a', mock);
    const runCard = await screen.findByRole('region', { name: 'Run details' });
    expect(within(runCard).getByText('Task')).toBeInTheDocument();
    expect(within(runCard).getByText('Instance segmentation')).toBeInTheDocument();
    const scores = screen.getAllByRole('list', { name: 'Scores' })[0]!;
    expect(within(scores).getByText('0.61')).toBeInTheDocument();
  });

  it('shows no Task row for a detection run, so its page looks as it always did', async () => {
    await renderApp('/models/train-a', server());
    const runCard = await screen.findByRole('region', { name: 'Run details' });
    expect(within(runCard).queryByText('Task')).not.toBeInTheDocument();
  });

  it('shows no Task row when the run\'s family has no task', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/models/:id', () => model());
    mock.on('GET', '/api/v1/catalog/training-contract', () => ({ ...contractFixture, tasks: [], families: contractFixture.families.map((family) => ({ ...family, task: null })) }));
    mock.on('GET', '/api/v1/training-runs/:id', () => ({ runId: 'train-a', status: 'COMPLETED', modelPath: null, metrics: { epochs: [], finalMetrics: {} } }));
    await renderApp('/models/train-a', mock);
    await screen.findByRole('heading', { name: 'yolov8n' });
    expect(screen.queryByText('Task')).not.toBeInTheDocument();
  });

  it('keeps the not-built options in the More menu, under Coming soon, and none of them starts anything', async () => {
    await renderApp('/models/train-a', server());
    await userEvent.click(await screen.findByRole('button', { name: 'More things to do with this model' }));
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByText('Coming soon')).toBeInTheDocument();
    for (const name of ['Evaluate on another dataset', 'Test on a video', 'Auto-label new videos']) {
      expect(within(menu).getByRole('menuitem', { name })).toHaveAttribute('aria-disabled', 'true');
    }
  });

  it('downloads the weights through a short link, asked for without a redirect', async () => {
    const s = server();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    await renderApp('/models/train-a', s);
    await userEvent.click(await screen.findByRole('button', { name: 'Download weights' }));
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
    expect(s.calls.some((c) => c.url.pathname === '/api/v1/training-runs/train-a/artifacts/model' && c.url.searchParams.get('redirect') === 'false')).toBe(true);
  });

  it('does not offer a download when the weights are gone', async () => {
    await renderApp('/models/train-a', server({ model: model({ hasWeights: false }) }));
    expect(await screen.findByRole('button', { name: 'Download weights' })).toBeDisabled();
  });

  it('says so when the model is not there or not yours', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/models/:id', () => json({ code: 'model.not_found', detail: 'Model not found.' }, 404));
    await renderApp('/models/train-x', mock);
    expect(await screen.findByText('This model could not be opened.')).toBeInTheDocument();
  });
});
