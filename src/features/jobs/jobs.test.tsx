import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { card, renderApp } from '@/test/renderApp.tsx';
import { json, mockApi } from '@/test/mockApi.ts';
import { patchJobLists } from '@/features/realtime/jobUpdates.ts';
import { applyUpdateToCard, liveLabel, parseLive, statusInfo } from './model.ts';

function withJobs(items: unknown[]) {
  const mock = mockApi();
  mock.on('GET', '/api/v1/jobs', () => ({ items, total: items.length, nextCursor: null }));
  return mock;
}

describe('job cards', () => {
  it('shows the name, status and object count, and links to the job', async () => {
    await renderApp('/jobs', withJobs([card({ jobId: '1001', videoFile: 'street.mp4', objectsCount: 1 })]));
    const article = await screen.findByRole('article', { name: 'street' });
    expect(within(article).getByText('Completed')).toBeInTheDocument();
    expect(within(article).getByText('1 object')).toBeInTheDocument();
    expect(within(article).getByRole('link', { name: 'street' })).toHaveAttribute('href', '/jobs/1001/annotate');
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
    expect(within(running).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '42');
    expect(within(running).getByText('Tracking 42%')).toBeInTheDocument();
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
    expect(await screen.findByText('No jobs match.')).toBeInTheDocument();
  });

  it('offers a retry when loading fails', async () => {
    const mock = mockApi();
    let attempts = 0;
    mock.on('GET', '/api/v1/jobs', () => {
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
      new URL(request.url).searchParams.get('cursor')
        ? { items: [card({ jobId: '2', videoFile: 'second.mp4' })], total: 2, nextCursor: null }
        : { items: [card({ jobId: '1', videoFile: 'first.mp4' })], total: 2, nextCursor: 'c2' },
    );
    await renderApp('/jobs?status=completed&q=fir', mock);
    await screen.findByRole('article', { name: 'first' });
    const first = mock.callsTo('/api/v1/jobs');
    expect(first[0]?.url.searchParams.get('status')).toBe('completed');
    expect(first[0]?.url.searchParams.get('search')).toBe('fir');
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await screen.findByRole('article', { name: 'second' });
    expect(mock.callsTo('/api/v1/jobs')[1]?.url.searchParams.get('cursor')).toBe('c2');
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  });
});

describe('live updates', () => {
  it('patches only the matching card in the cached lists', async () => {
    const { queryClient } = await renderApp(
      '/jobs',
      withJobs([
        card({ jobId: '1', status: 'TRACKING', videoFile: 'a.mp4', live: { percent: 10, stage: 'tracking' } }),
        card({ jobId: '2', status: 'TRACKING', videoFile: 'b.mp4', live: { percent: 5, stage: 'tracking' } }),
      ]),
    );
    await screen.findByRole('article', { name: 'a' });
    const untouched = screen.getByRole('article', { name: 'b' });

    patchJobLists(queryClient, { jobId: '1', percent: 73, stage: 'tracking', etaSeconds: 30 });

    await waitFor(() =>
      expect(within(screen.getByRole('article', { name: 'a' })).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '73'),
    );
    expect(screen.getByRole('article', { name: 'b' })).toBe(untouched); // the other card was not re-created
    expect(within(untouched).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '5');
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
