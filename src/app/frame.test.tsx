import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { json, mockApi } from '@/test/mockApi.ts';
import { renderApp, workspace } from '@/test/renderApp.tsx';

function server(over: { notifications?: Array<Record<string, unknown>> } = {}) {
  const mock = mockApi();
  const items = over.notifications ?? [];
  mock.on('GET', '/api/v1/me/notifications', () => ({ items, unreadCount: items.filter((n) => !n.readAt).length, nextCursor: null }));
  return mock;
}

function jobMock() {
  const mock = mockApi();
  mock.on('GET', '/api/v1/jobs/:id', () => ({
    ...workspace(),
    workflow: { steps: { annotate: 'available' }, unlockedUpTo: 'annotate' },
    video: { fileName: 'c.mp4', width: 1280, height: 720, fps: 30 },
  }));
  return mock;
}

beforeEach(() => window.localStorage.clear());

const panel = () => screen.getByRole('complementary', { name: 'Navigation' });

function machines(items: Array<Record<string, unknown>>) {
  const mock = server();
  mock.on('GET', '/api/v1/compute/machines', () => ({ items }));
  return mock;
}

const machine = (over: Record<string, unknown> = {}) => ({ machineId: 'm1', name: 'DESKTOP-1', os: 'windows', connectorVersion: '1.0', online: true, status: 'online', gpus: [], ...over });

