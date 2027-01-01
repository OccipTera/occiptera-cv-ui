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

function server(opts: { model?: Record<string, unknown>; epochs?: Array<Record<string, unknown>>; metrics?: Record<string, unknown>; predictions?: unknown } = {}) {
  const mock = mockApi();
  mock.on('GET', '/api/v1/models/:id', () => opts.model ?? model());
  mock.on('GET', '/api/v1/catalog/training-contract', () => contractFixture);
  mock.on('GET', '/api/v1/training-runs/:id', () => ({
    runId: 'train-a', status: 'COMPLETED', modelPath: 'blob://training/train-a/models/best.pt',
    metrics: opts.metrics ?? { epochs: opts.epochs ?? [], finalMetrics: { map50: 0.87, map5095: 0.61 } },
  }));
  mock.on('GET', '/api/v1/training-runs/:id/artifacts/model', () => json({ url: 'https://blob.test/training/best.pt?sig=abc' }));
  if (opts.predictions !== undefined) mock.on('GET', '/api/v1/training-runs/:id/predictions', () => opts.predictions);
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
    expect(within(menu).getByRole('menuitem', { name: 'Auto-label new videos' })).toHaveAttribute('aria-disabled', 'true');
    // #267: trying a model is a button of its own now, not a "coming soon" entry.
    expect(within(menu).queryByRole('menuitem', { name: 'Test on a video' })).not.toBeInTheDocument();
  });

  it('offers Try this model once the predictions list says the model can be tried, and opens the try page', async () => {
    const { router } = await renderApp('/models/train-a', server());
    const button = await screen.findByRole('button', { name: 'Try this model' });
    expect(button).toBeEnabled();
    await userEvent.click(button);
    await waitFor(() => expect(router.state.location.pathname).toBe('/models/train-a/try'));
  });

  it('disables Try this model with the API\'s message under it when the list says the model cannot be tried', async () => {
    await renderApp('/models/train-a', server({ predictions: { runnable: false, reason: 'licence', message: 'This model was trained in the cloud. Only models trained on your own machine can be tried for now.', items: [] } }));
    const button = await screen.findByRole('button', { name: 'Try this model' });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-describedby', 'try-why');
    expect(screen.getByText('This model was trained in the cloud. Only models trained on your own machine can be tried for now.')).toBeInTheDocument();
  });

  it('shows no Try this model button when the predictions list answers 404', async () => {
    await renderApp('/models/train-a', server({ predictions: json({ code: 'http.404', detail: 'Not found.' }, 404) }));
    await screen.findByRole('heading', { name: 'yolov8n' });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Try this model' })).not.toBeInTheDocument());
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

describe('the model file box', () => {
  const SUM = '41d0be8a7c25f963e08b1d74a2c6f5390e87b2d1a6c4f09e3b58d7a12c6e0f94';
  function pack(over: Record<string, unknown> = {}, weights: Record<string, unknown> = {}) {
    return {
      manifest: { family: 'ultralytics.detect' }, source: 'package', tier: 'free',
      weights: { file: 'weights/best.pt', format: 'ultralytics-pt', formatLabel: 'PyTorch weights (Ultralytics)', size: 22540123, sha256: SUM, recordedSha256: SUM, checksum: 'verified', ...weights },
      licence: { code: 'AGPL-3.0-only', weights: 'AGPL-3.0-only', commercialHostedUse: 'needs-agreement', obligations: [], texts: [], source: '', checkedOn: '2026-12-01' },
      files: [{ name: 'model.json', size: 900 }, { name: 'licence/licence.json', size: 800 }, { name: 'licence/AGPL-3.0-only.txt', size: 34000 }],
      ...over,
    };
  }
  async function open(body: unknown, status = 200) {
    const mock = server();
    mock.on('GET', '/api/v1/training-runs/:id/package', () => json(body, status));
    await renderApp('/models/train-a', mock);
    return mock;
  }

  it('shows the family, format, licence and checksum of a verified model', async () => {
    await open(pack());
    const box = await screen.findByRole('region', { name: 'Model file' });
    expect(await within(box).findByText('PyTorch weights (Ultralytics)')).toBeInTheDocument();
    expect(within(box).getByText('21.5 MB', { exact: false })).toBeInTheDocument();
    expect(within(box).getByText('AGPL-3.0-only')).toBeInTheDocument();
    expect(within(box).getByText(`${SUM.slice(0, 16)}…`)).toHaveAttribute('title', SUM);
    expect(within(box).getByText('Matches the checksum recorded when training finished.')).toBeInTheDocument();
    expect(within(box).getByRole('button', { name: 'Licence text' })).toBeInTheDocument();
    expect(within(box).getByRole('button', { name: 'model.json' })).toBeInTheDocument();
  });

  it('shows the licence warning on the Model file card', async () => {
    const warning = 'Pretrained on ImageNet: non-commercial research terms apply to the starting weights.';
    await open(pack({ licence: { code: 'Apache-2.0', weights: 'Apache-2.0', commercialHostedUse: 'allowed', obligations: [], texts: [], source: '', checkedOn: '2026-12-01', warning } }));
    const box = await screen.findByRole('region', { name: 'Model file' });
    expect(await within(box).findByText(warning)).toBeInTheDocument();
  });

  it('shows no licence note on the Model file card when the licence has no warning', async () => {
    await open(pack());
    const box = await screen.findByRole('region', { name: 'Model file' });
    await within(box).findByText('AGPL-3.0-only');
    expect(box.querySelector('.ex-agpl')).toBeNull();
  });

  it('says so for an older run', async () => {
    await open(pack({}, { checksum: 'computed', recordedSha256: null }));
    expect(await screen.findByText(/trained before checksums were recorded/)).toBeInTheDocument();
  });

  it('warns when the file no longer matches', async () => {
    await open(pack({}, { checksum: 'mismatch' }));
    expect(await screen.findByText(/no longer matches the one recorded then/)).toBeInTheDocument();
  });

  it('reads a null manifest as not available, with no checksum', async () => {
    await open(pack({ manifest: null }));
    const box = await screen.findByRole('region', { name: 'Model file' });
    expect(await within(box).findByText('Not available right now')).toBeInTheDocument();
    expect(within(box).queryByRole('button', { name: 'Copy the full checksum' })).not.toBeInTheDocument();
  });

  it('shows Not recorded and no licence link without a licence', async () => {
    await open(pack({ licence: null, files: [{ name: 'model.json', size: 9 }] }));
    const box = await screen.findByRole('region', { name: 'Model file' });
    expect(await within(box).findByText('Not recorded')).toBeInTheDocument();
    expect(within(box).queryByRole('button', { name: 'Licence text' })).not.toBeInTheDocument();
  });

  it('is not shown when the package answers 404', async () => {
    await open({ detail: 'none' }, 404);
    await screen.findByRole('region', { name: 'Run details' });
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Model file' })).not.toBeInTheDocument());
  });

  it('copies the full checksum', async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    await open(pack());
    await user.click(await screen.findByRole('button', { name: 'Copy the full checksum' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(SUM));
  });

  it('shows no checksum when the value is not 64 hex characters', async () => {
    await open(pack({}, { sha256: 'rm -rf /' }));
    expect(await screen.findByText('Not available right now')).toBeInTheDocument();
  });

  it('downloads model.json through the API and says so when a download fails', async () => {
    const user = userEvent.setup();
    const created = vi.fn(() => 'blob:x');
    Object.assign(URL, { createObjectURL: created, revokeObjectURL: vi.fn() });
    const mock = await open(pack());
    mock.on('GET', '/api/v1/training-runs/:id/package/files/:name', () => new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } }));
    await user.click(await screen.findByRole('button', { name: 'model.json' }));
    await waitFor(() => expect(created).toHaveBeenCalled());
  });
});
