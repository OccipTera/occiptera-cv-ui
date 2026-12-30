import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '@/app/queryClient.ts';
import { ServicesProvider } from '@/app/services.tsx';
import { setUserStreamLive } from '@/features/realtime/streamState.ts';
import { noAuth } from '@/shared/api/auth.ts';
import { createApi } from '@/shared/api/client.ts';
import { json, mockApi } from '@/test/mockApi.ts';
import {
  predictionKeys,
  predictionOptions,
  predictionPolling,
  predictionsOptions,
  readPredictionDocument,
  savePredictionFile,
  useDeletePrediction,
  useStartImagePrediction,
  useStartPrediction,
  useStopPrediction,
} from './queries.ts';

function mount() {
  const mock = mockApi();
  const api = createApi({ baseUrl: 'http://api.test', fetch: mock.fetch as typeof fetch });
  const queryClient = createQueryClient();
  queryClient.setDefaultOptions({ queries: { retry: false, staleTime: 0 } });
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(ServicesProvider, {
      services: { api, config: { apiBaseUrl: 'http://api.test' }, auth: noAuth, session: null },
      children: createElement(QueryClientProvider, { client: queryClient }, children),
    });
  return { mock, api, queryClient, wrapper };
}

afterEach(() => {
  predictionPolling.ms = 2000;
  setUserStreamLive(false);
  vi.restoreAllMocks();
});

const goodDoc = () => ({
  type: 'prediction',
  version: 1,
  predictionId: 'pr_0123456789abcdef',
  task: 'detect',
  source: 'image',
  classes: ['cat'],
  width: 64,
  height: 48,
  frames: { total: 1, covered: 1, stride: 1 },
  settings: { minConfidence: 0.05, iou: 0.7, maxDetections: 100, imageSize: 640 },
  items: [{ frame: 0, detections: [{ classId: 0, confidence: 0.9, box: [0.1, 0.1, 0.5, 0.5] }] }],
});

describe('the document reader', () => {
  it('reads a document that fits and refuses one that does not', () => {
    expect(readPredictionDocument(goodDoc())?.items).toHaveLength(1);
    expect(readPredictionDocument({ ...goodDoc(), type: 'evaluation' })).toBeNull();
    expect(readPredictionDocument({ ...goodDoc(), version: 2 })).toBeNull();
    expect(readPredictionDocument({ ...goodDoc(), frames: undefined })).toBeNull();
  });
});

describe('the image start', () => {
  it('refuses a picture over 10 MB or of another type before sending anything', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 202 }));
    const { wrapper } = mount();
    const { result } = renderHook(() => useStartImagePrediction('run-a'), { wrapper });
    await expect(result.current.mutateAsync(new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'big.jpg', { type: 'image/jpeg' }))).rejects.toThrow(
      'The picture is larger than 10 MB.',
    );
    await expect(result.current.mutateAsync(new File([new Uint8Array(4)], 'x.gif', { type: 'image/gif' }))).rejects.toThrow(
      'Choose a JPEG or PNG picture.',
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('ties the idempotency key to the picture: kept across a network error, new after success, new for another picture', async () => {
    const keys: Array<string | null> = [];
    let step = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      keys.push(new Headers(init?.headers).get('Idempotency-Key'));
      step += 1;
      if (step === 1) throw new TypeError('network');
      return new Response(JSON.stringify({ predictionId: 'pr_x', state: 'QUEUED' }), { status: 202 });
    });
    const { wrapper } = mount();
    const { result } = renderHook(() => useStartImagePrediction('run-a'), { wrapper });
    const fileA = new File([new Uint8Array(4)], 'aisle.jpg', { type: 'image/jpeg' });
    const fileB = new File([new Uint8Array(4)], 'bay.png', { type: 'image/png' });
    await expect(result.current.mutateAsync(fileA)).rejects.toThrow();
    await expect(result.current.mutateAsync(fileA)).resolves.toBeDefined();
    await expect(result.current.mutateAsync(fileA)).resolves.toBeDefined();
    await expect(result.current.mutateAsync(fileB)).resolves.toBeDefined();
    expect(keys).toHaveLength(4);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
    expect(keys[3]).not.toBe(keys[2]);
  });
});

describe('the video start', () => {
  it('keeps the idempotency key across a retry of one attempt', async () => {
    const { mock, wrapper } = mount();
    const keys: Array<string | null> = [];
    const bodies: unknown[] = [];
    let step = 0;
    mock.on('POST', '/api/v1/training-runs/:id/predictions', async (request) => {
      keys.push(request.headers.get('Idempotency-Key'));
      bodies.push(await request.json());
      step += 1;
      if (step === 1) throw new TypeError('network');
      return json({ predictionId: 'pr_x', state: 'QUEUED' }, 202);
    });
    const { result } = renderHook(() => useStartPrediction('run-a'), { wrapper });
    await expect(result.current.mutateAsync('1001')).rejects.toThrow();
    await expect(result.current.mutateAsync('1001')).resolves.toBeDefined();
    expect(keys).toHaveLength(2);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(bodies).toEqual([{ jobId: '1001' }, { jobId: '1001' }]);
  });

  it('surfaces the API message for a 409', async () => {
    const { mock, wrapper } = mount();
    mock.on('POST', '/api/v1/training-runs/:id/predictions', () => json({ code: 'prediction.active', detail: 'A try-out is already running.' }, 409));
    const { result } = renderHook(() => useStartPrediction('run-a'), { wrapper });
    await expect(result.current.mutateAsync('1001')).rejects.toThrow('A try-out is already running.');
  });

  it('ties the idempotency key to the job: a network error keeps it, another job gets a new one', async () => {
    const { mock, wrapper } = mount();
    const keys: Array<string | null> = [];
    const bodies: Array<{ jobId: string }> = [];
    let step = 0;
    mock.on('POST', '/api/v1/training-runs/:id/predictions', async (request) => {
      keys.push(request.headers.get('Idempotency-Key'));
      bodies.push(await request.json());
      step += 1;
      if (step === 1) throw new TypeError('network');
      return json({ predictionId: 'pr_x', state: 'QUEUED' }, 202);
    });
    const { result } = renderHook(() => useStartPrediction('run-a'), { wrapper });
    await expect(result.current.mutateAsync('1001')).rejects.toThrow();
    await expect(result.current.mutateAsync('1002')).resolves.toBeDefined();
    expect(keys).toHaveLength(2);
    expect(keys[1]).not.toBe(keys[0]);
    expect(bodies.map((body) => body.jobId)).toEqual(['1001', '1002']);
  });
});

