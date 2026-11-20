import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { card, renderApp } from '@/test/renderApp.tsx';
import { json, mockApi } from '@/test/mockApi.ts';
import { patchJobLists } from '@/features/realtime/jobUpdates.ts';
import { patchActivity } from './activity.ts';
import { applyUpdateToCard, liveLabel, parseLive, statusInfo } from './model.ts';

function withJobs(items: unknown[]) {
  const mock = mockApi();
  mock.on('GET', '/api/v1/jobs', () => ({ items, total: items.length, nextCursor: null }));
  return mock;
}

/** The top bar's tray asks for the jobs in progress too; these helpers tell its request from the page's. */
const isTrayRequest = (request: Request) => {
  const params = new URL(request.url).searchParams;
  return params.get('status') === 'progress' && params.get('limit') === '10';
};
const pageCalls = (mock: ReturnType<typeof mockApi>) =>
  mock.callsTo('/api/v1/jobs').filter((call) => !(call.url.searchParams.get('status') === 'progress' && call.url.searchParams.get('limit') === '10'));

describe('job cards', () => {
  it('shows the name, status and object count, and links to the job', async () => {
    await renderApp('/jobs', withJobs([card({ jobId: '1001', videoFile: 'street.mp4', objectsCount: 1 })]));
    const article = await screen.findByRole('article', { name: 'street' });
    expect(within(article).getByText('Completed')).toBeInTheDocument();
    expect(within(article).getByText(/1 object ·/)).toBeInTheDocument();
  });

  it('opens the job from its Open button and from the card itself', async () => {
    const { router } = await renderApp('/jobs', withJobs([card({ jobId: '1001', videoFile: 'street.mp4' })]));
    const article = await screen.findByRole('article', { name: 'street' });
    await userEvent.click(within(article).getByRole('button', { name: 'Open' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/1001/annotate'));
    await router.navigate({ to: '/jobs' });
    await userEvent.click(await screen.findByRole('article', { name: 'street' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/1001/annotate'));
  });

  it('shows live progress only on a running job', async () => {
    await renderApp(
      '/jobs',
      withJobs([
        card({ jobId: '1', status: 'TRACKING', videoFile: 'a.mp4', live: { percent: 42, stage: 'tracking', etaSeconds: 90 } }),
        card({ jobId: '2', status: 'COMPLETED', videoFile: 'b.mp4' }),
      ]),
    );
    const running = await screen.findByRole('article', { name: 'a' });
    expect(within(running).getByRole('progressbar', { name: 'Tracking · 42%' })).toHaveAttribute('aria-valuenow', '42');
    expect(within(running).getByText('2 min left')).toBeInTheDocument();
    expect(within(screen.getByRole('article', { name: 'b' })).queryByRole('progressbar')).toBeNull();
  });

  it('shows an unknown status neutrally instead of failing', async () => {
    await renderApp('/jobs', withJobs([card({ status: 'TELEPORTING' })]));
    expect(await screen.findByText('TELEPORTING')).toBeInTheDocument();
  });

  it('a draft is a draft whatever its status says', () => {
    expect(statusInfo('QUEUED', true).label).toBe('Draft');
  });

  it('says so when there are no jobs', async () => {
    await renderApp('/jobs', withJobs([]));
    expect(await screen.findByText('No jobs match your search.')).toBeInTheDocument();
  });

  it('shows a skeleton of cards while the list loads, only after the short delay', async () => {
    let release!: (response: Response) => void;
    const gate = new Promise<Response>((resolve) => {
      release = resolve;
    });
    const mock = mockApi();
    // The page's own list request is held open; the top bar's tray request still answers.
    mock.on('GET', '/api/v1/jobs', (request) => (isTrayRequest(request) ? { items: [], total: 0, nextCursor: null } : gate));
    vi.useFakeTimers();
    try {
      await renderApp('/jobs', mock);
      // No spinner line any more, and no skeleton before the delay.
      expect(screen.queryByText(/Loading jobs/)).toBeNull();
      expect(document.querySelector('.qc-spinner')).toBeNull();
      expect(document.querySelector('.skeleton')).toBeNull();
      act(() => {
        vi.advanceTimersByTime(300);
      });
      expect(screen.getByRole('status', { name: 'Loading jobs' })).toBeInTheDocument();
      expect(document.querySelectorAll('.skeleton-card')).toHaveLength(4);
    } finally {
      vi.useRealTimers();
    }
    release(json({ items: [card({ jobId: '1001', videoFile: 'street.mp4' })], total: 1, nextCursor: null }));
    expect(await screen.findByRole('article', { name: 'street' })).toBeInTheDocument();
    expect(document.querySelector('.skeleton')).toBeNull();
  });

  it('offers a retry when loading fails', async () => {
    const mock = mockApi();
    let attempts = 0;
    mock.on('GET', '/api/v1/jobs', (request) => {
      if (isTrayRequest(request)) return { items: [], total: 0, nextCursor: null };
      attempts += 1;
      return attempts === 1
        ? json({ code: 'storage.unavailable', detail: 'Storage is temporarily unavailable.' }, 503)
        : { items: [card({ videoFile: 'back.mp4' })], total: 1, nextCursor: null };
    });
    await renderApp('/jobs', mock);
    expect(await screen.findByText('Jobs could not be loaded.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('article', { name: 'back' })).toBeInTheDocument();
  });

  it('pages with the cursor and puts the filters in the request', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/jobs', (request) =>
      isTrayRequest(request)
        ? { items: [], total: 0, nextCursor: null }
        : new URL(request.url).searchParams.get('cursor')
        ? { items: [card({ jobId: '2', videoFile: 'second.mp4' })], total: 2, nextCursor: null }
        : { items: [card({ jobId: '1', videoFile: 'first.mp4' })], total: 2, nextCursor: 'c2' },
    );
    await renderApp('/jobs?status=completed&q=fir', mock);
    await screen.findByRole('article', { name: 'first' });
    const first = pageCalls(mock);
    expect(first[0]?.url.searchParams.get('status')).toBe('completed');
    expect(first[0]?.url.searchParams.get('search')).toBe('fir');
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await screen.findByRole('article', { name: 'second' });
    expect(pageCalls(mock)[1]?.url.searchParams.get('cursor')).toBe('c2');
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  });
});

describe('the status tabs', () => {
  it('moves and activates the tab with the arrows, wrapping at the ends', async () => {
    const { router } = await renderApp('/jobs', withJobs([card({ jobId: '1001', videoFile: 'street.mp4' })]));
    const all = await screen.findByRole('tab', { name: 'All' });
    const inProgress = screen.getByRole('tab', { name: 'In progress' });
    const completed = screen.getByRole('tab', { name: 'Completed' });
    // The active tab is the single tab stop and is selected.
    expect(all).toHaveAttribute('aria-selected', 'true');
    expect(all).toHaveAttribute('tabindex', '0');
    expect(inProgress).toHaveAttribute('tabindex', '-1');
    // Each tab controls the results panel.
    expect(all).toHaveAttribute('aria-controls', 'jobs-results');
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', 'jobs-tab-all');
    all.focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(inProgress).toHaveAttribute('aria-selected', 'true');
    expect(inProgress).toHaveFocus();
    expect(router.state.location.search).toMatchObject({ status: 'progress' });
    await userEvent.keyboard('{ArrowRight}');
    expect(completed).toHaveAttribute('aria-selected', 'true');
  });
});

describe('live updates', () => {
  it('patches only the matching card in the cached lists', async () => {
    const { queryClient } = await renderApp(
      '/jobs',
      withJobs([
        card({ jobId: '1', status: 'TRACKING', videoFile: 'a.mp4', live: { percent: 42, stage: 'tracking' } }),
        card({ jobId: '2', status: 'TRACKING', videoFile: 'b.mp4', live: { percent: 55, stage: 'tracking' } }),
      ]),
    );
    await screen.findByRole('article', { name: 'a' });
    const untouched = screen.getByRole('article', { name: 'b' });

    patchJobLists(queryClient, { jobId: '1', percent: 73, stage: 'tracking', etaSeconds: 30 });

    await waitFor(() =>
      expect(within(screen.getByRole('article', { name: 'a' })).getByRole('progressbar', { name: 'Tracking · 73%' })).toHaveAttribute('aria-valuenow', '73'),
    );
    expect(screen.getByRole('article', { name: 'b' })).toBe(untouched); // the other card was not re-created
    expect(within(untouched).getByRole('progressbar', { name: 'Tracking · 55%' })).toHaveAttribute('aria-valuenow', '55');
  });

  it('a status event updates the badge', () => {
    const next = applyUpdateToCard(card({ jobId: '1', status: 'TRACKING' }) as never, { jobId: '1', status: 'COMPLETED', percent: 100 });
    expect(next.status).toBe('COMPLETED');
    expect(parseLive(next.live)).toMatchObject({ percent: 100, status: 'COMPLETED' });
  });

  it('keeps fields an update does not mention', () => {
    const base = card({ jobId: '1', status: 'TRACKING', live: { percent: 20, stage: 'tracking', etaSeconds: 40 } }) as never;
    const next = applyUpdateToCard(base, { jobId: '1', percent: 25 });
    expect(parseLive(next.live)).toMatchObject({ percent: 25, stage: 'tracking', etaSeconds: 40 });
    expect(applyUpdateToCard(base, { jobId: 'other', percent: 99 })).toBe(base);
  });

  it('labels stages for people', () => {
    expect(liveLabel({ percent: 0, stage: 'queued' })).toBe('Queued');
    expect(liveLabel({ percent: 0 })).toBe('Starting…');
    expect(liveLabel({ percent: 61.6, stage: 'training' })).toBe('Training 62%');
  });
});

describe('the jobs tray', () => {
  const running = [
    { jobId: '1', kind: 'tracking', state: 'RUNNING', percent: 30, stage: 'tracking' },
    { jobId: '2', kind: 'training', state: 'QUEUED', percent: 0, stage: null },
  ];

  function trayApi(items: unknown[]) {
    const mock = mockApi();
    mock.on('GET', '/api/v1/me/activity', () => ({ items }));
    return mock;
  }

  it('counts the work running in the background, whatever its kind, and lists it with its progress', async () => {
    await renderApp('/jobs', trayApi(running));
    await userEvent.click(await screen.findByRole('button', { name: /2 running/ }));
    const list = screen.getByRole('list', { name: 'Running in the background' });
    expect(within(list).getByRole('link', { name: 'Job#1 · Tracking' })).toHaveAttribute('href', '/jobs/1');
    expect(within(list).getByRole('link', { name: 'Job#2 · Training' })).toBeInTheDocument();
    expect(within(list).getAllByRole('progressbar')).toHaveLength(2);
    expect(within(list).getByText('Training: waiting')).toBeInTheDocument();
  });

  it('is not there when nothing is running', async () => {
    await renderApp('/jobs', trayApi([]));
    await screen.findByRole('navigation', { name: 'Main' });
    expect(screen.queryByRole('button', { name: /running/ })).toBeNull();
  });

  it('follows the live stream: new work appears, finished work goes', async () => {
    const { queryClient } = await renderApp('/jobs', trayApi(running));
    await screen.findByRole('button', { name: /2 running/ });
    await act(async () => {
      patchActivity(queryClient, { jobId: '3', scope: 'quality', percent: 10 });
    });
    expect(await screen.findByRole('button', { name: /3 running/ })).toBeInTheDocument();
    await act(async () => {
      patchActivity(queryClient, { jobId: '3', scope: 'quality', ended: true });
    });
    await waitFor(() => expect(screen.getByRole('button', { name: /2 running/ })).toBeInTheDocument());
  });
});

describe('background work on a card', () => {
  it('shows each kind of work running on the job, and the live stream moves and ends it', async () => {
    const { queryClient } = await renderApp('/jobs', withJobs([card({ jobId: '1001', videoFile: 'street.mp4', activity: [{ kind: 'training', state: 'RUNNING', percent: 40, stage: 'training' }] })]));
    const article = await screen.findByRole('article', { name: 'street' });
    expect(within(article).getByText('Training 40%')).toBeInTheDocument();
    await act(async () => {
      patchJobLists(queryClient, { jobId: '1001', scope: 'training', percent: 55 });
    });
    await waitFor(() => expect(within(article).getByText('Training 55%')).toBeInTheDocument());
    await act(async () => {
      patchJobLists(queryClient, { jobId: '1001', scope: 'training', ended: true });
    });
    await waitFor(() => expect(within(article).queryByText(/Training/)).toBeNull());
  });
});
