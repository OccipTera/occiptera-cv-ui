import { act, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { json, mockApi } from '@/test/mockApi.ts';
import { renderApp, workspace } from '@/test/renderApp.tsx';
import { useToasts } from '@/shared/ui/toast.ts';
import { createApi } from '@/shared/api/client.ts';
import { versionsOptions } from '@/features/publish/versions.ts';
import { workspaceOptions } from '@/features/jobs/queries.ts';
import { libraryDatasetsOptions } from '@/features/library/queries.ts';
import { awaySummary, groupActivity, openTarget, tabTitle } from './model.ts';
import { readNotifyPreference, writeNotifyPreference } from './notifyPreference.ts';

const entry = (over: Record<string, unknown> = {}) => ({
  runId: 'R1', jobId: '1002', kind: 'tracking', state: 'COMPLETED', percent: 100, stage: null, queuePosition: null,
  finishedAt: '2026-11-19T09:00:00+00:00', error: null, ended: true, cancellable: false, ...over,
});

const SEEN = '2026-11-19T08:00:00+00:00';

function server(data: { items?: unknown[]; recent?: unknown[]; activitySeenAt?: string | null } = {}) {
  const mock = mockApi();
  let seen = data.activitySeenAt ?? null;
  const marks: number[] = [];
  mock.on('GET', '/api/v1/me/activity', () => ({ items: data.items ?? [], recent: data.recent ?? [], activitySeenAt: seen }));
  mock.on('POST', '/api/v1/me/activity/seen', () => {
    marks.push(Date.now());
    seen = '2026-11-19T12:00:00+00:00';
    return { items: [], recent: [], activitySeenAt: seen };
  });
  mock.on('GET', '/api/v1/jobs/:id', () => workspace());
  return { mock, marks };
}

afterEach(() => useToasts.setState({ toasts: [] }));

describe('grouping', () => {
  it('splits recent work at the time the person last looked', () => {
    const groups = groupActivity({
      items: [entry({ runId: 'RUN', state: 'RUNNING', ended: false })],
      recent: [entry({ runId: 'NEW', finishedAt: '2026-11-19T09:00:00+00:00' }), entry({ runId: 'OLD', finishedAt: '2026-11-19T07:00:00+00:00' })],
      activitySeenAt: SEEN,
    } as never);
    expect(groups.running.map((e) => e.runId)).toEqual(['RUN']);
    expect(groups.away.map((e) => e.runId)).toEqual(['NEW']);
    expect(groups.earlier.map((e) => e.runId)).toEqual(['OLD']);
  });

  it('treats everything recent as new when the person never looked', () => {
    expect(groupActivity({ items: [], recent: [entry()], activitySeenAt: null } as never).away).toHaveLength(1);
  });

  it('summarises what finished and what failed, counting a stopped run as neither', () => {
    const list = [entry(), entry({ runId: 'b' }), entry({ runId: 'c', state: 'FAILED' }), entry({ runId: 'd', state: 'CANCELLED' })];
    expect(awaySummary(list as never)).toBe('2 finished, 1 failed');
    expect(awaySummary([entry({ state: 'FAILED' })] as never)).toBe('1 failed');
    expect(awaySummary([])).toBe('');
  });

  it('puts the percent of the run on the open job in the tab title, and nothing for other jobs', () => {
    const running = [entry({ runId: 'x', state: 'RUNNING', ended: false, percent: 34 })] as never;
    expect(tabTitle('Foundry', 'Job#1002', running, '1002')).toBe('(34%) Tracking · Job#1002');
    expect(tabTitle('Foundry', 'Job#7', running, '7')).toBe('Foundry');
    expect(tabTitle('Foundry', '', running, null)).toBe('Foundry');
  });

  it('names a running publish in the tab title without a percent', () => {
    const running = [entry({ runId: 'p', kind: 'publish', state: 'PUBLISHING', ended: false, percent: 50 })] as never;
    expect(tabTitle('Foundry', 'Job#1002', running, '1002')).toBe('Publish · Job#1002');
    expect(tabTitle('Foundry', 'Job#7', running, '7')).toBe('Foundry');
  });

  it('sends a finished publish to its dataset and anything else to Review', () => {
    expect(openTarget({ kind: 'publish', state: 'COMPLETED', runId: 'p', datasetId: 'ds_1', versionId: 'dsv_2' })).toEqual({ to: 'dataset', datasetId: 'ds_1', versionId: 'dsv_2' });
    expect(openTarget({ kind: 'publish', state: 'PUBLISHING', runId: 'p', datasetId: 'ds_1', versionId: 'dsv_2' })).toEqual({ to: 'review' });
    expect(openTarget({ kind: 'publish', state: 'QUEUED', runId: 'p', datasetId: null, versionId: null })).toEqual({ to: 'review' });
    expect(openTarget({ kind: 'publish', state: 'FAILED', runId: 'p', datasetId: 'ds_1', versionId: 'dsv_2' })).toEqual({ to: 'review' });
  });
});

describe('the Activity center', () => {
  it('is in the sidebar even when nothing is running', async () => {
    await renderApp('/', server().mock);
    expect(await screen.findByRole('button', { name: /^Activity/ })).toBeInTheDocument();
  });

  it('shows the running count and lists running work with one progress bar and Stop', async () => {
    const s = server({ items: [entry({ runId: 'RUN', state: 'RUNNING', ended: false, cancellable: true, percent: 40, stage: 'tracking' })] });
    s.mock.on('POST', '/api/v1/jobs/:id/tracking-runs/:rid/cancel', () => json({}, 202));
    await renderApp('/', s.mock);
    const trigger = await screen.findByRole('button', { name: 'Activity' });
    await waitFor(() => expect(trigger).toHaveTextContent('1 running'));
    await userEvent.click(trigger);
    const panel = await screen.findByRole('region', { name: 'Activity' });
    expect(within(panel).getByRole('region', { name: 'Running' })).toBeInTheDocument();
    expect(within(panel).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '40');
    await userEvent.click(within(panel).getByRole('button', { name: 'Stop' }));
    await waitFor(() => expect(s.mock.calls.some((c) => c.method === 'POST' && c.url.pathname === '/api/v1/jobs/1002/tracking-runs/RUN/cancel')).toBe(true));
  });

  it('groups what ended while away and what ended earlier, with the reason a run failed', async () => {
    const s = server({
      recent: [
        entry({ runId: 'A', kind: 'training', state: 'FAILED', datasetId: 'ds_1', versionId: 'dsv_1', error: 'Out of memory.', finishedAt: '2026-11-19T10:00:00+00:00' }),
        entry({ runId: 'B', finishedAt: '2026-11-18T10:00:00+00:00' }),
      ],
      activitySeenAt: SEEN,
    });
    await renderApp('/', s.mock);
    await userEvent.click(await screen.findByRole('button', { name: /^Activity/ }));
    const away = await screen.findByRole('region', { name: 'While you were away' });
    expect(away).toHaveTextContent('Training');
    expect(away).toHaveTextContent('Failed');
    expect(away).toHaveTextContent('Out of memory.');
    expect(within(away).getByRole('link', { name: 'Open' })).toHaveAttribute('href', '/datasets/ds_1/dsv_1/train');
    expect(within(away).getByRole('link', { name: 'Show log' })).toHaveAttribute('href', '/jobs/1002/track');
    expect(within(screen.getByRole('region', { name: 'Earlier' })).getByRole('link', { name: 'Open' })).toHaveAttribute('href', '/jobs/1002/track');
  });

  it('shows a dot for results nobody has seen, and opening the panel records that they were seen', async () => {
    const s = server({ recent: [entry()], activitySeenAt: SEEN });
    await renderApp('/', s.mock);
    const trigger = await screen.findByRole('button', { name: 'Activity' });
    await waitFor(() => expect(trigger).toHaveTextContent('(new results)'));
    expect(trigger.querySelector('.activity-unseen')).not.toBeNull();
    await userEvent.click(trigger);
    await waitFor(() => expect(s.marks).toHaveLength(1));
    await waitFor(() => expect(screen.getByRole('button', { name: /^Activity/ }).querySelector('.activity-unseen')).toBeNull());
  });

  it('says nothing on arrival: the unseen dot on the Activity button is the message now', async () => {
    const s = server({ recent: [entry(), entry({ runId: 'b', state: 'FAILED' })], activitySeenAt: SEEN });
    await renderApp('/', s.mock);
    const trigger = await screen.findByRole('button', { name: 'Activity' });
    await waitFor(() => expect(trigger.querySelector('.activity-unseen')).not.toBeNull());
    expect(useToasts.getState().toasts.some((t) => t.message.includes('While you were away'))).toBe(false);
  });

  it('shows a publishing and a queued publish with a badge and no progress bar, named by dataset and version', async () => {
    const s = server({
      items: [
        entry({ runId: 'P1', kind: 'publish', state: 'PUBLISHING', ended: false, percent: 50, datasetName: 'Street cars', versionName: 'v2', jobId: '1001', jobName: 'Street cars' }),
        entry({ runId: 'P2', kind: 'publish', state: 'QUEUED', ended: false, percent: 0, datasetName: 'Street cars', versionName: 'v3', jobId: '1001', jobName: 'Street cars' }),
      ],
    });
    await renderApp('/', s.mock);
    await userEvent.click(await screen.findByRole('button', { name: 'Activity' }));
    const panel = await screen.findByRole('region', { name: 'Activity' });
    const running = within(panel).getByRole('region', { name: 'Running' });
    expect(within(running).getByText('Publish Street cars v2 · Street cars')).toBeInTheDocument();
    expect(within(running).getByText('Publish Street cars v3 · Street cars')).toBeInTheDocument();
    // A badge says the state; a publish never gets a progress bar.
    expect(within(running).getByText('Publishing')).toBeInTheDocument();
    expect(within(running).getByText('Queued')).toBeInTheDocument();
    expect(within(running).queryByRole('progressbar')).toBeNull();
    // Neither is finished: both "Open" links go to Review with the dialog open.
    const opens = within(running).getAllByRole('link', { name: 'Open' });
    expect(opens).toHaveLength(2);
    for (const link of opens) expect(link).toHaveAttribute('href', '/jobs/1001/review?publish=true');
  });

  it('sends the "Open" of a finished publish to its dataset version', async () => {
    const s = server({
      recent: [entry({ runId: 'P1', kind: 'publish', state: 'COMPLETED', datasetId: 'ds_1', versionId: 'dsv_2', datasetName: 'Street cars', versionName: 'v2', jobId: '1001', jobName: 'Street cars', finishedAt: '2026-11-19T10:00:00+00:00' })],
      activitySeenAt: SEEN,
    });
    await renderApp('/', s.mock);
    await userEvent.click(await screen.findByRole('button', { name: 'Activity' }));
    const away = await screen.findByRole('region', { name: 'While you were away' });
    expect(within(away).getByText('Publish Street cars v2 · Street cars')).toBeInTheDocument();
    expect(within(away).getByRole('link', { name: 'Open' })).toHaveAttribute('href', '/datasets/ds_1?version=dsv_2');
  });

  it('closes with Escape', async () => {
    await renderApp('/', server().mock);
    await userEvent.click(await screen.findByRole('button', { name: /^Activity/ }));
    await screen.findByRole('region', { name: 'Activity' });
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('region', { name: 'Activity' })).toBeNull();
  });

  it('refetches the versions, the workspace and the dataset lists when a publish ends', async () => {
    const mock = mockApi();
    let recent: unknown[] = [];
    mock.on('GET', '/api/v1/me/activity', () => ({ items: [], recent, activitySeenAt: SEEN }));
    mock.on('GET', '/api/v1/jobs/1001/versions', () => ({ items: [], draftChangedSince: false }));
    mock.on('GET', '/api/v1/jobs/1001', () => workspace());
    mock.on('GET', '/api/v1/datasets', () => ({ items: [] }));
    const { queryClient } = await renderApp('/', mock);
    // The lists are observed, as they are on the pages that show them; an unobserved cache entry is not refetched.
    const api = createApi({ baseUrl: 'http://api.test', fetch: mock.fetch as typeof fetch });
    function Observer() {
      useQuery(versionsOptions(api, '1001'));
      useQuery(workspaceOptions(api, '1001'));
      useQuery(libraryDatasetsOptions(api));
      return null;
    }
    // Same query client as the app shell: the Activity center's effect invalidates on it.
    render(
      <QueryClientProvider client={queryClient}>
        <Observer />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(mock.callsTo('/api/v1/jobs/1001/versions').length).toBe(1));
    const before = {
      versions: mock.callsTo('/api/v1/jobs/1001/versions').length,
      workspace: mock.callsTo('/api/v1/jobs/1001').length,
      datasets: mock.callsTo('/api/v1/datasets').length,
    };
    // The publish ends: the activity data gains it, and the stale lists are read again.
    recent = [entry({ runId: 'P1', kind: 'publish', state: 'COMPLETED', datasetId: 'ds_1', versionId: 'dsv_2', datasetName: 'Street cars', versionName: 'v2', jobId: '1001', jobName: 'Street cars', finishedAt: '2026-11-19T10:00:00+00:00' })];
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ['activity', 'center'] });
    });
    await waitFor(() => expect(mock.callsTo('/api/v1/jobs/1001/versions').length).toBeGreaterThan(before.versions));
    await waitFor(() => expect(mock.callsTo('/api/v1/jobs/1001').length).toBeGreaterThan(before.workspace));
    await waitFor(() => expect(mock.callsTo('/api/v1/datasets').length).toBeGreaterThan(before.datasets));
  });
});

describe('the notification preference', () => {
  beforeEach(() => window.localStorage.clear());

  it('stays off when the browser has no notifications or the person refuses', async () => {
    const original = (globalThis as { Notification?: unknown }).Notification;
    (globalThis as { Notification?: unknown }).Notification = { permission: 'default', requestPermission: vi.fn().mockResolvedValue('denied') };
    expect(await writeNotifyPreference(true)).toBe(false);
    expect(readNotifyPreference()).toBe(false);
    (globalThis as { Notification?: unknown }).Notification = original;
  });

  it('is on once permission is granted, and off again when switched off', async () => {
    const original = (globalThis as { Notification?: unknown }).Notification;
    (globalThis as { Notification?: unknown }).Notification = { permission: 'default', requestPermission: vi.fn().mockResolvedValue('granted') };
    expect(await writeNotifyPreference(true)).toBe(true);
    (globalThis as { Notification: { permission: string } }).Notification.permission = 'granted';
    expect(readNotifyPreference()).toBe(true);
    expect(await writeNotifyPreference(false)).toBe(false);
    expect(readNotifyPreference()).toBe(false);
    (globalThis as { Notification?: unknown }).Notification = original;
    await act(async () => undefined);
  });
});