describe('the download', () => {
  it('carries the format and the confidence, rounded to two decimals', async () => {
    const { mock, api } = mount();
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const asked: { url: URL | null } = { url: null };
    mock.on('GET', '/api/v1/training-runs/:id/predictions/:pid/download', (request) => {
      asked.url = new URL(request.url);
      return new Response(new Blob(['{}']), { status: 200 });
    });
    await savePredictionFile(api, 'run-a', 'pr_0123456789abcdef', 'coco', 0.256);
    expect(asked.url?.searchParams.get('format')).toBe('coco');
    expect(asked.url?.searchParams.get('confidence')).toBe('0.26');
  });
});

describe('the polling', () => {
  it('stops reading a prediction once it is completed', async () => {
    predictionPolling.ms = 30;
    const { mock, api, wrapper } = mount();
    let n = 0;
    mock.on('GET', '/api/v1/training-runs/:id/predictions/:pid', () => {
      n += 1;
      return n < 3 ? { predictionId: 'pr_x', state: 'RUNNING', percent: 50 } : { predictionId: 'pr_x', state: 'COMPLETED', percent: 100 };
    });
    const { result } = renderHook(() => useQuery(predictionOptions(api, 'run-a', 'pr_x')), { wrapper });
    await waitFor(() => expect(result.current.data?.state).toBe('COMPLETED'));
    const after = n;
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(n).toBe(after);
  });

  it('reads a single prediction on its own timer while the live stream is open', async () => {
    setUserStreamLive(true);
    predictionPolling.ms = 30;
    const { mock, api, wrapper } = mount();
    let n = 0;
    mock.on('GET', '/api/v1/training-runs/:id/predictions/:pid', () => {
      n += 1;
      return n < 3 ? { predictionId: 'pr_x', state: 'RUNNING', percent: 50 } : { predictionId: 'pr_x', state: 'COMPLETED', percent: 100 };
    });
    const { result } = renderHook(() => useQuery(predictionOptions(api, 'run-a', 'pr_x')), { wrapper });
    await waitFor(() => expect(result.current.data?.state).toBe('COMPLETED'), { timeout: 300 });
  });

  it('reads the prediction list on its own timer while the live stream is open', async () => {
    setUserStreamLive(true);
    predictionPolling.ms = 30;
    const { mock, api, wrapper } = mount();
    let n = 0;
    mock.on('GET', '/api/v1/training-runs/:id/predictions', () => {
      n += 1;
      return n < 3
        ? { runnable: true, reason: null, message: null, items: [{ predictionId: 'pr_x', state: 'RUNNING', percent: 50 }] }
        : { runnable: true, reason: null, message: null, items: [{ predictionId: 'pr_x', state: 'COMPLETED', percent: 100 }] };
    });
    const { result } = renderHook(() => useQuery(predictionsOptions(api, 'run-a')), { wrapper });
    await waitFor(() => expect(result.current.data?.items[0]?.state).toBe('COMPLETED'), { timeout: 300 });
  });
});

describe('the stop and delete', () => {
  it('uses the same DELETE route, invalidates the list and removes the one query', async () => {
    const { mock, api, queryClient, wrapper } = mount();
    mock.on('DELETE', '/api/v1/training-runs/:id/predictions/:pid', () => new Response(null, { status: 204 }));
    mock.on('GET', '/api/v1/training-runs/:id/predictions', () => ({ runnable: true, reason: null, message: null, items: [] }));
    const list = renderHook(() => useQuery(predictionsOptions(api, 'run-a')), { wrapper });
    await waitFor(() => expect(list.result.current.data).toBeDefined());
    const before = mock.callsTo('/api/v1/training-runs/run-a/predictions').length;
    queryClient.setQueryData(predictionKeys.one('run-a', 'pr_x'), { predictionId: 'pr_x', state: 'COMPLETED' });

    const del = renderHook(() => useDeletePrediction('run-a'), { wrapper });
    await del.result.current.mutateAsync('pr_x');
    await waitFor(() => expect(mock.callsTo('/api/v1/training-runs/run-a/predictions').length).toBe(before + 1));
    expect(queryClient.getQueryData(predictionKeys.one('run-a', 'pr_x'))).toBeUndefined();

    const stop = renderHook(() => useStopPrediction('run-a'), { wrapper });
    await stop.result.current.mutateAsync('pr_y');
    expect(mock.calls.filter((call) => call.method === 'DELETE')).toHaveLength(2);
    expect(mock.calls.filter((call) => call.method === 'DELETE').at(-1)?.url.pathname).toBe('/api/v1/training-runs/run-a/predictions/pr_y');
  });
});