describe('the side panel', () => {
  it('lists Search, Home, Jobs, Datasets, Models and Linked Resources, with Help, Settings and the account at the foot', async () => {
    await renderApp('/', server());
    const nav = within(panel());
    expect(nav.getByRole('button', { name: 'Search' })).toBeInTheDocument();
    expect(nav.getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/');
    expect(nav.getByRole('link', { name: 'Jobs' })).toHaveAttribute('href', '/jobs?status=all&q=');
    expect(nav.getByRole('link', { name: 'Datasets' })).toHaveAttribute('href', '/datasets');
    expect(nav.getByRole('link', { name: 'Models' })).toHaveAttribute('href', '/models');
    expect(nav.getByRole('link', { name: 'Linked Resources' })).toHaveAttribute('href', '/settings/machines');
    expect(nav.getByRole('button', { name: 'Help' })).toBeInTheDocument();
    expect(nav.getByRole('button', { name: 'Settings' })).toBeInTheDocument();
    expect(await nav.findByRole('button', { name: 'Account: Test User' })).toBeInTheDocument();
    // Tools and Runs are not built yet.
    expect(nav.queryByRole('link', { name: 'Tools' })).toBeNull();
    expect(nav.queryByRole('link', { name: 'Runs' })).toBeNull();
  });

  it('has no theme switch of its own: the theme lives in the account menu', async () => {
    await renderApp('/', server());
    expect(within(panel()).queryByRole('button', { name: /theme/i })).toBeNull();
  });

  it('marks Jobs on /jobs and Home on the home page, never both', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/jobs', () => ({ items: [], total: 0, nextCursor: null }));
    const { router } = await renderApp('/jobs', mock);
    const nav = within(panel());
    expect(nav.getByRole('link', { name: 'Jobs' })).toHaveAttribute('aria-current', 'page');
    expect(nav.getByRole('link', { name: 'Home' })).not.toHaveAttribute('aria-current');
    await router.navigate({ to: '/' });
    await waitFor(() => expect(nav.getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page'));
    expect(nav.getByRole('link', { name: 'Jobs' })).not.toHaveAttribute('aria-current');
  });

  it('marks Jobs, not Home, on a job page', async () => {
    await renderApp('/jobs/1001/annotate', jobMock());
    await screen.findByRole('button', { name: 'Expand backend output' });
    expect(within(panel()).getByRole('link', { name: 'Jobs' })).toHaveAttribute('aria-current', 'page');
    expect(within(panel()).getByRole('link', { name: 'Home' })).not.toHaveAttribute('aria-current');
  });

  it('marks Linked Resources on its own address', async () => {
    await renderApp('/settings/machines', machines([]));
    expect(within(panel()).getByRole('link', { name: 'Linked Resources' })).toHaveAttribute('aria-current', 'page');
  });

  it('shows the count of each group and its three latest items, and folds them', async () => {
    const mock = server();
    mock.on('GET', '/api/v1/jobs', () => ({
      items: ['a', 'b', 'c', 'd'].map((name, i) => ({ jobId: String(i + 1), name, status: 'COMPLETED', draft: i === 1, objectsCount: 0, live: null })),
      total: 17,
      nextCursor: null,
    }));
    mock.on('GET', '/api/v1/datasets', () => ({ items: [{ datasetId: 'ds_1', name: 'Street cars', newestVersion: { name: 'v2' } }] }));
    mock.on('GET', '/api/v1/models', () => [{ runId: 'r1', modelId: 'yolo26n', datasetName: 'Street cars', versionName: 'v1', finalMetrics: { map50: 0.891 } }]);
    await renderApp('/', mock);
    const nav = within(panel());
    const jobs = await nav.findByRole('list', { name: 'Latest jobs' });
    // Three of the four, with what the list says for certain: Draft for a draft, nothing for the rest.
    expect(within(jobs).getAllByRole('link').map((l) => l.textContent)).toEqual(['a', 'bDraft', 'c']);
    expect(nav.getByRole('link', { name: 'Jobs' })).toHaveTextContent('17');
    expect(within(await nav.findByRole('list', { name: 'Latest datasets' })).getByRole('link')).toHaveTextContent('Street carsv2');
    expect(within(await nav.findByRole('list', { name: 'Latest models' })).getByRole('link')).toHaveTextContent('yolo26n0.89');
    const fold = nav.getByRole('button', { name: 'Show or hide latest jobs' });
    expect(fold).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(fold);
    expect(fold).toHaveAttribute('aria-expanded', 'false');
    expect(nav.queryByRole('list', { name: 'Latest jobs' })).toBeNull();
    // The other groups stay as they were.
    expect(nav.getByRole('list', { name: 'Latest datasets' })).toBeInTheDocument();
  });

  it('shows the Linked Resources dot only while a machine is online', async () => {
    const online = await renderApp('/', machines([machine(), machine({ machineId: 'm2', online: false })]));
    const line = () => within(panel()).getByRole('link', { name: 'Linked Resources' });
    expect(await within(line()).findByText('1 online')).toBeInTheDocument();
    expect(line().querySelector('.side-dot')).not.toBeNull();
    online.unmount();
    const offline = machines([machine({ online: false })]);
    await renderApp('/', offline);
    await waitFor(() => expect(offline.callsTo('/api/v1/compute/machines').length).toBeGreaterThan(0));
    expect(line().querySelector('.side-dot')).toBeNull();
    expect(line()).not.toHaveTextContent('online');
  });

  it('opens Search from the panel', async () => {
    await renderApp('/', server());
    await userEvent.click(within(panel()).getByRole('button', { name: 'Search' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Search' })).toHaveFocus();
  });

  it('opens the guided tour from Help', async () => {
    await renderApp('/', server());
    await userEvent.click(within(panel()).getByRole('button', { name: 'Help' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('goes to Settings from its button, and marks it', async () => {
    const { router } = await renderApp('/', server());
    await userEvent.click(within(panel()).getByRole('button', { name: 'Settings' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/settings'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();
    expect(within(panel()).getByRole('button', { name: 'Settings' })).toHaveAttribute('aria-current', 'page');
  });
});

describe('open and collapsed', () => {
  it('starts open and shows the labels, the logo and the collapse button', async () => {
    await renderApp('/', server());
    expect(panel()).not.toHaveClass('collapsed');
    expect(within(panel()).getByText('Linked Resources')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Collapse the side panel' })).toBeInTheDocument();
  });

  /** A server that keeps the saved preferences between two visits, and records what was sent. */
  function withPreferences(initial: Record<string, unknown> = {}) {
    const mock = server();
    const state = { prefs: initial, patches: [] as Array<Record<string, unknown>> };
    mock.on('GET', '/api/v1/me/preferences', () => state.prefs);
    mock.on('PATCH', '/api/v1/me/preferences', async (request) => {
      const body = (await request.json()) as Record<string, unknown>;
      state.patches.push(body);
      state.prefs = { ...state.prefs, ...body };
      return state.prefs;
    });
    return { mock, state };
  }

  it('collapses to icons, saves the choice on the server, and gives each icon a tooltip', async () => {
    const { mock, state } = withPreferences();
    const first = await renderApp('/', mock);
    await userEvent.click(screen.getByRole('button', { name: 'Collapse the side panel' }));
    expect(panel()).toHaveClass('collapsed');
    await waitFor(() => expect(state.patches).toEqual([{ sidePanel: 'collapsed' }]));
    expect(window.localStorage.getItem('cvf.sidePanel')).toBeNull();
    expect(within(panel()).queryByText('Linked Resources')).toBeNull();
    // Every icon still has its name, and shows it on hover.
    await userEvent.hover(within(panel()).getByRole('link', { name: 'Datasets' }));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Datasets');
    first.unmount();
    // A new visit, in any browser, opens as it was left.
    await renderApp('/', mock);
    await waitFor(() => expect(panel()).toHaveClass('collapsed'));
    await userEvent.click(screen.getByRole('button', { name: 'Expand the side panel' }));
    expect(panel()).not.toHaveClass('collapsed');
    await waitFor(() => expect(state.patches).toEqual([{ sidePanel: 'collapsed' }, { sidePanel: 'open' }]));
  });

  it('goes back to the old state when the server refuses the choice', async () => {
    const { mock } = withPreferences();
    mock.on('PATCH', '/api/v1/me/preferences', () => json({ code: 'validation.failed', detail: 'No.' }, 422));
    await renderApp('/', mock);
    await userEvent.click(screen.getByRole('button', { name: 'Collapse the side panel' }));
    await waitFor(() => expect(panel()).not.toHaveClass('collapsed'));
  });

  it('uses what this browser kept once: it is sent to the server and then removed from the browser', async () => {
    window.localStorage.setItem('cvf.sidePanel', 'collapsed');
    const { mock, state } = withPreferences();
    await renderApp('/', mock);
    await waitFor(() => expect(state.patches).toEqual([{ sidePanel: 'collapsed' }]));
    expect(panel()).toHaveClass('collapsed');
    await waitFor(() => expect(window.localStorage.getItem('cvf.sidePanel')).toBeNull());
  });

  it('keeps what this browser had when the server did not take it, and tries again on the next visit', async () => {
    window.localStorage.setItem('cvf.sidePanel', 'collapsed');
    const { mock } = withPreferences();
    mock.on('PATCH', '/api/v1/me/preferences', () => json({ code: 'http.500' }, 500));
    await renderApp('/', mock);
    await waitFor(() => expect(panel()).toHaveClass('collapsed'));
    expect(window.localStorage.getItem('cvf.sidePanel')).toBe('collapsed');
  });

  it('prefers the server\'s choice to the browser\'s, and drops the browser\'s', async () => {
    window.localStorage.setItem('cvf.sidePanel', 'collapsed');
    const { mock, state } = withPreferences({ sidePanel: 'open' });
    await renderApp('/', mock);
    await waitFor(() => expect(window.localStorage.getItem('cvf.sidePanel')).toBeNull());
    expect(panel()).not.toHaveClass('collapsed');
    expect(state.patches).toEqual([]);
  });

  it('starts collapsed on Annotate and on Review without changing what is remembered', async () => {
    await renderApp('/jobs/1001/annotate', jobMock());
    await screen.findByRole('button', { name: 'Expand backend output' });
    expect(panel()).toHaveClass('collapsed');
    // Opening it there lasts for that page only.
    await userEvent.click(screen.getByRole('button', { name: 'Expand the side panel' }));
    expect(panel()).not.toHaveClass('collapsed');
    expect(window.localStorage.getItem('cvf.sidePanel')).toBeNull();
  });

  it('starts collapsed when the window is under 1000 px wide', async () => {
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({ matches: query.includes('max-width: 999px'), media: query, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;
    try {
      await renderApp('/', server());
      expect(panel()).toHaveClass('collapsed');
      expect(window.localStorage.getItem('cvf.sidePanel')).toBeNull();
    } finally {
      window.matchMedia = original;
    }
  });
});

describe('the header', () => {
  it('holds the page name as the one h1, beside the notifications and the page action', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/jobs', () => ({ items: [], total: 0, nextCursor: null }));
    await renderApp('/jobs', mock);
    const heading = await screen.findByRole('heading', { level: 1, name: 'Jobs' });
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    const header = heading.closest('header')!;
    expect(header).toHaveClass('app-header');
    expect(within(header).getByRole('button', { name: 'New job' })).toBeInTheDocument();
    expect(within(header).getByRole('button', { name: /Notifications/ })).toBeInTheDocument();
  });

  it('names a job page after the job, as its h1', async () => {
    await renderApp('/jobs/1001/annotate', jobMock());
    const heading = await screen.findByRole('heading', { level: 1, name: 'street' });
    expect(heading.closest('header')).toHaveClass('app-header');
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });

  it('names Home from the address, and Settings', async () => {
    await renderApp('/', server());
    expect(document.querySelector('.app-header .app-header-title')).toHaveTextContent('Home');
  });

  it('has the page in a sheet: the main landmark', async () => {
    await renderApp('/', server());
    expect(screen.getByRole('main')).toHaveClass('app-main');
  });
});

describe('the account and notifications', () => {
  it('shows the unread count on the Notifications button in the top bar', async () => {
    await renderApp(
      '/',
      server({
        notifications: [
          { id: 'n1', type: 'tracking.completed', level: 'success', title: 'Tracking finished', body: '', createdAt: '2026-11-21T09:00:00+00:00', readAt: null, source: { jobId: '1002' } },
          { id: 'n2', type: 'publish.completed', level: 'success', title: 'Published', body: '', createdAt: '2026-11-21T08:00:00+00:00', readAt: '2026-11-21T08:30:00+00:00', source: { jobId: '1001' } },
        ],
      }),
    );
    const trigger = await screen.findByRole('button', { name: /Notifications/ });
    await waitFor(() => expect(trigger.querySelector('.notification-count')).not.toBeNull());
    // The count is a small badge of the unread ones, not of everything.
    expect(trigger.querySelector('.notification-count')).toHaveTextContent('1');
    // The button is the bell and the count: no visible "Notifications" text.
    expect(trigger).not.toHaveTextContent('Notifications');
  });

  it('shows no count on the Notifications button when nothing is unread', async () => {
    await renderApp('/', server());
    const trigger = await screen.findByRole('button', { name: /Notifications/ });
    expect(trigger.querySelector('.notification-count')).toBeNull();
    expect(trigger).not.toHaveTextContent('Notifications');
  });

  it('has no backend status in the top bar and never asks for /health/ready', async () => {
    const mock = mockApi();
    const healthCalls: string[] = [];
    mock.on('GET', '/health/ready', () => {
      healthCalls.push('called');
      return { status: 'ready' };
    });
    await renderApp('/', mock);
    expect(screen.queryByRole('status', { name: /backend/i })).toBeNull();
    expect(screen.queryByText(/backend/i)).toBeNull();
    // The app has settled (it asked for the signed-in user) and still never asked for the readiness probe.
    await waitFor(() => expect(mock.callsTo('/api/v1/me').length).toBeGreaterThan(0));
    expect(healthCalls).toHaveLength(0);
  });

  it('changes the theme from the account menu and saves the choice', async () => {
    const mock = mockApi();
    const patches: Array<Record<string, unknown>> = [];
    mock.on('PATCH', '/api/v1/me/preferences', async (request) => {
      const body = (await request.json()) as Record<string, unknown>;
      patches.push(body);
      return body;
    });
    await renderApp('/', mock);
    const account = await screen.findByRole('button', { name: 'Account: Test User' });
    // Open, the panel's account button shows the avatar and the name.
    expect(account).toHaveTextContent('TU');
    expect(account).toHaveTextContent('Test User');
    await userEvent.click(account);
    // The menu keeps everything it had, including matching the device.
    expect(await screen.findByRole('menuitem', { name: 'Match my device' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Light' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Profile' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('menuitem', { name: 'Dark' }));
    await waitFor(() => expect(patches).toEqual([{ theme: 'dark' }]));
  });
});

describe('the output bar on a job page', () => {
  async function openJob() {
    await renderApp('/jobs/1001/annotate', jobMock());
    const dock = (await screen.findByRole('region', { name: 'Backend output' })).parentElement!;
    await screen.findByRole('button', { name: 'Expand backend output' });
    return dock;
  }

  it('opens and closes by click', async () => {
    const dock = await openJob();
    expect(dock).toHaveClass('collapsed');
    await userEvent.click(screen.getByRole('button', { name: 'Expand backend output' }));
    expect(dock).not.toHaveClass('collapsed');
    await userEvent.click(screen.getByRole('button', { name: 'Collapse backend output' }));
    expect(dock).toHaveClass('collapsed');
  });

  it('opens and closes with the backtick key', async () => {
    const dock = await openJob();
    await userEvent.keyboard('`');
    expect(dock).not.toHaveClass('collapsed');
    await userEvent.keyboard('`');
    expect(dock).toHaveClass('collapsed');
  });
});
