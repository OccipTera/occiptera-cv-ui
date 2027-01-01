import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import contractFixture from '@/test/fixtures/training-contract.json';
import { exportsPolling } from '../queries.ts';
import { json, mockApi } from '@/test/mockApi.ts';
import { renderApp } from '@/test/renderApp.tsx';
import { parityText } from './ExportBox.tsx';

beforeAll(() => import('@/shared/charts/ChartImpl.tsx'));
afterEach(() => {
  exportsPolling.ms = 2500;
  vi.restoreAllMocks();
});

const SUM = '7b2e91d4a05c3f68e1d7b9420a6c5e83f4190b7d2c6a8e35d1f40b97a3c2e618';
const FORMAT = { format: 'onnx', label: 'ONNX', extension: '.onnx', help: 'FP32, fixed input size, raw outputs (no NMS).', machineOnly: false };
const exp = (over: Record<string, unknown> = {}) => ({
  exportId: 'mx_0123456789abcdef', format: 'onnx', state: 'QUEUED', percent: 0, stage: null, createdAt: '2026-12-20T10:00:00Z', placement: 'cloud',
  error: null, checksum: null, file: null, parity: null, downloadPath: null, ...over,
});
const READY = exp({
  state: 'COMPLETED', percent: 100, checksum: 'verified', downloadPath: '/api/v1/training-runs/train-a/exports/mx_0123456789abcdef/download',
  file: { name: 'yolo26n-train-a.onnx', size: 10695475, sha256: SUM },
  parity: { images: 8, source: 'stored', maxAbsDiff: 0.0004, rtol: 0.001, atol: 0.001 },
});

function pack(checksum = 'verified', warning?: string) {
  return {
    manifest: { family: 'ultralytics.detect' }, source: 'package', tier: 'free',
    weights: { file: 'weights/best.pt', format: 'ultralytics-pt', formatLabel: 'PyTorch weights', size: 5400000, sha256: SUM, recordedSha256: SUM, checksum },
    licence: { code: 'AGPL-3.0-only', weights: 'AGPL-3.0-only', commercialHostedUse: 'needs-agreement', obligations: [], texts: [], source: '', checkedOn: '2026-12-01', ...(warning ? { warning } : {}) },
    files: [{ name: 'model.json', size: 900 }, { name: 'licence/AGPL-3.0-only.txt', size: 34000 }],
  };
}

function setup(opts: { list?: () => unknown; formats?: unknown[]; checksum?: string; warning?: string; listStatus?: number } = {}) {
  const mock = mockApi();
  mock.on('GET', '/api/v1/models/:id', () => ({
    runId: 'train-a', jobId: '1001', datasetId: 'ds_1', datasetName: 'Street', versionId: 'dsv_2', versionName: 'v2', versionNumber: 2, modelId: 'yolov8n',
    status: 'COMPLETED', settings: { modelId: 'yolov8n', epochs: 50, batchSize: 16, imageSize: 640 }, startedAt: '2026-11-19T10:00:00+00:00',
    finishedAt: '2026-11-19T11:00:00+00:00', finalMetrics: {}, hasWeights: true,
  }));
  mock.on('GET', '/api/v1/catalog/training-contract', () => contractFixture);
  mock.on('GET', '/api/v1/training-runs/:id', () => ({ runId: 'train-a', status: 'COMPLETED', modelPath: null, metrics: { epochs: [], finalMetrics: {} } }));
  mock.on('GET', '/api/v1/training-runs/:id/package', () => pack(opts.checksum, opts.warning));
  mock.on('GET', '/api/v1/training-runs/:id/exports', () => (opts.listStatus ? json({ detail: 'x' }, opts.listStatus) : (opts.list?.() ?? { exports: [], formats: opts.formats ?? [FORMAT] })));
  return mock;
}
const box = async () => screen.findByRole('region', { name: 'Export' });

