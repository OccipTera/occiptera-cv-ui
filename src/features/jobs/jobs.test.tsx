import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { createQueryClient } from '@/app/queryClient.ts';
import { ServicesProvider, type Services } from '@/app/services.tsx';
import { noAuth } from '@/shared/api/auth.ts';
import { createApi } from '@/shared/api/client.ts';
import { UploadManagerProvider } from '@/features/uploads/UploadManagerProvider.tsx';
import type { UploadEntry, UploadManager } from '@/features/uploads/uploadManager.ts';
import { API_BASE, card, renderApp } from '@/test/renderApp.tsx';
import { json, mockApi } from '@/test/mockApi.ts';
import datasetSummary from '@/test/fixtures/dataset-summary.json';
import filesFolder from '@/test/fixtures/dataset-files-folder.json';
import filesTop from '@/test/fixtures/dataset-files-top.json';
import { patchJobLists } from '@/features/realtime/jobUpdates.ts';
import { JobCard } from './JobCard.tsx';
import { JobTable } from './JobTable.tsx';
import { type JobCard as Card, applyUpdateToCard, parseLive } from './model.ts';

function withJobs(items: unknown[], stepCounts?: Record<string, number>) {
  const mock = mockApi();
  mock.on('GET', '/api/v1/jobs', () => ({ items, total: items.length, nextCursor: null, ...(stepCounts ? { stepCounts } : {}) }));
  return mock;
}

/** The frame asks for jobs too (the side panel's latest eight, and the jobs in progress); these helpers tell its requests from the page's. */
const isFrameRequest = (url: URL) => {
  const params = url.searchParams;
  return (params.get('status') === 'progress' && params.get('limit') === '10') || (params.get('limit') === '8' && !params.has('status') && !params.has('search'));
};
const isTrayRequest = (request: Request) => isFrameRequest(new URL(request.url));
const pageCalls = (mock: ReturnType<typeof mockApi>) => mock.callsTo('/api/v1/jobs').filter((call) => !isFrameRequest(call.url));

/** The Jobs page defaults to the table; the card tests ask for the cards view first. */
const showCards = () => window.localStorage.setItem('cvf.jobsView', 'grid');

beforeEach(() => {
  window.localStorage.removeItem('cvf.jobsView');
});

describe('job cards', () => {
  it('shows the name, one status and the object count', async () => {
    showCards();
    await renderApp('/jobs', withJobs([card({ jobId: '1001', videoFile: 'street.mp4', objectsCount: 1 })]));
    const article = await screen.findByRole('article', { name: 'street' });
    expect(within(article).getByText('Ready')).toBeInTheDocument();
    expect(within(article).getByText(/#1001, 1 object/)).toBeInTheDocument();
  });

  it('opens the job from a click and from Enter or Space on the card itself', async () => {
    showCards();
    const { router } = await renderApp('/jobs', withJobs([card({ jobId: '1001', videoFile: 'street.mp4' })]));
    const article = await screen.findByRole('article', { name: 'street' });
    await userEvent.click(article);
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/1001/annotate'));
    await router.navigate({ to: '/jobs' });
    const byEnter = await screen.findByRole('article', { name: 'street' });
    byEnter.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/1001/annotate'));
    await router.navigate({ to: '/jobs' });
    const bySpace = await screen.findByRole('article', { name: 'street' });
    bySpace.focus();
    await userEvent.keyboard(' ');
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/1001/annotate'));
  });

  it('shows the live percent in the status badge, and no progress bar, on a running job', async () => {
    showCards();
    await renderApp(
      '/jobs',
      withJobs([
        card({ jobId: '1', status: 'TRACKING', videoFile: 'a.mp4', live: { percent: 42, stage: 'tracking', etaSeconds: 90 } }),
        card({ jobId: '2', status: 'COMPLETED', videoFile: 'b.mp4' }),
      ]),
    );
    const running = await screen.findByRole('article', { name: 'a' });
    expect(within(running).queryByRole('progressbar')).toBeNull();
    expect(within(running).getByText('Tracking, 42%')).toBeInTheDocument();
    const done = screen.getByRole('article', { name: 'b' });
    expect(within(done).queryByRole('progressbar')).toBeNull();
    expect(within(done).getByText('Ready')).toBeInTheDocument();
  });

  it('shows an unknown status neutrally instead of failing', async () => {
    showCards();
    await renderApp('/jobs', withJobs([card({ status: 'TELEPORTING' })]));
    const article = await screen.findByRole('article');
    expect(within(article).getByText('Draft')).toBeInTheDocument();
  });

  it('says so when there are no jobs', async () => {
    await renderApp('/jobs', withJobs([]));
    expect(await screen.findByRole('heading', { name: 'No job matches' })).toBeInTheDocument();
    expect(screen.getByText('Try another step or search, or drop a video here to start a job.')).toBeInTheDocument();
  });

  it('shows a skeleton of cards while the list loads, only after the short delay', async () => {
    showCards();
    let release!: (response: Response) => void;
    const gate = new Promise<Response>((resolve) => {
      release = resolve;
    });
    const mock = mockApi();
    // The page's own list request is held open; the sidebar's Activity request still answers.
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
    showCards();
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
    showCards();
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
    expect(first[0]?.url.searchParams.get('step')).toBe('published');
    expect(first[0]?.url.searchParams.get('search')).toBe('fir');
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await screen.findByRole('article', { name: 'second' });
    expect(pageCalls(mock)[1]?.url.searchParams.get('cursor')).toBe('c2');
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  });
});

describe('the jobs table', () => {
  it('is the default view: one row per job with the name as a link and the menu in the last cell', async () => {
    await renderApp('/jobs', withJobs([card({ jobId: '1001', videoFile: 'street.mp4', objectsCount: 1 })]));
    expect(screen.queryByRole('article')).toBeNull(); // no cards in the table view
    const row = await screen.findByRole('row', { name: /street/ });
    expect(within(row).getByRole('link', { name: 'street' })).toBeInTheDocument();
    expect(within(row).getByText('Ready')).toBeInTheDocument();
    expect(within(row).getByRole('button', { name: 'More actions for street' })).toBeInTheDocument();
  });

  it('opens the job from a click on the row and from the name link', async () => {
    const { router } = await renderApp('/jobs', withJobs([card({ jobId: '1001', videoFile: 'street.mp4' })]));
    const row = await screen.findByRole('row', { name: /street/ });
    await userEvent.click(within(row).getByText('Ready'));
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/1001/annotate'));
    await router.navigate({ to: '/jobs' });
    // The side panel lists the same job under Jobs; this is the link in the page.
    const link = await within(screen.getByRole('main')).findByRole('link', { name: 'street' });
    await userEvent.click(link);
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/1001/annotate'));
  });

  it('shows the live percent in the status badge, and no progress bar, in the row of a running job', async () => {
    await renderApp(
      '/jobs',
      withJobs([
        card({ jobId: '1', status: 'TRACKING', videoFile: 'a.mp4', live: { percent: 42, stage: 'tracking', etaSeconds: 90 } }),
        card({ jobId: '2', status: 'COMPLETED', videoFile: 'b.mp4' }),
      ]),
    );
    const running = await screen.findByRole('row', { name: /^a #1/ });
    expect(within(running).queryByRole('progressbar')).toBeNull();
    expect(within(running).getByText('Tracking, 42%')).toBeInTheDocument();
    const done = screen.getByRole('row', { name: /^b #2/ });
    expect(within(done).queryByRole('progressbar')).toBeNull();
    expect(within(done).getByText('Ready')).toBeInTheDocument();
  });
});

describe('the filter strip', () => {
  const counts = { needs_video: 1, needs_boxes: 2, ready_to_track: 1, tracking: 1, to_review: 1, ready_to_publish: 1, published: 2 };

  it('shows a count per step, All jobs the sum, and the chosen filter pressed', async () => {
    const { router } = await renderApp('/jobs', withJobs([card({ jobId: '1001', videoFile: 'street.mp4' })], counts));
    const group = await screen.findByRole('group', { name: 'Filter by next step' });
    await waitFor(() => expect(within(group).getByRole('button', { name: /All jobs/ })).toHaveTextContent('9'));
    expect(within(group).getByRole('button', { name: /Needs boxes/ })).toHaveTextContent('2');
    expect(within(group).getByRole('button', { name: /All jobs/ })).toHaveAttribute('aria-pressed', 'true');
    const tracking = within(group).getByRole('button', { name: /Tracking/ });
    await userEvent.click(tracking);
    expect(tracking).toHaveAttribute('aria-pressed', 'true');
    expect(router.state.location.search).toMatchObject({ status: 'tracking' });
  });

  it('pressing the chosen filter again goes back to All jobs', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/jobs', (request) => {
      if (isTrayRequest(request)) return { items: [], total: 0, nextCursor: null };
      return { items: [card({ jobId: '1001', videoFile: 'street.mp4' })], total: 1, nextCursor: null, stepCounts: counts };
    });
    const { router } = await renderApp('/jobs', mock);
    const group = await screen.findByRole('group', { name: 'Filter by next step' });
    const tracking = within(group).getByRole('button', { name: /Tracking/ });
    await userEvent.click(tracking);
    await waitFor(() => expect(pageCalls(mock).at(-1)?.url.searchParams.get('step')).toBe('tracking'));
    await userEvent.click(tracking);
    await waitFor(() => expect(pageCalls(mock).at(-1)?.url.searchParams.has('step')).toBe(false));
    expect(router.state.location.search).toMatchObject({ status: 'all' });
  });

  it('shows placeholders, not zeroes, until the counts are in', async () => {
    showCards();
    let release!: (response: Response) => void;
    const gate = new Promise<Response>((resolve) => {
      release = resolve;
    });
    const mock = mockApi();
    mock.on('GET', '/api/v1/jobs', (request) => (isTrayRequest(request) ? { items: [], total: 0, nextCursor: null } : gate));
    vi.useFakeTimers();
    try {
      await renderApp('/jobs', mock);
      act(() => {
        vi.advanceTimersByTime(300);
      });
      expect(document.querySelectorAll('.jobs-step-count--skeleton')).toHaveLength(8);
    } finally {
      vi.useRealTimers();
    }
    release(json({ items: [card({ jobId: '1001', videoFile: 'street.mp4' })], total: 1, nextCursor: null, stepCounts: counts }));
    await screen.findByRole('group', { name: 'Filter by next step' });
    await waitFor(() => expect(document.querySelectorAll('.jobs-step-count--skeleton')).toHaveLength(0));
  });

  it('follows the search: the counts are the ones the search finds', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/jobs', (request) => {
      if (isTrayRequest(request)) return { items: [], total: 0, nextCursor: null };
      const search = new URL(request.url).searchParams.get('search');
      return search
        ? { items: [], total: 0, nextCursor: null, stepCounts: { needs_video: 0, needs_boxes: 0, ready_to_track: 0, tracking: 0, to_review: 0, ready_to_publish: 0, published: 0 } }
        : { items: [card({ jobId: '1001', videoFile: 'street.mp4' })], total: 1, nextCursor: null, stepCounts: counts };
    });
    await renderApp('/jobs', mock);
    const group = await screen.findByRole('group', { name: 'Filter by next step' });
    await waitFor(() => expect(within(group).getByRole('button', { name: /All jobs/ })).toHaveTextContent('9'));
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search jobs' }), 'zz');
    await waitFor(() => expect(within(group).getByRole('button', { name: /All jobs/ })).toHaveTextContent('0'));
  });
});

