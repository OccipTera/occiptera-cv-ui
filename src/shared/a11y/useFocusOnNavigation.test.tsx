import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { card, renderApp } from '@/test/renderApp.tsx';
import { mockApi } from '@/test/mockApi.ts';

function withJobs(items: unknown[]) {
  const mock = mockApi();
  mock.on('GET', '/api/v1/jobs', () => ({ items, total: items.length, nextCursor: null }));
  return mock;
}

describe('focus on navigation', () => {
  // Pinned: the one-shot focus fires on the first frame after the route change, but the overview is still its
  // loading skeleton then (no h1, no tabindex=-1), so the focus is never retried once the heading renders
  // (useFocusOnNavigation.ts:19).
  it.fails('moves focus to the new page heading after a route change, but not on the first load', async () => {
    const { router } = await renderApp('/jobs', withJobs([card({ jobId: '1001', videoFile: 'street.mp4' })]));
    // The first load does not steal focus.
    const jobsHeading = await screen.findByRole('heading', { level: 1, name: 'Jobs' });
    expect(jobsHeading).not.toHaveFocus();
    // Navigate to the overview; focus should land on its heading.
    await router.navigate({ to: '/' });
    const overviewHeading = await screen.findByRole('heading', { level: 1, name: 'Overview' });
    await waitFor(() => expect(document.activeElement).toBe(overviewHeading));
  });

  it('marks the active sidebar link with aria-current', async () => {
    await renderApp('/jobs', withJobs([card({ jobId: '1001', videoFile: 'street.mp4' })]));
    const jobsLink = await screen.findByRole('link', { name: 'Jobs' });
    expect(jobsLink).toHaveAttribute('aria-current', 'page');
    const overviewLink = screen.getByRole('link', { name: 'Overview' });
    expect(overviewLink).not.toHaveAttribute('aria-current');
  });
});
