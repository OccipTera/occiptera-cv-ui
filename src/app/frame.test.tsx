import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { mockApi } from '@/test/mockApi.ts';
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

describe('the icon rail', () => {
  it('links Home, Datasets and Models, and offers Settings and Help as buttons', async () => {
    await renderApp('/', server());
    const rail = screen.getByRole('complementary', { name: 'Navigation' });
    expect(within(rail).getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/');
    expect(within(rail).getByRole('link', { name: 'Datasets' })).toHaveAttribute('href', '/datasets');
    expect(within(rail).getByRole('link', { name: 'Models' })).toHaveAttribute('href', '/models');
    expect(within(rail).getByRole('button', { name: 'Settings' })).toBeInTheDocument();
    expect(within(rail).getByRole('button', { name: 'Help' })).toBeInTheDocument();
    // All jobs are reached from Home; the rail has no Jobs link and no Search or New job button.
    expect(screen.queryByRole('link', { name: 'Jobs' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Search' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'New job' })).toBeNull();
  });

  it('has no theme switch: the theme lives in the account menu', async () => {
    await renderApp('/', server());
    const rail = screen.getByRole('complementary', { name: 'Navigation' });
    expect(within(rail).queryByRole('button', { name: /theme/i })).toBeNull();
  });

  it('marks Home as the current page on /jobs', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/jobs', () => ({ items: [], total: 0, nextCursor: null }));
    await renderApp('/jobs', mock);
    const rail = screen.getByRole('complementary', { name: 'Navigation' });
    expect(within(rail).getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page');
    expect(within(rail).getByRole('link', { name: 'Datasets' })).not.toHaveAttribute('aria-current');
  });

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
    // The button is the avatar alone: no name and no arrow.
    expect(account).toHaveTextContent(/^TU$/);
    expect(account.querySelector('svg')).toBeNull();
    await userEvent.click(account);
    expect(screen.getByText('Test User')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('menuitem', { name: 'Dark' }));
    await waitFor(() => expect(patches).toEqual([{ theme: 'dark' }]));
  });

  it('navigates to the Settings page when its button is pressed', async () => {
    const { router } = await renderApp('/', server());
    await userEvent.click(screen.getByRole('button', { name: 'Settings' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/settings'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();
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
