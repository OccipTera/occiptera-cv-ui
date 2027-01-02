import { act, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockApi, type MockApi } from '@/test/mockApi.ts';
import { API_BASE, renderApp, workspace } from '@/test/renderApp.tsx';
import { createApi } from '@/shared/api/client.ts';
import { useToasts } from '@/shared/ui/toast.ts';
import { versionsOptions } from '@/features/publish/versions.ts';
import { workspaceOptions } from '@/features/jobs/queries.ts';
import { libraryDatasetsOptions } from '@/features/library/queries.ts';
import { receiveNotification, type Notification } from './queries.ts';

const notification = (over: Partial<Notification> = {}): Notification => ({
  id: 'n1',
  type: 'tracking.completed',
  level: 'success',
  title: 'Tracking finished',
  body: '2 objects tracked.',
  createdAt: new Date().toISOString(),
  readAt: null,
  source: { jobId: '1002', datasetId: null, versionId: null, runId: 'R1' },
  ...over,
});

interface Server {
  mock: MockApi;
  reads: Array<{ ids: string[]; all: boolean }>;
  deletes: string[];
  clears: number;
}

function server(over: { items?: Notification[]; nextCursor?: string | null } = {}): Server {
  const mock = mockApi();
  const s: Server = { mock, reads: [], deletes: [], clears: 0 };
  // Home's other boxes answer empty, so only the notifications are under test.
  mock.on('GET', '/api/v1/datasets', () => ({ items: [] }));
  mock.on('GET', '/api/v1/models', () => []);
  mock.on('GET', '/api/v1/runs', () => ({ items: [] }));
  const items = over.items ?? [];
  const unreadCount = items.filter((n) => !n.readAt).length;
  mock.on('GET', '/api/v1/me/notifications', (request) => {
    const before = new URL(request.url).searchParams.get('before');
    // One page of history after the first; the test only cares that the cursor travels.
    return { items: before ? [] : items, unreadCount, nextCursor: before ? null : (over.nextCursor ?? null) };
  });
  mock.on('POST', '/api/v1/me/notifications/read', async (request) => {
    const body = (await request.json()) as { ids: string[]; all: boolean };
    s.reads.push(body);
    return { unreadCount: 0 };
  });
  mock.on('DELETE', '/api/v1/me/notifications/:id', (_request, params) => {
    s.deletes.push(params.id!);
    return new Response(null, { status: 204 });
  });
  mock.on('DELETE', '/api/v1/me/notifications', () => {
    s.clears += 1;
    return new Response(null, { status: 204 });
  });
  return s;
}

/** The app at `path` with the notification server; the job's workspace is answered so a row's link can navigate. */
async function app(path: string, s: Server) {
  s.mock.on('GET', '/api/v1/jobs/:id', () => workspace());
  s.mock.on('GET', '/api/v1/catalog/tracking-models', () => ({ items: [] }));
  return renderApp(path, s.mock);
}

/** The top bar's bell, once the first page of notifications is in the cache (the count is 0 while it loads). */
async function bell(s: Server): Promise<HTMLElement> {
  const button = await screen.findByRole('button', { name: /Notifications/ });
  await waitFor(() => expect(s.mock.callsTo('/api/v1/me/notifications').length).toBeGreaterThan(0));
  return button;
}

afterEach(() => useToasts.setState({ toasts: [] }));

describe('the bell', () => {
  it('shows the unread number, and nothing when everything is read', async () => {
    const s = server({ items: [notification(), notification({ id: 'n2', readAt: new Date().toISOString() })] });
    await app('/', s);
    const b = await bell(s);
    expect(b.querySelector('.notification-count')).toHaveTextContent('1');
    expect(b).toHaveTextContent('1 unread');
  });

  it('hides the count when nothing is unread', async () => {
    const s = server({ items: [notification({ readAt: new Date().toISOString() })] });
    await app('/', s);
    const b = await bell(s);
    expect(b.querySelector('.notification-count')).toBeNull();
  });

  it('says 99+ above 99', async () => {
    const s = server({ items: Array.from({ length: 101 }, (_, i) => notification({ id: `n${i}` })) });
    await app('/', s);
    const b = await bell(s);
    expect(b.querySelector('.notification-count')).toHaveTextContent('99+');
  });

  it('opens and closes the panel, and opening it marks nothing read', async () => {
    const s = server({ items: [notification()] });
    await app('/', s);
    await userEvent.click(await bell(s));
    expect(await screen.findByRole('region', { name: 'Your notifications' })).toBeInTheDocument();
    expect(s.reads).toHaveLength(0);
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('region', { name: 'Your notifications' })).toBeNull();
    expect(s.reads).toHaveLength(0);
  });
});