describe('old address values', () => {
  it('opens the nearest new filter and replaces the address, without an error', async () => {
    const cases: Array<[string, string]> = [
      ['progress', 'tracking'],
      ['completed', 'published'],
      ['draft', 'needs_boxes'],
      ['failed', 'all'],
      ['cancelled', 'all'],
      ['nonsense', 'all'],
    ];
    for (const [old, next] of cases) {
      const mock = mockApi();
      mock.on('GET', '/api/v1/jobs', (request) => {
        if (isTrayRequest(request)) return { items: [], total: 0, nextCursor: null };
        return { items: [], total: 0, nextCursor: null, stepCounts: {} };
      });
      const { router } = await renderApp(`/jobs?status=${old}`, mock);
      await waitFor(() => expect(router.state.location.search).toMatchObject({ status: next }));
      await waitFor(() => expect(pageCalls(mock).at(-1)?.url.searchParams.get('step')).toBe(next === 'all' ? null : next));
    }
  });
});

describe('the jobs page', () => {
  it('has the heading with the count, a search box, the filter strip and a view choice', async () => {
    await renderApp('/jobs', withJobs([card({ jobId: '1001', videoFile: 'street.mp4' })]));
    expect(await screen.findByRole('heading', { level: 1, name: 'Jobs' })).toBeInTheDocument();
    await screen.findByRole('row', { name: /street/ }); // the list has loaded
    expect(screen.getByRole('searchbox', { name: 'Search jobs' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Filter by next step' })).toBeInTheDocument();
    expect(screen.getByRole('radiogroup', { name: 'View' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New job' })).toBeInTheDocument();
    expect(screen.queryByRole('article')).toBeNull();
  });

  it('switches to the cards view and remembers it', async () => {
    const mock = withJobs([card({ jobId: '1001', videoFile: 'street.mp4' })]);
    await renderApp('/jobs', mock);
    await screen.findByRole('row', { name: /street/ });
    const view = screen.getByRole('radiogroup', { name: 'View' });
    expect(within(view).getByRole('radio', { name: 'Table' })).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(within(view).getByRole('radio', { name: 'Cards' }));
    expect(await screen.findByRole('article', { name: 'street' })).toBeInTheDocument();
    expect(window.localStorage.getItem('cvf.jobsView')).toBe('grid');
  });

  it('searches by name or id as the person types', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/jobs', (request) => {
      if (isTrayRequest(request)) return { items: [], total: 0, nextCursor: null };
      const search = new URL(request.url).searchParams.get('search');
      return { items: search ? [card({ jobId: '2', videoFile: 'second.mp4' })] : [card({ jobId: '1', videoFile: 'first.mp4' }), card({ jobId: '2', videoFile: 'second.mp4' })], total: search ? 1 : 2, nextCursor: null };
    });
    await renderApp('/jobs', mock);
    await screen.findByRole('row', { name: /first/ });
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search jobs' }), 'sec');
    await waitFor(() => expect(pageCalls(mock).at(-1)?.url.searchParams.get('search')).toBe('sec'));
    expect(await screen.findByRole('row', { name: /second/ })).toBeInTheDocument();
    expect(screen.queryByRole('row', { name: /first/ })).toBeNull();
  });
});

describe('the card menu', () => {
  it('has the four actions, and hides Export files for a job without a video', async () => {
    showCards();
    await renderApp(
      '/jobs',
      withJobs([
        card({ jobId: '1', videoFile: 'a.mp4' }),
        card({ jobId: '2', videoFile: null, status: 'DRAFT', draft: true }),
      ]),
    );
    const withVideo = await screen.findByRole('article', { name: 'a' });
    await userEvent.click(within(withVideo).getByRole('button', { name: 'More actions for a' }));
    expect(await screen.findByRole('menuitem', { name: 'Rename' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Export files' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Copy job id' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Delete job…' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    const withoutVideo = screen.getByRole('article', { name: 'Job 2' });
    await userEvent.click(within(withoutVideo).getByRole('button', { name: 'More actions for Job 2' }));
    expect(await screen.findByRole('menuitem', { name: 'Rename' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Export files' })).toBeNull();
    expect(screen.getByRole('menuitem', { name: 'Copy job id' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Delete job…' })).toBeInTheDocument();
  });

  it('copies the job id to the clipboard', async () => {
    showCards();
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    try {
      await renderApp('/jobs', withJobs([card({ jobId: '1001', videoFile: 'street.mp4' })]));
      const article = await screen.findByRole('article', { name: 'street' });
      await userEvent.click(within(article).getByRole('button', { name: 'More actions for street' }));
      await userEvent.click(await screen.findByRole('menuitem', { name: 'Copy job id' }));
      expect(writeText).toHaveBeenCalledWith('1001');
      expect(await screen.findByText('Job id copied.')).toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('renames a job: reads it for its ETag, then sends the new name with it as If-Match', async () => {
    showCards();
    const mock = mockApi();
    mock.on('GET', '/api/v1/jobs', () => ({ items: [card({ jobId: '7', videoFile: 'old.mp4' })], total: 1, nextCursor: null }));
    mock.on('GET', '/api/v1/jobs/:id', () =>
      json({ job: { jobId: '7', videoFile: 'old.mp4' }, workflow: { steps: { annotate: 'available' }, unlockedUpTo: 'annotate' } }, 200, { etag: 'W/"7-abc"' }),
    );
    let patchBody: unknown;
    let patchIfMatch: string | null = null;
    mock.on('PATCH', '/api/v1/jobs/:id', async (request) => {
      patchIfMatch = request.headers.get('If-Match');
      patchBody = await request.json();
      return json({ job: { jobId: '7', videoFile: 'old.mp4', name: 'New name' } });
    });
    await renderApp('/jobs', mock);
    const article = await screen.findByRole('article', { name: 'old' });
    await userEvent.click(within(article).getByRole('button', { name: 'More actions for old' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Rename' }));
    const dialog = await screen.findByRole('dialog', { name: 'Rename job' });
    const field = within(dialog).getByLabelText('Job name');
    expect(field).toHaveValue('old');
    await userEvent.clear(field);
    await userEvent.type(field, 'New name');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(patchBody).toBeTruthy());
    expect(patchBody).toEqual({ name: 'New name' });
    expect(patchIfMatch).toBe('W/"7-abc"');
    expect(mock.callsTo('/api/v1/jobs/7').filter((call) => call.method === 'GET').length).toBeGreaterThan(0);
    expect(await screen.findByText('Job renamed.')).toBeInTheDocument();
  });
});

describe('live updates', () => {
  it('patches only the matching card in the cached lists', async () => {
    showCards();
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

    await waitFor(() => expect(within(screen.getByRole('article', { name: 'a' })).getByText('Tracking, 73%')).toBeInTheDocument());
    expect(screen.getByRole('article', { name: 'b' })).toBe(untouched); // the other card was not re-created
    expect(within(untouched).getByText('Tracking, 55%')).toBeInTheDocument();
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

});

describe('the state line of a card', () => {
  it('names the machine a run is on, and moves with the live stream', async () => {
    showCards();
    const { queryClient } = await renderApp(
      '/jobs',
      withJobs([card({ jobId: '1001', status: 'TRACKING', videoFile: 'street.mp4', live: { percent: 42, stage: 'tracking', placement: { type: 'machine', machineName: 'DESKTOP-1', requested: 'any' } } })]),
    );
    const article = await screen.findByRole('article', { name: 'street' });
    expect(within(article).getByText('Tracking, 42% · DESKTOP-1')).toBeInTheDocument();
    await act(async () => {
      patchJobLists(queryClient, { jobId: '1001', percent: 55 });
    });
    await waitFor(() => expect(within(article).getByText('Tracking, 55% · DESKTOP-1')).toBeInTheDocument());
  });

  it('says Tracking failed or Tracking stopped in place of the normal text', async () => {
    showCards();
    await renderApp(
      '/jobs',
      withJobs([
        card({ jobId: '1', name: 'bad', status: 'FAILED', videoFile: 'a.mp4' }),
        card({ jobId: '2', name: 'stopped', status: 'CANCELLED', videoFile: 'b.mp4' }),
      ]),
    );
    expect(within(await screen.findByRole('article', { name: 'bad' })).getByText('Tracking failed')).toBeInTheDocument();
    expect(within(screen.getByRole('article', { name: 'stopped' })).getByText('Tracking stopped')).toBeInTheDocument();
  });

  it('counts the flagged frames left as frames to review', async () => {
    showCards();
    await renderApp('/jobs', withJobs([card({ jobId: '1', name: 'review', status: 'COMPLETED', videoFile: 'a.mp4', flaggedPending: 197, step: 'to_review' })]));
    const article = await screen.findByRole('article', { name: 'review' });
    expect(within(article).getByText('197 frames to review')).toBeInTheDocument();
  });
});

describe('the table rows', () => {
  it('shows the dataset and version with changed since, the created date with the last opened as a tooltip, and the next-step button', async () => {
    const { router } = await renderApp(
      '/jobs',
      withJobs([
        card({
          jobId: '7',
          name: 'traffic',
          videoFile: 'a.mp4',
          step: 'published',
          published: { datasetId: 'ds_1', datasetName: 'Street', versionId: 'dsv_1', versionName: 'v1', versionNumber: 1, changedSince: true },
          lastAccessedAt: new Date(Date.now() - 86_400_000).toISOString(),
        }),
      ]),
    );
    const row = await screen.findByRole('row', { name: /traffic/ });
    expect(within(row).getByRole('link', { name: 'Street' })).toHaveAttribute('href', '/datasets/ds_1?version=dsv_1');
    expect(within(row).getByText('v1, changed since')).toBeInTheDocument();
    expect(within(row).getByTitle(/Last opened/)).toBeInTheDocument();
    await userEvent.click(within(row).getByRole('button', { name: 'Open dataset, traffic' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/datasets/ds_1'));
  });

  it('names the next step by the card\'s step and opens where it lives', async () => {
    const { router } = await renderApp(
      '/jobs',
      withJobs([
        card({ jobId: '1', name: 'boxes', videoFile: 'a.mp4', step: 'needs_boxes' }),
        card({ jobId: '2', name: 'publish', videoFile: 'b.mp4', step: 'ready_to_publish' }),
        card({ jobId: '3', name: 'video', videoFile: null, status: 'COMPLETED', step: 'needs_video' }),
      ]),
    );
    await userEvent.click(within(await screen.findByRole('row', { name: /boxes/ })).getByRole('button', { name: 'Annotate, boxes' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/1/annotate'));
    await router.navigate({ to: '/jobs' });
    await userEvent.click(within(await screen.findByRole('row', { name: /publish/ })).getByRole('button', { name: 'Publish, publish' }));
    await waitFor(() => expect(router.state.location.search).toMatchObject({ publish: true }));
    await router.navigate({ to: '/jobs' });
    await userEvent.click(within(await screen.findByRole('row', { name: /video/ })).getByRole('button', { name: 'Choose video, video' }));
    // The job index opens the job where it was left; with no workspace mocked it lands on its first step.
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/jobs\/3/));
  });

  it('offers no next-step button while the job uploads in this tab', async () => {
    await renderWithManager(
      <JobTable cards={[jobCard({ jobId: '1001', videoFile: null, name: 'street', step: 'needs_video' })]} />,
      stubManager([uploadEntry({ jobId: '1001', phase: 'uploading', sent: 43, total: 100 })]),
    );
    const row = screen.getByRole('row', { name: /#1001/ });
    expect(within(row).queryByRole('button', { name: /Choose video/ })).toBeNull();
    expect(within(row).getByText('Uploading 43%')).toBeInTheDocument();
  });

  it('fills the three bars from the step: the step in progress at the live percent', async () => {
    await renderApp('/jobs', withJobs([card({ jobId: '1', name: 'run', status: 'TRACKING', videoFile: 'a.mp4', step: 'tracking', live: { percent: 42, stage: 'tracking' } })]));
    const row = await screen.findByRole('row', { name: /run/ });
    const bar = within(row).getByRole('img', { name: /Annotate, Track, Review/ });
    const fills = [...bar.querySelectorAll<HTMLElement>(':scope > span > i')].map((node) => node.style.width);
    expect(fills).toEqual(['100%', '42%', '0%']);
    expect(bar.querySelectorAll<HTMLElement>(':scope > span[data-live="true"]')).toHaveLength(1);
  });
});

describe('the overview page', () => {
  function homeServer() {
    const mock = mockApi();
    mock.on('GET', '/api/v1/jobs', (request) => {
      const params = new URL(request.url).searchParams;
      if (params.get('status') === 'progress' && params.get('limit') === '10') return { items: [], total: 0, nextCursor: null };
      return {
        items: [
          card({ jobId: '1', videoFile: 'street.mp4', name: 'Street cars', status: 'COMPLETED' }),
          card({ jobId: '2', videoFile: 'harbour.mp4', name: 'Harbour', status: 'TRACKING', live: { percent: 42, stage: 'tracking' } }),
        ],
        total: 2,
        nextCursor: null,
        stats: { jobs: 2, objectsLabeled: 12, framesReviewed: 30 },
      };
    });
    mock.on('GET', '/api/v1/me/activity', () => ({
      items: [{ jobId: '2', jobName: 'Harbour', kind: 'tracking', state: 'RUNNING', percent: 42, runId: 'run-1', ended: false, cancellable: true }],
    }));
    mock.on('GET', '/api/v1/me/notifications', () => ({
      items: [
        { id: 'n1', type: 'training.completed', level: 'success', title: 'Training finished', body: '', createdAt: '2026-11-20T09:00:00+00:00', readAt: null, source: { jobId: '1' } },
        { id: 'n2', type: 'tracking.failed', level: 'error', title: 'Tracking failed', body: 'Out of memory.', createdAt: '2026-11-19T09:00:00+00:00', readAt: '2026-11-19T10:00:00+00:00', source: { jobId: '1' } },
      ],
      unreadCount: 1,
      nextCursor: null,
    }));
    mock.on('GET', '/api/v1/runs', () => ({ items: [] }));
    mock.on('GET', '/api/v1/datasets', () => ({
      items: [
        {
          datasetId: 'ds_1', name: 'Street', createdAt: '2026-11-10T10:00:00+00:00', updatedAt: '2026-11-18T10:00:00+00:00', sourceJobIds: ['1'], sourceVideo: 'street.mp4', jobDeleted: false, versionCount: 1, frameCount: 240, classCounts: { '0': 10 }, outputsCount: 1,
          newestVersion: { versionId: 'dsv_1', jobId: '1', datasetId: 'ds_1', number: 1, name: 'v1', state: 'ready', createdAt: '2026-11-18T10:00:00+00:00' },
        },
      ],
    }));
    mock.on('GET', '/api/v1/models', () => [
      { runId: 'train-a', jobId: '1', datasetId: 'ds_1', datasetName: 'Street', versionId: 'dsv_1', versionName: 'v1', versionNumber: 1, modelId: 'yolov8n', startedAt: '2026-11-19T10:00:00+00:00', finishedAt: '2026-11-19T11:00:00+00:00', finalMetrics: { map50: 0.712 } },
    ]);
    return mock;
  }

  it('shows the stage strip, the continue working cards and what is running', async () => {
    const mock = homeServer();
    mock.on('GET', '/api/v1/runs', () => ({
      items: [
        { runId: 'done-1', jobId: '1', kind: 'training', state: 'COMPLETED', percent: 100, ended: true, title: '', jobName: 'Street cars', datasetName: 'Street', versionName: 'v1', score: 0.712, scoreName: 'mAP50', finishedAt: '2026-11-20T09:00:00+00:00' },
      ],
    }));
    await renderApp('/', mock);
    expect(await screen.findByRole('heading', { level: 1, name: 'Home' })).toBeInTheDocument();

    const stages = screen.getByRole('navigation', { name: 'Stages' });
    expect(within(stages).getByRole('link', { name: /Jobs/ })).toHaveAttribute('href', '/jobs?status=all&q=');
    expect(within(stages).getByRole('link', { name: /Datasets/ })).toHaveAttribute('href', '/datasets');
    expect(within(stages).getByRole('link', { name: /Models/ })).toHaveAttribute('href', '/models');
    // Each cell carries its count and, when the API gives one, its small line of real data.
    expect(within(stages).getByText('2')).toBeInTheDocument();
    expect(stages).toHaveTextContent('12 objects labeled');
    expect(stages).toHaveTextContent('240 frames');
    expect(stages).toHaveTextContent('Newest: yolov8n');

    const recent = screen.getByRole('region', { name: 'Continue working' });
    const viewAll = within(recent).getByRole('link', { name: 'All jobs' });
    expect(viewAll.getAttribute('href')).toMatch(/^\/jobs/);
    expect(within(recent).getByRole('button', { name: 'Upload a new video' })).toBeInTheDocument();
    expect(within(recent).getByRole('article', { name: 'Street cars' })).toBeInTheDocument();
    expect(within(recent).getByRole('article', { name: 'Harbour' })).toBeInTheDocument();

    const runs = screen.getByRole('region', { name: 'Runs' });
    // The card opens on the tab that has the work: Running while something runs.
    expect(within(runs).getByRole('button', { name: /Running 1/ })).toHaveAttribute('aria-pressed', 'true');
    expect(within(runs).getByText('Harbour')).toBeInTheDocument();
    // The running row carries its progress: the percent and a bar.
    expect(within(runs).getByText('42%')).toBeInTheDocument();
    expect(within(runs).getByRole('button', { name: 'Stop Tracking' })).toBeInTheDocument();
    // The Recent tab lists the ended runs of /api/v1/runs.
    await userEvent.click(within(runs).getByRole('button', { name: 'Recent' }));
    expect(await within(runs).findByText(/Result ready/)).toBeInTheDocument();

    const datasets = screen.getByRole('region', { name: 'Latest datasets' });
    expect(within(datasets).getByRole('link', { name: 'Street' })).toBeInTheDocument();

    const models = screen.getByRole('region', { name: 'Latest models' });
    expect(within(models).getByRole('link', { name: 'yolov8n' })).toBeInTheDocument();
  });

  it('links each running row to where that work is done', async () => {
    const mock = homeServer();
    mock.on('GET', '/api/v1/me/activity', () => ({
      items: [
        { jobId: '2', jobName: 'Harbour', kind: 'tracking', state: 'RUNNING', percent: 42, runId: 'run-1', ended: false, cancellable: true },
        { jobId: '3', jobName: 'Bridge', kind: 'quality', state: 'RUNNING', percent: 10, runId: 'run-2', ended: false, cancellable: true },
        { jobId: '4', jobName: 'Tunnel', kind: 'prediction', state: 'RUNNING', percent: 10, runId: 'run-4', ended: false, cancellable: true },
        { jobId: '1', jobName: 'Street cars', kind: 'publish', state: 'RUNNING', percent: 0, runId: 'run-3', ended: false, cancellable: false, datasetId: 'ds_1', datasetName: 'Street', versionId: 'dsv_1', versionName: 'v1' },
      ],
    }));
    await renderApp('/', mock);
    const runs = await screen.findByRole('region', { name: 'Runs' });
    expect(within(runs).getByRole('link', { name: 'Open Tracking' })).toHaveAttribute('href', '/jobs/2/track');
    expect(within(runs).getByRole('link', { name: 'Open Quality check' })).toHaveAttribute('href', '/jobs/3/review');
    expect(within(runs).getByRole('link', { name: 'Open Publish' })).toHaveAttribute('href', '/datasets/ds_1?version=dsv_1');
    // A try-out's entry names no model run and no prediction, so its Open goes to the Models list.
    expect(within(runs).getByText('Trying a model')).toBeInTheDocument();
    expect(within(runs).getByRole('link', { name: 'Open Trying a model' })).toHaveAttribute('href', '/models');
  });

  it('reads the training worker\'s mAP50 key for a model score', async () => {
    const mock = homeServer();
    mock.on('GET', '/api/v1/models', () => [
      { runId: 'train-b', jobId: '2', datasetId: 'ds_1', datasetName: 'Street', versionId: 'dsv_1', versionName: 'v1', versionNumber: 1, modelId: 'yolov8s', startedAt: '2026-11-19T10:00:00+00:00', finishedAt: '2026-11-19T11:00:00+00:00', finalMetrics: { val_mAP50: 0.62 } },
    ]);
    await renderApp('/', mock);
    const models = await screen.findByRole('region', { name: 'Latest models' });
    expect(within(models).getByText('0.62')).toBeInTheDocument();
  });

  it('shows a classifier\'s top-1 accuracy as its score', async () => {
    const mock = homeServer();
    mock.on('GET', '/api/v1/models', () => [
      { runId: 'train-k', jobId: '2', datasetId: 'ds_1', datasetName: 'Street', versionId: 'dsv_1', versionName: 'v1', versionNumber: 1, modelId: 'resnet18', startedAt: '2026-11-19T10:00:00+00:00', finishedAt: '2026-11-19T11:00:00+00:00', finalMetrics: { val_top1_accuracy: 0.92 } },
    ]);
    await renderApp('/', mock);
    const models = await screen.findByRole('region', { name: 'Latest models' });
    expect(within(models).getByText('0.92')).toBeInTheDocument();
    expect(within(models).getByRole('cell', { name: 'Top-1 accuracy 0.92' })).toBeInTheDocument();
  });

  it('opens the job from a card in Continue working', async () => {
    const { router } = await renderApp('/', homeServer());
    const recent = await screen.findByRole('region', { name: 'Continue working' });
    await userEvent.click(within(recent).getByRole('article', { name: 'Street cars' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/1/annotate'));
  });

  it('opens the New job dialog from the upload tile and from the page header', async () => {
    await renderApp('/', homeServer());
    const recent = await screen.findByRole('region', { name: 'Continue working' });
    await userEvent.click(within(recent).getByRole('button', { name: 'Upload a new video' }));
    expect(await screen.findByRole('dialog', { name: 'New job' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('button', { name: 'New job' }));
    expect(await screen.findByRole('dialog', { name: 'New job' })).toBeInTheDocument();
  });

  it('names a running publish by its dataset and version, and offers no Stop when it cannot be cancelled', async () => {
    const mock = homeServer();
    mock.on('GET', '/api/v1/me/activity', () => ({
      items: [{ jobId: '1', jobName: 'Street cars', kind: 'publish', state: 'PUBLISHING', percent: 50, runId: 'pub-1', ended: false, datasetName: 'Street cars', versionName: 'v2' }],
    }));
    await renderApp('/', mock);
    const runs = await screen.findByRole('region', { name: 'Runs' });
    // The publish is named by its dataset and version, with its kind line.
    expect(within(runs).getByText('Street cars v2 · Street cars')).toBeInTheDocument();
    expect(within(runs).getByText('Publish')).toBeInTheDocument();
    // A publish cannot be stopped from here: no Stop button.
    expect(within(runs).queryByRole('button', { name: /Stop/ })).toBeNull();
  });

  it('keeps the upload tile and the New job button when there are no jobs', async () => {
    const mock = mockApi();
    await renderApp('/', mock);
    expect(await screen.findByRole('heading', { level: 1, name: 'Home' })).toBeInTheDocument();
    const recent = screen.getByRole('region', { name: 'Continue working' });
    expect(within(recent).getByRole('button', { name: 'Upload a new video' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New job' })).toBeInTheDocument();
    expect(within(recent).queryByRole('article')).toBeNull();
  });
});

describe('the Runs and Compute cards', () => {
  /** Home with the given running entries and machines. */
  function homeWith(activity: unknown[], machines: unknown[] = []) {
    const mock = mockApi();
    mock.on('GET', '/api/v1/me/activity', () => ({ items: activity }));
    mock.on('GET', '/api/v1/runs', () => ({ items: [] }));
    mock.on('GET', '/api/v1/compute/machines', () => ({ items: machines }));
    return mock;
  }

  it('opens on Recent when nothing is running, and the Running tab says what to do', async () => {
    await renderApp('/', homeWith([]));
    const runs = await screen.findByRole('region', { name: 'Runs' });
    expect(within(runs).getByRole('button', { name: 'Recent' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(within(runs).getByRole('button', { name: /Running 0/ }));
    expect(within(runs).getByText('Nothing is running. Start tracking from a job, or train a model from a dataset.')).toBeInTheDocument();
  });

  it('offers the All runs link to the Runs page', async () => {
    await renderApp('/', homeWith([]));
    const runs = await screen.findByRole('region', { name: 'Runs' });
    expect(within(runs).getByRole('link', { name: 'All runs' })).toHaveAttribute('href', '/runs');
  });

  it('shows Stop only on the cancellable rows and posts the cancel call of its kind', async () => {
    const mock = homeWith([
      { runId: 't1', jobId: '2', jobName: 'Harbour', kind: 'tracking', state: 'RUNNING', percent: 42, ended: false, cancellable: true },
      { runId: 'tr1', jobId: '2', jobName: 'Harbour', kind: 'training', state: 'RUNNING', percent: 10, ended: false, cancellable: false },
      { runId: 'e1', jobId: '2', jobName: 'Harbour', kind: 'evaluation', state: 'RUNNING', percent: 10, ended: false, cancellable: true, datasetId: 'ds_1', versionId: 'dsv_1' },
    ]);
    const cancelCalls: string[] = [];
    mock.on('POST', '/api/v1/jobs/:jobId/tracking-runs/:runId/cancel', (_request, params) => {
      cancelCalls.push(`tracking:${params.jobId}:${params.runId}`);
      return { state: 'CANCELLING' };
    });
    mock.on('POST', '/api/v1/training-runs/:runId/cancel', (_request, params) => {
      cancelCalls.push(`training:${params.runId}`);
      return { state: 'CANCELLING' };
    });
    mock.on('POST', '/api/v1/datasets/:datasetId/versions/:versionId/evaluations/:evaluationId/cancel', (_request, params) => {
      cancelCalls.push(`evaluation:${params.datasetId}:${params.versionId}:${params.evaluationId}`);
      return { state: 'CANCELLING' };
    });
    await renderApp('/', mock);
    const runs = await screen.findByRole('region', { name: 'Runs' });
    expect(within(runs).getByRole('button', { name: 'Stop Tracking' })).toBeInTheDocument();
    expect(within(runs).getByRole('button', { name: 'Stop Evaluation' })).toBeInTheDocument();
    expect(within(runs).queryByRole('button', { name: 'Stop Training' })).toBeNull();
    await userEvent.click(within(runs).getByRole('button', { name: 'Stop Tracking' }));
    await waitFor(() => expect(cancelCalls).toContain('tracking:2:t1'));
    await userEvent.click(within(runs).getByRole('button', { name: 'Stop Evaluation' }));
    await waitFor(() => expect(cancelCalls).toContain('evaluation:ds_1:dsv_1:e1'));
  });

  it('opens a failed Recent row on its run', async () => {
    const mock = homeWith([]);
    mock.on('GET', '/api/v1/runs', () => ({
      items: [
        { runId: 'e9', jobId: '2', jobName: 'Harbour', kind: 'evaluation', state: 'FAILED', percent: 0, ended: true, title: '', error: 'out of memory', datasetId: 'ds_1', versionId: 'dsv_1', evaluationId: 'ev9', finishedAt: '2026-11-20T09:00:00+00:00' },
      ],
    }));
    await renderApp('/', mock);
    const runs = await screen.findByRole('region', { name: 'Runs' });
    // With nothing running the card opens on Recent, and the failed row says why.
    expect(await within(runs).findByText(/Failed: out of memory/)).toBeInTheDocument();
    expect(within(runs).getByRole('link', { name: 'Open Evaluation' })).toHaveAttribute('href', '/datasets/ds_1/dsv_1/evaluate-model?evaluation=ev9');
  });

  it('shows an offline machine with its last seen and the current work of an online one', async () => {
    const mock = homeWith(
      [{ runId: 'tr1', jobId: '2', jobName: 'yolo26n', kind: 'training', state: 'RUNNING', percent: 10, ended: false, cancellable: false }],
      [
        { machineId: 'm1', name: 'DESKTOP', os: 'windows', connectorVersion: '0.1.0', online: true, status: 'idle', lastSeenAt: null, gpus: [{ name: 'NVIDIA GeForce RTX 3090', vramMb: 24576, freeVramMb: 21504, disabled: false }], currentRun: { jobId: '2', kind: 'training.run', runId: 'tr1', deviceId: null } },
        { machineId: 'm2', name: 'LAPTOP', os: 'linux', connectorVersion: '0.1.0', online: false, status: 'offline', lastSeenAt: new Date(Date.now() - 2 * 3_600_000).toISOString(), gpus: [{ name: 'RTX 3090', vramMb: 24576, freeVramMb: null, disabled: false }], currentRun: null },
      ],
    );
    await renderApp('/', mock);
    const compute = await screen.findByRole('region', { name: 'Compute' });
    expect(await within(compute).findByText('DESKTOP')).toBeInTheDocument();
    expect(within(compute).getByText('Online')).toBeInTheDocument();
    expect(within(compute).getByText('21 GB free of 24')).toBeInTheDocument();
    // The machine's current work is named from the running list entry whose run id matches; the cloud row shows the same work (the entry has no placement).
    expect(within(compute).getAllByText('Training yolo26n')).toHaveLength(2);
    expect(within(compute).getByText(/Offline, last seen/)).toBeInTheDocument();
    expect(within(compute).getByText('24 GB')).toBeInTheDocument();
  });

  it('switches the tabs by keyboard', async () => {
    await renderApp('/', homeWith([]));
    const runs = await screen.findByRole('region', { name: 'Runs' });
    const runningTab = within(runs).getByRole('button', { name: /Running 0/ });
    runningTab.focus();
    await userEvent.keyboard('{Enter}');
    expect(runningTab).toHaveAttribute('aria-pressed', 'true');
    expect(within(runs).getByText('Nothing is running. Start tracking from a job, or train a model from a dataset.')).toBeInTheDocument();
  });
});

describe('the home page job cards', () => {
  /** Home with the given job cards and nothing else in the lists: no running work, no datasets, no models. */
  function homeWithCards(cards: unknown[]) {
    const mock = mockApi();
    mock.on('GET', '/api/v1/jobs', (request) => {
      const params = new URL(request.url).searchParams;
      if (params.get('status') === 'progress' && params.get('limit') === '10') return { items: [], total: 0, nextCursor: null };
      return { items: cards, total: cards.length, nextCursor: null, stats: { jobs: cards.length, objectsLabeled: 0, framesReviewed: 0 } };
    });
    mock.on('GET', '/api/v1/me/activity', () => ({ items: [] }));
    mock.on('GET', '/api/v1/me/notifications', () => ({ items: [], unreadCount: 0, nextCursor: null }));
    mock.on('GET', '/api/v1/datasets', () => ({ items: [] }));
    mock.on('GET', '/api/v1/models', () => []);
    return mock;
  }

  it('marks the three steps done, next and not yet in words, and offers a button for the next step', async () => {
    await renderApp(
      '/',
      homeWithCards([
        card({ jobId: '1', name: 'tracking job', status: 'TRACKING', step: 'tracking', live: { percent: 42, stage: 'tracking' } }),
        card({ jobId: '2', name: 'draft job', status: 'DRAFT', draft: true, step: 'needs_boxes' }),
        card({ jobId: '3', name: 'published job', status: 'COMPLETED', step: 'published' }),
        card({ jobId: '4', name: 'stepless job', status: 'COMPLETED' }),
      ]),
    );
    const recent = await screen.findByRole('region', { name: 'Continue working' });

    const tracking = within(recent).getByRole('article', { name: 'tracking job' });
    expect(within(tracking).getByText('Annotate')).toBeInTheDocument();
    expect(within(tracking).getByText('done')).toBeInTheDocument();
    expect(within(tracking).getByText('next')).toBeInTheDocument();
    expect(within(tracking).getByText('not yet')).toBeInTheDocument();
    expect(within(tracking).getByRole('button', { name: 'View tracking' })).toBeInTheDocument();

    const draft = within(recent).getByRole('article', { name: 'draft job' });
    expect(within(draft).getByText('Annotate')).toBeInTheDocument();
    expect(within(draft).getByText('next')).toBeInTheDocument();
    expect(within(draft).getByRole('button', { name: 'Start annotating' })).toBeInTheDocument();

    const published = within(recent).getByRole('article', { name: 'published job' });
    expect(within(published).getAllByText('done')).toHaveLength(3);
    expect(within(published).queryByRole('button', { name: /View tracking|Start annotating|Continue review/ })).toBeNull();

    // A card with no step shows its status and no steps: it guesses nothing.
    const stepless = within(recent).getByRole('article', { name: 'stepless job' });
    expect(within(stepless).getByText('Ready')).toBeInTheDocument();
    expect(within(stepless).queryByText('Annotate')).toBeNull();
  });

  it('opens the next step from the button, by mouse and by keyboard', async () => {
    const { router } = await renderApp('/', homeWithCards([card({ jobId: '5', name: 'to review', status: 'COMPLETED', step: 'to_review' })]));
    const recent = await screen.findByRole('region', { name: 'Continue working' });
    const article = within(recent).getByRole('article', { name: 'to review' });
    const button = within(article).getByRole('button', { name: 'Continue review' });
    await userEvent.click(button);
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/5/review'));
    await router.navigate({ to: '/' });
    const again = within(await screen.findByRole('region', { name: 'Continue working' })).getByRole('button', { name: 'Continue review' });
    again.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/5/review'));
  });

  it('says what to do when the account has nothing yet', async () => {
    await renderApp('/', homeWithCards([]));
    expect(await screen.findByText('Publish a job to make your first dataset.')).toBeInTheDocument();
    expect(screen.getByText('Train a model from a dataset to see it here.')).toBeInTheDocument();
    const stages = screen.getByRole('navigation', { name: 'Stages' });
    // The counts are there; the small lines are left out because there is nothing to say.
    expect(stages).toHaveTextContent('0Jobs');
    expect(stages).not.toHaveTextContent('frames');
    expect(screen.getByRole('region', { name: 'Continue working' })).toBeInTheDocument();
  });
});

describe('the jobs page header', () => {
  it('has its own New job button that opens the dialog', async () => {
    await renderApp('/jobs', withJobs([card({ jobId: '1001', videoFile: 'street.mp4' })]));
    await screen.findByRole('row', { name: /street/ });
    await userEvent.click(screen.getByRole('button', { name: 'New job' }));
    expect(await screen.findByRole('dialog', { name: 'New job' })).toBeInTheDocument();
  });
});

/** A stub of the upload manager: the entries the test says are there, and nothing else. */
function stubManager(entries: readonly UploadEntry[]): UploadManager {
  const byJob = new Map(entries.map((entry) => [entry.jobId, entry]));
  return {
    subscribe: () => () => undefined,
    getSnapshot: () => entries,
    get: (jobId) => byJob.get(jobId),
    list: () => entries,
    start: () => {
      throw new Error('the stub manager does not start uploads');
    },
    retry: () => null,
    cancel: () => undefined,
    dismiss: () => undefined,
  };
}

function uploadEntry(over: Partial<UploadEntry> & Pick<UploadEntry, 'jobId' | 'phase'>): UploadEntry {
  return {
    jobName: 'street',
    file: new File([], 'street.mp4'),
    sent: 0,
    total: 0,
    mayHoldVideo: false,
    ownsEmptyJob: false,
    ...over,
  };
}

/** The card() helper's inferred type lacks the schema's required name; a card handed straight to a component is typed as the schema says. */
function jobCard(over: Record<string, unknown>): Card {
  return card(over) as Card;
}

/** The card or the table on its own, with the upload manager the test provides. */
async function renderWithManager(node: ReactNode, manager: UploadManager) {
  const services: Services = {
    api: createApi({ baseUrl: API_BASE, fetch: mockApi().fetch as typeof fetch }),
    config: { apiBaseUrl: API_BASE },
    auth: noAuth,
    session: null,
  };
  const root = createRootRoute({ component: () => <>{node}</> });
  const route = createRoute({ getParentRoute: () => root, path: '/', component: () => <>{node}</> });
  const tree = root.addChildren([route]);
  const router = createRouter({ routeTree: tree, history: createMemoryHistory({ initialEntries: ['/'] }) });
  await router.load();
  return render(
    <ServicesProvider services={services}>
      <QueryClientProvider client={createQueryClient()}>
        <UploadManagerProvider manager={manager}>
          <RouterProvider router={router} />
        </UploadManagerProvider>
      </QueryClientProvider>
    </ServicesProvider>,
  );
}

describe('upload status on cards and rows', () => {
  it('shows Uploading with the percent on a card whose job uploads in this tab', async () => {
    await renderWithManager(
      <JobCard card={jobCard({ jobId: '1001', videoFile: null, name: 'street' })} />,
      stubManager([uploadEntry({ jobId: '1001', phase: 'uploading', sent: 43, total: 100 })]),
    );
    const article = screen.getByRole('article', { name: 'street' });
    expect(within(article).getByText('Uploading 43%')).toBeInTheDocument();
  });

  it('says just Uploading on a card whose upload has sent nothing yet', async () => {
    await renderWithManager(
      <JobCard card={jobCard({ jobId: '1001', videoFile: null, name: 'street' })} />,
      stubManager([uploadEntry({ jobId: '1001', phase: 'starting' })]),
    );
    expect(within(screen.getByRole('article', { name: 'street' })).getByText('Uploading')).toBeInTheDocument();
  });

  it('shows Checking video on a card whose upload is being checked', async () => {
    await renderWithManager(
      <JobCard card={jobCard({ jobId: '1001', videoFile: null, name: 'street' })} />,
      stubManager([uploadEntry({ jobId: '1001', phase: 'verifying', sent: 100, total: 100 })]),
    );
    expect(within(screen.getByRole('article', { name: 'street' })).getByText('Checking video')).toBeInTheDocument();
  });

  it('falls back to Upload not finished when the upload entry ended in error or is done', async () => {
    const { unmount } = await renderWithManager(
      <JobCard card={jobCard({ jobId: '1001', videoFile: null, name: 'street' })} />,
      stubManager([uploadEntry({ jobId: '1001', phase: 'error', message: 'no' })]),
    );
    expect(within(screen.getByRole('article', { name: 'street' })).getByText('Upload not finished')).toBeInTheDocument();
    unmount();
    await renderWithManager(
      <JobCard card={jobCard({ jobId: '1001', videoFile: null, name: 'street' })} />,
      stubManager([uploadEntry({ jobId: '1001', phase: 'done', sent: 100, total: 100 })]),
    );
    expect(within(screen.getByRole('article', { name: 'street' })).getByText('Upload not finished')).toBeInTheDocument();
  });

  it('shows Upload not finished on a card with no upload entry and no video', async () => {
    await renderWithManager(<JobCard card={jobCard({ jobId: '1001', videoFile: null, name: 'street' })} />, stubManager([]));
    expect(within(screen.getByRole('article', { name: 'street' })).getByText('Upload not finished')).toBeInTheDocument();
  });

  it('shows the upload status in the table row too', async () => {
    await renderWithManager(
      <JobTable cards={[jobCard({ jobId: '1001', videoFile: null, name: 'street' }), jobCard({ jobId: '1002', videoFile: 'b.mp4', name: 'bee' })]} />,
      stubManager([uploadEntry({ jobId: '1001', phase: 'uploading', sent: 43, total: 100 })]),
    );
    const uploading = screen.getByRole('row', { name: /#1001/ });
    expect(within(uploading).getByText('Uploading 43%')).toBeInTheDocument();
    const withVideo = screen.getByRole('row', { name: /#1002/ });
    expect(within(withVideo).getByText('Ready')).toBeInTheDocument();
  });
});

describe('the dataset files (Export on a job card)', () => {
  /** The job's dataset summary and file tree, and (when given) a text file's content. */
  function filesServer(over: { summary?: unknown; content?: unknown } = {}) {
    const mock = mockApi();
    mock.on('GET', '/api/v1/jobs', () => ({ items: [{ jobId: '1001', status: 'COMPLETED', draft: false, objectsCount: 1, videoFile: 'clip.mp4', thumbnailUrl: null, live: null }], total: 1, nextCursor: null }));
    mock.on('GET', '/api/v1/jobs/:id/dataset', () => over.summary ?? datasetSummary);
    mock.on('GET', '/api/v1/jobs/:id/dataset/files', (request) => (new URL(request.url).searchParams.get('path') === 'previews' ? filesFolder : filesTop));
    if (over.content !== undefined) mock.on('GET', '/api/v1/jobs/:id/dataset/files/content', () => over.content);
    return mock;
  }

  async function openExport(mock: ReturnType<typeof mockApi>) {
    await renderApp('/jobs', mock);
    await userEvent.click(await screen.findByRole('button', { name: 'More actions for clip' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Export files' }));
    await screen.findByRole('dialog', { name: /Export dataset/ });
  }

  it('opens folders in place and previews a picture', async () => {
    await openExport(filesServer());
    const tree = await screen.findByRole('tree', { name: 'Dataset' });
    await userEvent.click(within(tree).getByRole('treeitem', { name: /previews/ }));
    const folder = await screen.findByRole('group', { name: 'Files in previews' });
    await userEvent.click(within(folder).getByRole('treeitem', { name: /000000\.jpg/ }));
    expect(await screen.findByRole('img', { name: 'Preview of previews/000000.jpg' })).toBeInTheDocument();
    // Closing the folder hides its files again.
    await userEvent.click(within(tree).getByRole('treeitem', { name: /previews/, expanded: true }));
    expect(screen.queryByRole('group', { name: 'Files in previews' })).toBeNull();
  });

  it('shows a skeleton while the dataset loads, after the short delay', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/jobs', () => ({ items: [{ jobId: '1001', status: 'COMPLETED', draft: false, objectsCount: 1, videoFile: 'clip.mp4', thumbnailUrl: null, live: null }], total: 1, nextCursor: null }));
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    // Hold the summary's answer open (the newest route wins).
    mock.on('GET', '/api/v1/jobs/:id/dataset', async () => {
      await gate;
      return datasetSummary;
    });
    mock.on('GET', '/api/v1/jobs/:id/dataset/files', (request) => (new URL(request.url).searchParams.get('path') === 'previews' ? filesFolder : filesTop));
    await openExport(mock);
    // No loose "Loading dataset…" text while the tree is on its way.
    expect(screen.queryByText(/Loading dataset/)).toBeNull();
    vi.useFakeTimers();
    try {
      expect(document.querySelector('.skeleton')).toBeNull();
      act(() => {
        vi.advanceTimersByTime(300);
      });
      expect(screen.getByRole('status', { name: 'Loading dataset' })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
    release();
    await waitFor(() => expect(document.querySelector('.skeleton')).toBeNull());
    expect(await screen.findByRole('tree', { name: 'Dataset' })).toBeInTheDocument();
  });

  it('says so when tracking has not produced a dataset yet', async () => {
    await openExport(filesServer({ summary: json({ code: 'http.404', detail: 'This job has no dataset yet.' }, 404) }));
    expect(await screen.findByText(/dataset is empty/i)).toBeInTheDocument();
  });

  it('shows a text file as text', async () => {
    await openExport(filesServer({ content: new Response('{"objects":[]}', { headers: { 'content-type': 'application/json' } }) }));
    const tree = await screen.findByRole('tree', { name: 'Dataset' });
    await userEvent.click(within(tree).getByRole('treeitem', { name: /objects\.json/ }));
    expect(await screen.findByText('{"objects":[]}')).toBeInTheDocument();
  });
});
