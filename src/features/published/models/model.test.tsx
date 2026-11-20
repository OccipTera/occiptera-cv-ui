import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { json, mockApi } from '@/test/mockApi.ts';
import { renderApp } from '@/test/renderApp.tsx';

function model(over: Record<string, unknown> = {}) {
  return {
    runId: 'train-a', jobId: '1001', datasetId: 'ds_1', datasetName: 'Street', versionId: 'dsv_2', versionName: 'v2', versionNumber: 2,
    modelId: 'yolov8n', status: 'COMPLETED', settings: { modelId: 'yolov8n', epochs: 50, batchSize: 16, imageSize: 640 },
    startedAt: '2026-11-19T10:00:00+00:00', finishedAt: '2026-11-19T11:00:00+00:00', finalMetrics: { map50: 0.87, map5095: 0.61 }, hasWeights: true,
    ...over,
  };
}

function server(opts: { model?: Record<string, unknown>; epochs?: Array<{ epoch: number; boxLoss: number | null; map5095: number | null }> } = {}) {
  const mock = mockApi();
  mock.on('GET', '/api/v1/models/:id', () => opts.model ?? model());
  mock.on('GET', '/api/v1/training-runs/:id', () => ({
    runId: 'train-a', status: 'COMPLETED', modelPath: 'blob://training/train-a/models/best.pt',
    metrics: { epochs: opts.epochs ?? [], finalMetrics: { map50: 0.87, map5095: 0.61 } },
  }));
  mock.on('GET', '/api/v1/training-runs/:id/artifacts/model', () => json({ url: 'https://blob.test/training/best.pt?sig=abc' }));
  return mock;
}

describe('the model page', () => {
  it('shows what the model was trained on, its settings and its score', async () => {
    await renderApp('/models/train-a', server());
    expect(await screen.findByRole('heading', { name: 'yolov8n' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'You are here' })).toHaveTextContent('Models › yolov8n');
    const trained = screen.getByLabelText('Trained on');
    expect(within(trained).getByRole('link', { name: 'Street v2' })).toHaveAttribute('href', '/datasets/ds_1?version=dsv_2');
    expect(within(trained).getByText('50 epochs')).toBeInTheDocument();
    expect(within(trained).getByText('Batch 16')).toBeInTheDocument();
    expect(within(trained).getByText('640 px')).toBeInTheDocument();
    const scores = screen.getByLabelText('Scores');
    expect(within(scores).getByText('0.87')).toBeInTheDocument();
  });

  it('draws the epoch chart when the run has per-epoch results', async () => {
    await renderApp('/models/train-a', server({ epochs: [{ epoch: 1, boxLoss: 1.2, map5095: 0.1 }, { epoch: 2, boxLoss: 0.9, map5095: 0.25 }] }));
    expect(await screen.findByRole('img', { name: /Box loss: 1\.2, 0\.9; mAP50-95: 0\.1, 0\.25/ })).toBeInTheDocument();
  });

  it('marks the not-built options as coming soon, with no links and a Start that cannot start', async () => {
    await renderApp('/models/train-a', server());
    const cards = await screen.findByRole('list', { name: 'Use this model' });
    const items = within(cards).getAllByRole('listitem');
    expect(items.map((li) => li.textContent)).toEqual([
      'Evaluate on another dataset Coming soonStart',
      'Test on a video Coming soonStart',
      'Auto-label new videos Coming soonStart',
    ]);
    for (const item of items) {
      expect(within(item).queryByRole('link')).toBeNull();
      expect(within(item).getByRole('button', { name: 'Start' })).toBeDisabled();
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