describe('the panel', () => {
  async function openPanel(s: Server) {
    await app('/', s);
    await userEvent.click(await bell(s));
    return screen.findByRole('region', { name: 'Your notifications' });
  }

  it('groups Today and Earlier, newest first, with the level and the time', async () => {
    const yesterday = new Date(Date.now() - 2 * 86_400_000).toISOString();
    const s = server({
      items: [
        notification({ id: 'a', createdAt: new Date().toISOString() }),
        notification({ id: 'b', createdAt: new Date(Date.now() - 1_000).toISOString(), level: 'error', title: 'Training failed' }),
        notification({ id: 'c', createdAt: yesterday, title: 'Old one' }),
      ],
    });
    const panel = await openPanel(s);
    expect(within(panel).getByRole('heading', { name: 'Notifications' })).toBeInTheDocument();
    const today = within(panel).getByRole('region', { name: 'Today' });
    expect(within(today).getAllByRole('listitem')).toHaveLength(2);
    expect(within(today).getByText('Tracking finished')).toBeInTheDocument();
    expect(within(today).getByText('Training failed')).toBeInTheDocument();
    const earlier = within(panel).getByRole('region', { name: 'Earlier' });
    expect(within(earlier).getByText('Old one')).toBeInTheDocument();
    // The unread ones carry a dot; the read one does not.
    expect(within(today).getAllByRole('img', { name: 'Unread' })).toHaveLength(2);
    // It is a list of what happened, not a progress list.
    expect(within(panel).queryByRole('progressbar')).toBeNull();
  });

  it('says the person is caught up when there is nothing', async () => {
    const panel = await openPanel(server({ items: [] }));
    expect(within(panel).getByText('You are all caught up.')).toBeInTheDocument();
  });

  it('marks everything read from the button, and disables it when nothing is unread', async () => {
    const s = server({ items: [notification(), notification({ id: 'n2' })] });
    const panel = await openPanel(s);
    const button = within(panel).getByRole('button', { name: 'Mark all as read' });
    expect(button).toBeEnabled();
    await userEvent.click(button);
    await waitFor(() => expect(s.reads).toEqual([{ ids: [], all: true }]));
    expect(within(panel).queryByRole('img', { name: 'Unread' })).toBeNull();
    expect(await screen.findByRole('button', { name: 'Notifications' })).not.toHaveTextContent('unread');
    expect(within(panel).getByRole('button', { name: 'Mark all as read' })).toBeDisabled();
  });

  it('marks one read when its row is clicked, and goes where its type says', async () => {
    const s = server({ items: [notification({ id: 'a', title: 'Tracking finished' }), notification({ id: 'b', title: 'The other one' })] });
    const { router } = await app('/', s);
    await userEvent.click(await screen.findByRole('button', { name: /Notifications/ }));
    const panel = await screen.findByRole('region', { name: 'Your notifications' });
    await userEvent.click(within(panel).getByRole('link', { name: /Tracking finished/ }));
    await waitFor(() => expect(s.reads).toEqual([{ ids: ['a'], all: false }]));
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/1002/track'));
    // The other row is still unread.
    await userEvent.click(screen.getByRole('button', { name: /Notifications/ }));
    const again = await screen.findByRole('region', { name: 'Your notifications' });
    expect(within(again).getAllByRole('img', { name: 'Unread' })).toHaveLength(1);
  });

  it('dismisses one row with its Dismiss button', async () => {
    const s = server({ items: [notification({ id: 'a', title: 'First' }), notification({ id: 'b', title: 'Second' })] });
    const panel = await openPanel(s);
    const rows = within(panel).getAllByRole('listitem');
    await userEvent.click(within(rows[0]!).getByRole('button', { name: 'Dismiss' }));
    await waitFor(() => expect(s.deletes).toEqual(['a']));
    expect(within(panel).getByRole('listitem')).toHaveTextContent('Second');
    expect(within(panel).queryByText('First')).toBeNull();
  });

  it('clears everything with Clear all', async () => {
    const s = server({ items: [notification({ id: 'a' }), notification({ id: 'b' })] });
    const panel = await openPanel(s);
    await userEvent.click(within(panel).getByRole('button', { name: 'Clear all' }));
    await waitFor(() => expect(s.clears).toBe(1));
    expect(within(panel).getByText('You are all caught up.')).toBeInTheDocument();
  });

  it('loads the next page with Load more, and stops when there is none', async () => {
    const s = server({ items: [notification({ id: 'a' }), notification({ id: 'b' })], nextCursor: 'c2' });
    const panel = await openPanel(s);
    expect(within(panel).getByRole('button', { name: 'Load more' })).toBeInTheDocument();
    await userEvent.click(within(panel).getByRole('button', { name: 'Load more' }));
    // The second page is read with the cursor of the first.
    await waitFor(() => expect(s.mock.callsTo('/api/v1/me/notifications').at(-1)?.url.searchParams.get('before')).toBe('c2'));
    // The server has no third page: the button goes away.
    await waitFor(() => expect(within(panel).queryByRole('button', { name: 'Load more' })).toBeNull());
  });
});

