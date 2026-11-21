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
  it('moves focus to the new page heading after a route change, but not on the first load', async () => {
    const { router } = await renderApp('/jobs', withJobs([card({ jobId: '1001', videoFile: 'street.mp4' })]));
    // The first load does not steal focus.
    const jobsHeading = await screen.findByRole('heading', { name: 'All jobs' });
    expect(jobsHeading).not.toHaveFocus();
    // Navigate to the home page; focus should land on its heading ("Welcome" or "Welcome back").
    await router.navigate({ to: '/' });
    const homeHeading = await screen.findByRole('heading', { name: /^Welcome/ });
    await waitFor(() => expect(document.activeElement).toBe(homeHeading));
  });

  it('marks the active sidebar link with aria-current', async () => {
    await renderApp('/jobs', withJobs([card({ jobId: '1001', videoFile: 'street.mp4' })]));
    const jobsLink = await screen.findByRole('link', { name: 'Jobs' });
    expect(jobsLink).toHaveAttribute('aria-current', 'page');
    const homeLink = screen.getByRole('link', { name: 'Home' });
    expect(homeLink).not.toHaveAttribute('aria-current');
  });
});
