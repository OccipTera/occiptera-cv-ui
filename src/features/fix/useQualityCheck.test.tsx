import type { ReactNode } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createQueryClient } from '@/app/queryClient.ts';
import { ServicesProvider } from '@/app/services.tsx';
import { noAuth } from '@/shared/api/auth.ts';
import { createApi } from '@/shared/api/client.ts';
import { mockApi, json } from '@/test/mockApi.ts';
import { useToasts } from '@/shared/ui/toast.ts';
import { polling } from '@/features/runs/jobRuns.ts';
import { useQualityCheck } from './useQualityCheck.ts';

function mount() {
  const mock = mockApi();
  const api = createApi({ baseUrl: 'http://api.test', fetch: mock.fetch as typeof fetch });
  const queryClient = createQueryClient();
  queryClient.setDefaultOptions({ queries: { retry: false, staleTime: 0 } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <ServicesProvider services={{ api, config: { apiBaseUrl: 'http://api.test' }, auth: noAuth, session: null }}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </ServicesProvider>
  );
  return { mock, queryClient, wrapper };
}

/** The job's run list, in the shared run shape; tests write the old `progress` field, now `percent`. */
const checkRun = (over: Record<string, unknown> = {}) => ({
  runId: 'chk-1',
  jobId: '1001',
  kind: 'quality',
  state: 'QUEUED',
  stage: null,
  currentFrame: null,
  totalFrames: null,
  etaSeconds: null,
  queuePosition: null,
  queuedAt: null,
  startedAt: null,
  finishedAt: null,
  error: null,
  ended: false,
  cancellable: true,
  ...over,
  percent: over.percent ?? over.progress ?? 0,
});

beforeEach(() => {
  polling.ms = 20;
});
afterEach(() => {
  polling.ms = 5000;
  useToasts.setState({ toasts: [] });
});

describe('the quality check hook', () => {
  it('starts the check once, follows it to the end from the run list and reports the progress along the way', async () => {
    const { mock, wrapper } = mount();
    const runs: Array<Record<string, unknown>> = [];
    mock.on('POST', '/api/v1/jobs/:id/quality-checks', () => {
      runs.push(checkRun({ state: 'QUEUED' }));
      return json({ runId: 'chk-1', state: 'QUEUED', progress: 0 }, 202);
    });
    mock.on('GET', '/api/v1/jobs/:id/runs', () => ({ items: runs }));
    const { result } = renderHook(() => useQualityCheck('1001'), { wrapper });
    expect(result.current.checking).toBe(false);
    act(() => {
      result.current.run.mutate();
    });
    await waitFor(() => expect(result.current.checking).toBe(true));
    expect(result.current.progress).toBe(0); // the run just queued

    runs[0] = checkRun({ state: 'RUNNING', progress: 60 });
    await waitFor(() => expect(result.current.progress).toBe(60)); // the run list carries the progress
    expect(result.current.checking).toBe(true);

    runs[0] = checkRun({ state: 'COMPLETED', progress: 100, ended: true });
    await waitFor(() => expect(result.current.checking).toBe(false));
    expect(mock.callsTo('/api/v1/jobs/1001/quality-checks')).toHaveLength(1); // one start; the run list is followed, not polled per check
    expect(useToasts.getState().toasts).toEqual([
      expect.objectContaining({ tone: 'success', message: 'Quality check finished.' }),
    ]);
  });

  it('a check that ends in failure is reported as an error, not a success', async () => {
    const { mock, wrapper } = mount();
    const runs: Array<Record<string, unknown>> = [];
    mock.on('POST', '/api/v1/jobs/:id/quality-checks', () => {
      runs.push(checkRun({ runId: 'chk-2', state: 'QUEUED' }));
      return json({ runId: 'chk-2', state: 'QUEUED', progress: 0 }, 202);
    });
    mock.on('GET', '/api/v1/jobs/:id/runs', () => ({ items: runs }));
    const { result } = renderHook(() => useQualityCheck('1001'), { wrapper });
    act(() => {
      result.current.run.mutate();
    });
    await waitFor(() => expect(result.current.checking).toBe(true));
    runs[0] = checkRun({ runId: 'chk-2', state: 'FAILED', progress: 40, ended: true });
    await waitFor(() => expect(result.current.checking).toBe(false));
    expect(useToasts.getState().toasts).toEqual([
      expect.objectContaining({ tone: 'error', message: 'The quality check did not finish. Try again.' }),
    ]);
  });

  it('a failed start reports the server message and does not follow anything', async () => {
    const { mock, wrapper } = mount();
    mock.on('POST', '/api/v1/jobs/:id/quality-checks', () => json({ code: 'http.503', detail: 'The GPU worker is not available.' }, 503));
    const { result } = renderHook(() => useQualityCheck('1001'), { wrapper });
    act(() => {
      result.current.run.mutate();
    });
    await waitFor(() => expect(result.current.run.error).not.toBeNull());
    expect(result.current.run.error).toBeInstanceOf(Error);
    expect((result.current.run.error as Error).message).toBe('The GPU worker is not available.');
    expect(result.current.checking).toBe(false);
    expect(useToasts.getState().toasts).toEqual([
      expect.objectContaining({ tone: 'error', message: 'The GPU worker is not available.' }),
    ]);
  });

  it('a check that is running when the page opens shows as checking with its percent, no start needed', async () => {
    const { mock, wrapper } = mount();
    mock.on('GET', '/api/v1/jobs/:id/runs', () => ({ items: [checkRun({ state: 'RUNNING', progress: 60 })] }));
    const { result } = renderHook(() => useQualityCheck('1001'), { wrapper });
    await waitFor(() => expect(result.current.checking).toBe(true));
    expect(result.current.progress).toBe(60);
    expect(mock.callsTo('/api/v1/jobs/1001/quality-checks')).toHaveLength(0); // a reload does not start a new check
  });

  it('a check that already ended before the page opened is not toasted again', async () => {
    const { mock, wrapper } = mount();
    mock.on('GET', '/api/v1/jobs/:id/runs', () => ({ items: [checkRun({ state: 'COMPLETED', progress: 100, ended: true })] }));
    const { result } = renderHook(() => useQualityCheck('1001'), { wrapper });
    await waitFor(() => expect(result.current.checking).toBe(false));
    expect(useToasts.getState().toasts).toEqual([]);
  });
});
