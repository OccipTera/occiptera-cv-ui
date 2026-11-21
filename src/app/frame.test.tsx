import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { json, mockApi } from '@/test/mockApi.ts';
import { renderApp, workspace } from '@/test/renderApp.tsx';

const runningEntry = {
  runId: 'R1', jobId: '1002', kind: 'tracking', state: 'RUNNING', percent: 40, stage: 'tracking', queuePosition: null,
  finishedAt: null, error: null, ended: false, cancellable: false,
};

function server(over: { items?: unknown[] } = {}) {
  const mock = mockApi();
  mock.on('GET', '/api/v1/me/activity', () => ({ items: over.items ?? [], recent: [], activitySeenAt: null }));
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
  it('links Home, Datasets and Models, and offers Settings, Toggle theme and Help as buttons', async () => {
    await renderApp('/', server());
    const rail = screen.getByRole('complementary', { name: 'Navigation' });
    expect(within(rail).getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/');
    expect(within(rail).getByRole('link', { name: 'Datasets' })).toHaveAttribute('href', '/datasets');
    expect(within(rail).getByRole('link', { name: 'Models' })).toHaveAttribute('href', '/models');
    expect(within(rail).getByRole('button', { name: 'Settings' })).toBeInTheDocument();
    expect(within(rail).getByRole('button', { name: 'Toggle theme' })).toBeInTheDocument();
    expect(within(rail).getByRole('button', { name: 'Help' })).toBeInTheDocument();
    // All jobs are reached from Home; the rail has no Jobs link and no Search or New job button.
    expect(screen.queryByRole('link', { name: 'Jobs' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Search' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'New job' })).toBeNull();
  });

  it('marks Home as the current page on /jobs', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/jobs', () => ({ items: [], total: 0, nextCursor: null }));
    await renderApp('/jobs', mock);
    const rail = screen.getByRole('complementary', { name: 'Navigation' });
    expect(within(rail).getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page');
    expect(within(rail).getByRole('link', { name: 'Datasets' })).not.toHaveAttribute('aria-current');
  });

  it('shows the running count on the Activity button in the top bar', async () => {
    await renderApp('/', server({ items: [runningEntry] }));
    const trigger = await screen.findByRole('button', { name: 'Activity' });
    await waitFor(() => expect(trigger).toHaveTextContent('1 running'));
    // The count is a small badge, not part of the button's name.
    expect(trigger.querySelector('.activity-count')).toHaveTextContent('1');
  });

  it('says the backend is offline when the health check fails', async () => {
    const mock = mockApi();
    mock.on('GET', '/health/ready', () => json({ code: 'http.503' }, 503));
    await renderApp('/', mock);
    expect(await screen.findByRole('status', { name: 'Backend offline' })).toBeInTheDocument();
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
    await userEvent.click(await screen.findByRole('button', { name: 'Account: Test User' }));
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
