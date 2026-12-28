import { screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { mockApi } from '@/test/mockApi.ts';
import { renderApp } from '@/test/renderApp.tsx';

function server() {
  const mock = mockApi();
  mock.on('GET', '/api/v1/me/notifications', () => ({ items: [], unreadCount: 0, nextCursor: null }));
  mock.on('GET', '/api/v1/jobs', () => ({ items: [], total: 0, nextCursor: null }));
  return mock;
}

beforeEach(() => window.localStorage.clear());

describe('an unknown URL', () => {
  it('goes to Home without a Page not found screen', async () => {
    const { router } = await renderApp('/nope', server());
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect(screen.queryByText('Page not found')).toBeNull();
  });

  it('replaces the bad entry, so Back does not return to it', async () => {
    const { router } = await renderApp('/nope', server());
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    router.history.back();
    expect(router.history.location.pathname).toBe('/');
  });

  it('also redirects a deep unknown path', async () => {
    const { router } = await renderApp('/datasets/nope/nope/nope/nope', server());
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
  });
});