describe('the export box', () => {
  it('offers Export as ONNX and starts one export with an idempotency key', async () => {
    const user = userEvent.setup();
    const mock = setup();
    let key: string | null = null;
    let body: unknown;
    let started = false;
    mock.on('GET', '/api/v1/training-runs/:id/exports', () => ({ exports: started ? [exp()] : [], formats: [FORMAT] }));
    mock.on('POST', '/api/v1/training-runs/:id/exports', async (request) => {
      key = request.headers.get('Idempotency-Key');
      body = await request.json();
      started = true;
      return json(exp(), 202);
    });
    await renderApp('/models/train-a', mock);
    const b = await box();
    await user.click(await within(b).findByRole('button', { name: 'Export as ONNX' }));
    expect(await within(b).findByText('Waiting for a GPU worker')).toBeInTheDocument();
    expect(mock.calls.filter((c) => c.method === 'POST')).toHaveLength(1);
    expect(key).toMatch(/^[0-9a-f-]{36}$/);
    expect(body).toEqual({ format: 'onnx' });
    expect(within(b).getByRole('button', { name: 'Export as ONNX' })).toBeDisabled();
  });

  it('shows the help line, and the machine line for a machine-only format', async () => {
    await renderApp('/models/train-a', setup({ formats: [{ ...FORMAT, machineOnly: true }] }));
    const b = await box();
    expect(await within(b).findByText(/raw outputs \(no NMS\)\. Runs on one of your Windows machines with the connector\./)).toBeInTheDocument();
  });

  it('says a run on a machine waits for the machine, and shows the stage while running', async () => {
    await renderApp('/models/train-a', setup({ list: () => ({ exports: [exp({ placement: 'machine' })], formats: [FORMAT] }) }));
    expect(await within(await box()).findByText('Waiting for your machine')).toBeInTheDocument();
  });

  it('polls only while an export is active and stops when it is ready', async () => {
    exportsPolling.ms = 30;
    let n = 0;
    const mock = setup({ list: () => { n += 1; return { exports: [n < 3 ? exp({ state: 'RUNNING', stage: 'verifying', percent: 60 }) : READY], formats: [FORMAT] }; } });
    await renderApp('/models/train-a', mock);
    const b = await box();
    expect(await within(b).findByText('Checking predictions · 60%')).toBeInTheDocument();
    expect(await within(b).findByRole('button', { name: 'Download ONNX' })).toBeInTheDocument();
    const after = n;
    await new Promise((r) => setTimeout(r, 150));
    expect(n).toBe(after);
  });

  it('shows the file, a copyable checksum and the measured parity when ready', async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    await renderApp('/models/train-a', setup({ list: () => ({ exports: [READY], formats: [FORMAT] }) }));
    const b = await box();
    expect(await within(b).findByText('yolo26n-train-a.onnx')).toBeInTheDocument();
    expect(within(b).getByText(/10\.2 MB/)).toBeInTheDocument();
    expect(within(b).getByText(`SHA-256 ${SUM.slice(0, 16)}…`)).toHaveAttribute('title', SUM);
    expect(within(b).getByText('Matches the trained model on 8 sample images (largest difference 0.0004, allowed 0.001)')).toBeInTheDocument();
    await user.click(within(b).getByRole('button', { name: 'Copy the full checksum' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(SUM));
  });

  it('downloads through the signed link', async () => {
    const user = userEvent.setup();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const mock = setup({ list: () => ({ exports: [READY], formats: [FORMAT] }) });
    let redirect: string | null = null;
    mock.on('GET', '/api/v1/training-runs/:id/exports/:eid/download', (request) => {
      redirect = new URL(request.url).searchParams.get('redirect');
      return json({ url: 'https://blob.test/x.onnx?sig=1' });
    });
    await renderApp('/models/train-a', mock);
    await user.click(await within(await box()).findByRole('button', { name: 'Download ONNX' }));
    await waitFor(() => expect(click).toHaveBeenCalled());
    expect(redirect).toBe('false');
  });

  it('shows a failure reason as text with Export again and no download', async () => {
    const reason = "The ONNX model did not reproduce the trained model's predictions, so it is not offered.";
    await renderApp('/models/train-a', setup({ list: () => ({ exports: [exp({ state: 'FAILED', error: reason })], formats: [FORMAT] }) }));
    const b = await box();
    expect(await within(b).findByRole('alert')).toHaveTextContent(reason);
    expect(within(b).getByRole('button', { name: 'Export again' })).toBeEnabled();
    expect(within(b).queryByRole('button', { name: /Download/ })).not.toBeInTheDocument();
  });

  it('shows a cancelled export like a failed one, with its reason and Export again', async () => {
    await renderApp('/models/train-a', setup({ list: () => ({ exports: [exp({ state: 'CANCELLED', error: 'The export did not start in time. Try again.' })], formats: [FORMAT] }) }));
    const b = await box();
    expect(await within(b).findByRole('alert')).toHaveTextContent('The export did not start in time. Try again.');
    expect(within(b).getByRole('button', { name: 'Export again' })).toBeEnabled();
    expect(within(b).queryByRole('button', { name: /Download/ })).not.toBeInTheDocument();
  });

  it('shows the 409 texts for an unknown placement and too many exports inline', async () => {
    const user = userEvent.setup();
    const mock = setup();
    let detail = 'Where this run was trained could not be determined, so it cannot be exported.';
    mock.on('POST', '/api/v1/training-runs/:id/exports', () => json({ code: 'x', detail }, 409));
    await renderApp('/models/train-a', mock);
    const b = await box();
    await user.click(await within(b).findByRole('button', { name: 'Export as ONNX' }));
    expect(await within(b).findByRole('alert')).toHaveTextContent(detail);
    detail = 'This run already has too many exports.';
    await user.click(within(b).getByRole('button', { name: 'Export as ONNX' }));
    await waitFor(() => expect(within(b).getByRole('alert')).toHaveTextContent(detail));
  });

  it('shows the unavailable line and no button for a family without formats', async () => {
    await renderApp('/models/train-a', setup({ formats: [] }));
    const b = await box();
    expect(await within(b).findByText('This model family cannot be exported yet.')).toBeInTheDocument();
    expect(within(b).queryByRole('button')).not.toBeInTheDocument();
  });

  it('is hidden when the route answers 404', async () => {
    await renderApp('/models/train-a', setup({ listStatus: 404 }));
    await screen.findByRole('region', { name: 'Model file' });
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Export' })).not.toBeInTheDocument());
  });

  it('disables the button with the mismatch line when the weights changed', async () => {
    await renderApp('/models/train-a', setup({ checksum: 'mismatch' }));
    const b = await box();
    expect(await within(b).findByText(/The weights no longer match the checksum recorded at the end of training/)).toBeInTheDocument();
    expect(within(b).getByRole('button', { name: 'Export as ONNX' })).toBeDisabled();
  });

  it('shows the licence record\'s own warning with the licence text when the licence carries one', async () => {
    await renderApp('/models/train-a', setup({ warning: 'Pretrained on ImageNet: non-commercial research terms apply.' }));
    const b = await box();
    expect(await within(b).findByText(/Pretrained on ImageNet: non-commercial research terms apply\./)).toBeInTheDocument();
    expect(within(b).queryByText(/Converted from/)).not.toBeInTheDocument();
    expect(within(b).getByRole('button', { name: 'Licence text' })).toBeInTheDocument();
  });

  it('shows the API message for a 409 and the daily-limit text for a 429, inline', async () => {
    const user = userEvent.setup();
    const mock = setup();
    let status = 409;
    mock.on('POST', '/api/v1/training-runs/:id/exports', () => json({ code: 'x', detail: status === 409 ? 'An export is already running.' : 'limit' }, status));
    await renderApp('/models/train-a', mock);
    const b = await box();
    await user.click(await within(b).findByRole('button', { name: 'Export as ONNX' }));
    expect(await within(b).findByRole('alert')).toHaveTextContent('An export is already running.');
    status = 429;
    await user.click(within(b).getByRole('button', { name: 'Export as ONNX' }));
    await waitFor(() => expect(within(b).getByRole('alert')).toHaveTextContent('You have started the most exports allowed for today. Try again tomorrow.'));
  });
});

describe('the export box under failure', () => {
  it('keeps the box and keeps polling when a poll fails during an active export', async () => {
    exportsPolling.ms = 150;
    let n = 0;
    const mock = setup();
    mock.on('GET', '/api/v1/training-runs/:id/exports', () => {
      n += 1;
      if (n === 3) return json({ detail: 'down' }, 503);
      return { exports: [n < 5 ? exp({ state: 'RUNNING', stage: 'converting', percent: 30 }) : READY], formats: [FORMAT] };
    });
    await renderApp('/models/train-a', mock);
    const b = await box();
    expect(await within(b).findByRole('button', { name: 'Download ONNX' }, { timeout: 4000 })).toBeInTheDocument();
    expect(n).toBeGreaterThanOrEqual(5);
  });

  it('shows the 503 message inline', async () => {
    const user = userEvent.setup();
    const mock = setup();
    mock.on('POST', '/api/v1/training-runs/:id/exports', () => json({ code: 'x', detail: 'Try again in a moment.' }, 503));
    await renderApp('/models/train-a', mock);
    const b = await box();
    await user.click(await within(b).findByRole('button', { name: 'Export as ONNX' }));
    expect(await within(b).findByRole('alert')).toHaveTextContent('Try again in a moment.');
  });

  it('keeps the idempotency key after a network error and drops it after an API answer', async () => {
    const user = userEvent.setup();
    const mock = setup();
    const keys: Array<string | null> = [];
    let step = 0;
    mock.on('POST', '/api/v1/training-runs/:id/exports', (request) => {
      keys.push(request.headers.get('Idempotency-Key'));
      step += 1;
      if (step === 1) throw new TypeError('network');
      return json({ code: 'x', detail: 'An export is already running.' }, 409);
    });
    await renderApp('/models/train-a', mock);
    const b = await box();
    const button = await within(b).findByRole('button', { name: 'Export as ONNX' });
    await user.click(button);
    await waitFor(() => expect(keys).toHaveLength(1));
    await waitFor(() => expect(within(b).getByRole('button', { name: 'Export as ONNX' })).toBeEnabled());
    await user.click(within(b).getByRole('button', { name: 'Export as ONNX' }));
    await waitFor(() => expect(keys).toHaveLength(2));
    expect(keys[1]).toBe(keys[0]);
    await within(b).findByRole('alert');
    await user.click(within(b).getByRole('button', { name: 'Export as ONNX' }));
    await waitFor(() => expect(keys).toHaveLength(3));
    expect(keys[2]).not.toBe(keys[1]);
  });

  it('announces a copied checksum politely', async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    await renderApp('/models/train-a', setup({ list: () => ({ exports: [READY], formats: [FORMAT] }) }));
    const b = await box();
    await user.click(await within(b).findByRole('button', { name: 'Copy the full checksum' }));
    expect(await within(b).findByRole('status')).toHaveTextContent('Copied');
  });
});

describe('parityText', () => {
  const p = { images: 8, source: 'stored', maxAbsDiff: 0.03, rtol: 0.001, atol: 0.001 };
  it('states a difference that passed on the relative tolerance honestly', () => {
    expect(parityText(p, 'cloud')).toBe('Matches the trained model on 8 sample images (largest difference 0.03, allowed 0.001 plus 0.1% of each value)');
  });
  it('adds where a machine export was checked', () => {
    expect(parityText({ ...p, maxAbsDiff: 0.0004 }, 'machine')).toBe('Matches the trained model on 8 sample images (largest difference 0.0004, allowed 0.001), checked on your machine');
  });
});