describe('the live stream', () => {
  it('puts a pushed notification at the top and raises the count, without re-reading the list', async () => {
    const s = server({ items: [notification({ id: 'a', readAt: new Date().toISOString() })] });
    const { queryClient } = await app('/', s);
    // The list is loaded first: the stream's push lands in a cache that holds it.
    await bell(s);
    const before = s.mock.callsTo('/api/v1/me/notifications').length;
    await act(async () => {
      receiveNotification(queryClient, notification({ id: 'z', title: 'New from the stream' }));
    });
    const b = await screen.findByRole('button', { name: /Notifications/ });
    await waitFor(() => expect(b.querySelector('.notification-count')).not.toBeNull());
    expect(b.querySelector('.notification-count')).toHaveTextContent('1');
    await userEvent.click(b);
    const panel = await screen.findByRole('region', { name: 'Your notifications' });
    const first = within(panel).getAllByRole('listitem')[0]!;
    expect(first).toHaveTextContent('New from the stream');
    expect(s.mock.callsTo('/api/v1/me/notifications').length).toBe(before); // no extra request
  });

  it('ignores a pushed notification the list already holds', async () => {
    const s = server({ items: [notification({ id: 'a' })] });
    const { queryClient } = await app('/', s);
    await bell(s);
    await act(async () => {
      receiveNotification(queryClient, notification({ id: 'a' })); // a resume can repeat one
    });
    const b = screen.getByRole('button', { name: /Notifications/ });
    expect(b.querySelector('.notification-count')).toHaveTextContent('1'); // still one unread, not two
  });

  it('shows a toast when one arrives while the tab is in view and the panel is closed, and not for what the first load held', async () => {
    const s = server({ items: [notification({ id: 'a', readAt: new Date().toISOString() })] });
    const { queryClient } = await app('/', s);
    // The list has loaded and settled; what it holds is not news.
    await bell(s);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(useToasts.getState().toasts).toHaveLength(0);
    await act(async () => {
      receiveNotification(queryClient, notification({ id: 'z', title: 'Quality check finished' }));
    });
    await waitFor(() =>
      expect(useToasts.getState().toasts.some((t) => t.message === 'Quality check finished' && t.tone === 'success')).toBe(true),
    );
    // One toast per arrival, not one per render.
    expect(useToasts.getState().toasts.filter((t) => t.message === 'Quality check finished')).toHaveLength(1);
  });

  it('shows no toast for a kind the person turned the bell off for, but still for an error', async () => {
    const s = server({ items: [] });
    s.mock.on('GET', '/api/v1/me/preferences', () => ({ notifications: { tracking: { bell: false, browser: true } } }));
    const { queryClient } = await app('/', s);
    await bell(s);
    await waitFor(() => expect(s.mock.callsTo('/api/v1/me/preferences').length).toBeGreaterThan(0));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    await act(async () => {
      receiveNotification(queryClient, notification({ id: 'q', type: 'tracking.completed', title: 'Muted tracking' }));
      receiveNotification(queryClient, notification({ id: 'r', type: 'tracking.failed', level: 'error', title: 'Tracking failed' }));
      receiveNotification(queryClient, notification({ id: 's', type: 'quality.completed', title: 'Quality finished' }));
    });
    await waitFor(() => expect(useToasts.getState().toasts.some((t) => t.message === 'Quality finished')).toBe(true));
    const messages = useToasts.getState().toasts.map((t) => t.message);
    expect(messages).toContain('Tracking failed');
    expect(messages).not.toContain('Muted tracking');
  });

  it('shows no browser popup for a kind with the bell off or the browser off, and one for a kind that wants it', async () => {
    const popups: string[] = [];
    class FakeNotification {
      static permission = 'granted';
      constructor(title: string) {
        popups.push(title);
      }
    }
    vi.stubGlobal('Notification', FakeNotification);
    window.localStorage.setItem('cvf.notifyWhenHidden', '1');
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    try {
      const s = server({ items: [] });
      s.mock.on('GET', '/api/v1/me/preferences', () => ({
        notifications: { tracking: { bell: false, browser: true }, quality: { bell: true, browser: false } },
      }));
      const { queryClient } = await app('/', s);
      await bell(s);
      await waitFor(() => expect(s.mock.callsTo('/api/v1/me/preferences').length).toBeGreaterThan(0));
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 50));
      });
      await act(async () => {
        receiveNotification(queryClient, notification({ id: 'a', type: 'tracking.completed', title: 'Bell off' }));
        receiveNotification(queryClient, notification({ id: 'b', type: 'quality.completed', title: 'Browser off' }));
        receiveNotification(queryClient, notification({ id: 'c', type: 'publish.completed', title: 'Wanted' }));
      });
      await waitFor(() => expect(popups).toContain('Wanted'));
      expect(popups).toEqual(['Wanted']);
    } finally {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
      window.localStorage.removeItem('cvf.notifyWhenHidden');
      vi.unstubAllGlobals();
    }
  });

  it('refetches the job versions and the dataset lists when a publish ends', async () => {
    const s = server({ items: [] });
    const { queryClient } = await app('/', s);
    const api = createApi({ baseUrl: API_BASE, fetch: s.mock.fetch as typeof fetch });
    s.mock.on('GET', '/api/v1/jobs/1001/versions', () => ({ items: [], draftChangedSince: false }));
    s.mock.on('GET', '/api/v1/datasets', () => ({ items: [] }));
    // The lists are observed, as they are on the pages that show them; an unobserved cache entry is not refetched.
    function Observed() {
      useQuery(versionsOptions(api, '1001'));
      useQuery(workspaceOptions(api, '1001'));
      useQuery(libraryDatasetsOptions(api));
      return null;
    }
    render(
      <QueryClientProvider client={queryClient}>
        <Observed />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(s.mock.callsTo('/api/v1/jobs/1001/versions').length).toBe(1));
    const before = {
      versions: s.mock.callsTo('/api/v1/jobs/1001/versions').length,
      workspace: s.mock.callsTo('/api/v1/jobs/1001').length,
      datasets: s.mock.callsTo('/api/v1/datasets').length,
    };
    await act(async () => {
      receiveNotification(queryClient, notification({ id: 'p', type: 'publish.completed', source: { jobId: '1001', datasetId: 'ds_1', versionId: 'dsv_2', runId: null } }));
    });
    await waitFor(() => expect(s.mock.callsTo('/api/v1/jobs/1001/versions').length).toBeGreaterThan(before.versions));
    await waitFor(() => expect(s.mock.callsTo('/api/v1/jobs/1001').length).toBeGreaterThan(before.workspace));
    await waitFor(() => expect(s.mock.callsTo('/api/v1/datasets').length).toBeGreaterThan(before.datasets));
  });
});

