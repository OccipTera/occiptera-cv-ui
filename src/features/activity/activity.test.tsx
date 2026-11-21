import { act, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { mockApi } from '@/test/mockApi.ts';
import { API_BASE, renderApp } from '@/test/renderApp.tsx';
import { createApi } from '@/shared/api/client.ts';
import { createQueryClient } from '@/app/queryClient.ts';
import { ServicesProvider } from '@/app/services.tsx';
import { noAuth } from '@/shared/api/auth.ts';
import { activityKey } from '@/features/jobs/activity.ts';
import { useActivityEffects } from './useActivityEffects.ts';

const entry = (over: Record<string, unknown> = {}) => ({
  runId: 'R1', jobId: '1002', kind: 'tracking', state: 'RUNNING', percent: 34, stage: null, queuePosition: null,
  finishedAt: null, error: null, ended: false, cancellable: false, ...over,
});

/** What is running now: the list is only what is running (what ended is a notification), and the tab title follows the run on the open job. */
describe('the running list', () => {
  it('lists each running piece of work with a badge and no percent or bar', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/me/activity', () => ({
      items: [
        entry({ runId: 'RUN', state: 'RUNNING', ended: false, percent: 40, jobName: 'Street cars' }),
        entry({ runId: 'WAIT', jobId: '1003', jobName: 'Harbour', state: 'QUEUED', ended: false, percent: 0, kind: 'training' }),
      ],
    }));
    await renderApp('/', mock);
    const running = await screen.findByRole('region', { name: 'Running now' });
    expect(within(running).getAllByRole('listitem')).toHaveLength(2);
    expect(within(running).getByText('Street cars')).toBeInTheDocument();
    expect(within(running).getByText('Harbour')).toBeInTheDocument();
    expect(within(running).queryByText('Nothing is running.')).toBeNull();
    // A badge says the state; the list is not a progress list.
    expect(within(running).getByText('Tracking')).toBeInTheDocument();
    expect(within(running).getByText('Training: waiting')).toBeInTheDocument();
    expect(within(running).queryByRole('progressbar')).toBeNull();
    expect(within(running).queryByText(/%$/)).toBeNull();
  });

  it('says nothing is running when the list is empty', async () => {
    await renderApp('/', mockApi());
    const running = await screen.findByRole('region', { name: 'Running now' });
    expect(within(running).getByText('Nothing is running.')).toBeInTheDocument();
  });

  it('names a running publish by its dataset and version, with a badge and no percent', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/me/activity', () => ({
      items: [entry({ runId: 'P1', kind: 'publish', state: 'PUBLISHING', percent: 50, datasetName: 'Street cars', versionName: 'v2', jobId: '1001', jobName: 'Street cars' })],
    }));
    await renderApp('/', mock);
    const running = await screen.findByRole('region', { name: 'Running now' });
    expect(within(running).getByText('Street cars v2 · Street cars')).toBeInTheDocument();
    expect(within(running).getByText('Publish')).toBeInTheDocument();
    // A publish is a short step: a badge, never a percent or a bar.
    expect(within(running).queryByRole('progressbar')).toBeNull();
    expect(within(running).queryByText(/%$/)).toBeNull();
  });
});

describe('the tab title', () => {
  it('follows the run on the open job and goes back when it ends', async () => {
    const base = document.title;
    const mock = mockApi();
    let items: unknown[] = [];
    mock.on('GET', '/api/v1/me/activity', () => ({ items }));
    const api = createApi({ baseUrl: API_BASE, fetch: mock.fetch as typeof fetch });
    const queryClient = createQueryClient();
    queryClient.setDefaultOptions({ queries: { retry: false, staleTime: 0 } });
    function Harness() {
      useActivityEffects('1002');
      return null;
    }
    render(
      <ServicesProvider services={{ api, config: { apiBaseUrl: API_BASE }, auth: noAuth, session: null }}>
        <QueryClientProvider client={queryClient}>
          <Harness />
        </QueryClientProvider>
      </ServicesProvider>,
    );
    await waitFor(() => expect(mock.callsTo('/api/v1/me/activity').length).toBeGreaterThan(0));
    expect(document.title).toBe(base);
    // The live stream says what is running changed: the list is read again (the key starts with ['activity']).
    items = [entry({ percent: 34 })];
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: activityKey });
    });
    await waitFor(() => expect(document.title).toBe('(34%) Tracking · Job 1002'));
    items = []; // the run ended: it is out of the running list (and a notification)
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: activityKey });
    });
    await waitFor(() => expect(document.title).toBe(base));
  });
});
