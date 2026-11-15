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
import { checkPolling, useQualityCheck } from './useQualityCheck.ts';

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

beforeEach(() => {
  checkPolling.ms = 10;
});
afterEach(() => {
  checkPolling.ms = 1500;
  useToasts.setState({ toasts: [] });
});

describe('the quality check hook', () => {
  it('starts the check once, follows it to the end and reports the progress along the way', async () => {
    const { mock, wrapper } = mount();
    let polls = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    mock.on('POST', '/api/v1/jobs/:id/quality-checks', () => json({ runId: 'chk-1', state: 'QUEUED', progress: 0 }, 202));
    mock.on('GET', '/api/v1/jobs/:id/quality-checks/:check', async () => {
      polls += 1;
      if (polls === 1) await gate; // hold the first answer, so the busy state is observable
      return polls < 3 ? { runId: 'chk-1', state: 'RUNNING', progress: polls === 1 ? 20 : 60 } : { runId: 'chk-1', state: 'COMPLETED', progress: 100 };
    });
    const { result } = renderHook(() => useQualityCheck('1001'), { wrapper });
    expect(result.current.checking).toBe(false);
    act(() => {
      result.current.run.mutate();
    });
    await waitFor(() => expect(result.current.checking).toBe(true));
    expect(result.current.progress).toBe(0); // nothing answered yet
    release();
    await waitFor(() => expect(result.current.checking).toBe(false));
    expect(result.current.progress).toBe(100);
    expect(mock.callsTo('/api/v1/jobs/1001/quality-checks')).toHaveLength(1); // one start, then only polls of the run
    expect(polls).toBe(3);
    expect(useToasts.getState().toasts).toEqual([
      expect.objectContaining({ tone: 'success', message: 'Quality check finished.' }),
    ]);
  });

  it('a check that ends in failure is reported as an error, not a success', async () => {
    const { mock, wrapper } = mount();
    mock.on('POST', '/api/v1/jobs/:id/quality-checks', () => json({ runId: 'chk-2', state: 'QUEUED', progress: 0 }, 202));
    mock.on('GET', '/api/v1/jobs/:id/quality-checks/:check', () => ({ runId: 'chk-2', state: 'FAILED', progress: 40 }));
    const { result } = renderHook(() => useQualityCheck('1001'), { wrapper });
    act(() => {
      result.current.run.mutate();
    });
    await waitFor(() => expect(result.current.checking).toBe(false));
    expect(useToasts.getState().toasts).toEqual([
      expect.objectContaining({ tone: 'error', message: 'The quality check did not finish. Try again.' }),
    ]);
  });

  it('a failed start reports the server message and does not start polling', async () => {
    const { mock, wrapper } = mount();
    mock.on('POST', '/api/v1/jobs/:id/quality-checks', () => json({ code: 'http.503', detail: 'The GPU worker is not available.' }, 503));
    let polls = 0;
    mock.on('GET', '/api/v1/jobs/:id/quality-checks/:check', () => {
      polls += 1;
      return { runId: 'chk-3', state: 'RUNNING', progress: 10 };
    });
    const { result } = renderHook(() => useQualityCheck('1001'), { wrapper });
    act(() => {
      result.current.run.mutate();
    });
    await waitFor(() => expect(result.current.run.error).not.toBeNull());
    expect(result.current.run.error).toBeInstanceOf(Error);
    expect((result.current.run.error as Error).message).toBe('The GPU worker is not available.');
    expect(polls).toBe(0);
    expect(useToasts.getState().toasts).toEqual([
      expect.objectContaining({ tone: 'error', message: 'The GPU worker is not available.' }),
    ]);
  });

  it('leaving the page stops the following, and the check can be started again', async () => {
    const { mock, wrapper } = mount();
    let polls = 0;
    mock.on('POST', '/api/v1/jobs/:id/quality-checks', () => json({ runId: 'chk-4', state: 'QUEUED', progress: 0 }, 202));
    mock.on('GET', '/api/v1/jobs/:id/quality-checks/:check', () => {
      polls += 1;
      return { runId: 'chk-4', state: 'RUNNING', progress: 10 };
    });
    const first = renderHook(() => useQualityCheck('1001'), { wrapper });
    act(() => {
      first.result.current.run.mutate();
    });
    await waitFor(() => expect(first.result.current.checking).toBe(true));
    first.unmount(); // leaving the page
    const atUnmount = polls;
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(polls).toBe(atUnmount); // no more polls after the unmount

    const second = renderHook(() => useQualityCheck('1001'), { wrapper });
    act(() => {
      second.result.current.run.mutate();
    });
    await waitFor(() => expect(second.result.current.checking).toBe(true));
    expect(mock.callsTo('/api/v1/jobs/1001/quality-checks')).toHaveLength(2); // a fresh start, not a resume
    second.unmount();
  });
});