describe('Home', () => {
  it('lists the ended runs of /api/v1/runs in the Recent tab, failed ones marked', async () => {
    const s = server();
    s.mock.on('GET', '/api/v1/runs', () => ({
      items: [
        { runId: 'r1', jobId: '1002', kind: 'tracking', state: 'COMPLETED', percent: 100, ended: true, title: '', jobName: 'Street cars', finishedAt: new Date(Date.now() - 86_400_000).toISOString() },
        { runId: 'r2', jobId: '1002', kind: 'evaluation', state: 'FAILED', percent: 0, ended: true, title: '', jobName: 'Harbour', error: 'out of memory', finishedAt: new Date(Date.now() - 2 * 86_400_000).toISOString() },
      ],
    }));
    await app('/', s);
    const runs = await screen.findByRole('region', { name: 'Runs' });
    // With nothing running the card opens on Recent: the completed row is ready, the failed one says why.
    expect(await within(runs).findByText('Ready')).toBeInTheDocument();
    expect(within(runs).getByText(/Failed: out of memory/)).toBeInTheDocument();
  });

  it('shows the running rows in the Runs card, with a Stop only when cancellable', async () => {
    const s = server({ items: [] });
    s.mock.on('GET', '/api/v1/me/activity', () => ({
      items: [
        { runId: 'R1', jobId: '1002', jobName: 'Street cars', kind: 'tracking', state: 'RUNNING', percent: 42, ended: false, cancellable: false },
        { runId: 'P1', jobId: '1001', jobName: 'Harbour', kind: 'publish', state: 'PUBLISHING', percent: 50, ended: false, datasetName: 'Harbour', versionName: 'v2' },
      ],
    }));
    await app('/', s);
    const runs = await screen.findByRole('region', { name: 'Runs' });
    expect(within(runs).getByText('Street cars')).toBeInTheDocument();
    expect(within(runs).getByText('Harbour v2 · Harbour')).toBeInTheDocument();
    // Neither entry is cancellable: no Stop button.
    expect(within(runs).queryByRole('button', { name: /Stop/ })).toBeNull();
  });
});
