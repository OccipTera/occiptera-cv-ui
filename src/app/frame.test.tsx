import { screen, waitFor } from '@testing-library/react';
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

describe('the rail', () => {
  it('links Home, Jobs, Datasets and Models, and offers Settings and Help as buttons', async () => {
    await renderApp('/', server());
    expect(screen.getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/');
    expect(screen.getByRole('link', { name: 'Jobs' })).toHaveAttribute('href', '/jobs');
    expect(screen.getByRole('link', { name: 'Datasets' })).toHaveAttribute('href', '/datasets');
    expect(screen.getByRole('link', { name: 'Models' })).toHaveAttribute('href', '/models');
    expect(screen.getByRole('button', { name: 'Settings' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Help' })).toBeInTheDocument();
  });
});

describe('the top bar', () => {
  it('shows the running count on the Activity button', async () => {
    await renderApp('/', server({ items: [runningEntry] }));
    const trigger = await screen.findByRole('button', { name: 'Activity' });
    await waitFor(() => expect(trigger).toHaveTextContent('1 running'));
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

  it('is replaced by the job bar inside a job', async () => {
    await renderApp('/jobs/1001/annotate', jobMock());
    // The job bar (with the output dock) is in view, and the top bar's connection status is not.
    expect(await screen.findByRole('region', { name: 'Backend output' })).toBeInTheDocument();
    expect(screen.queryByRole('status', { name: /Backend/ })).toBeNull();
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
