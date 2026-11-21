import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '@/app/queryClient.ts';
import { ServicesProvider, type Services } from '@/app/services.tsx';
import { noAuth } from '@/shared/api/auth.ts';
import { createApi } from '@/shared/api/client.ts';
import { json, mockApi } from '@/test/mockApi.ts';
import { fetchAuthConfig, startAuth, type MsalApp } from './bootstrap.ts';
import { createMsalAuth, onBeforeSignIn, type AccountLike, type MsalLike } from './msalAuth.ts';
import { CALLBACK_PATH, rememberReturnTo, takeReturnTo } from './returnTo.ts';
import { SessionExpiredDialog } from './SessionExpiredDialog.tsx';
import { useSessionState } from './sessionState.ts';
import { UserMenu } from './UserMenu.tsx';

const account: AccountLike = { username: 'a@example.com', name: 'Ada' };

function fakeMsal(over: Partial<MsalLike> = {}): MsalLike & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    getActiveAccount: () => account,
    acquireTokenSilent: async () => ({ accessToken: 'access-1' }),
    acquireTokenRedirect: async () => void calls.push('redirect'),
    logoutRedirect: async () => void calls.push('logout'),
    ...over,
  };
}

beforeEach(() => {
  window.sessionStorage.clear();
  useSessionState.getState().clear();
});

describe('MSAL tokens', () => {
  it('gives the API an access token for the configured scope', async () => {
    const acquire = vi.fn(async () => ({ accessToken: 'access-1' }));
    const { auth } = createMsalAuth(fakeMsal({ acquireTokenSilent: acquire }), ['api://x/access_as_user'], () => {});
    expect(await auth.getToken()).toBe('access-1');
    expect(acquire).toHaveBeenCalledWith({ scopes: ['api://x/access_as_user'], account, forceRefresh: false });
  });

  it('forces a refresh when asked to renew', async () => {
    const acquire = vi.fn(async () => ({ accessToken: 'fresh' }));
    const { auth } = createMsalAuth(fakeMsal({ acquireTokenSilent: acquire }), ['s'], () => {});
    expect(await auth.refreshToken!()).toBe('fresh');
    expect(acquire).toHaveBeenCalledWith(expect.objectContaining({ forceRefresh: true }));
  });

  it('returns no token (and never redirects by itself) when silent renewal is impossible', async () => {
    const msal = fakeMsal({ acquireTokenSilent: async () => Promise.reject(new Error('interaction_required')) });
    const { auth } = createMsalAuth(msal, ['s'], () => {});
    expect(await auth.getToken()).toBeNull();
    expect(await auth.refreshToken!()).toBeNull();
    expect(msal.calls).toEqual([]);
  });

  it('has no token when nobody is signed in', async () => {
    const { auth } = createMsalAuth(fakeMsal({ getActiveAccount: () => null }), ['s'], () => {});
    expect(await auth.getToken()).toBeNull();
  });

  it('runs the before-sign-in hooks (saving work) and only then leaves for the sign-in page', async () => {
    const msal = fakeMsal();
    const { session } = createMsalAuth(msal, ['s'], () => {});
    const order: string[] = [];
    const off = onBeforeSignIn(async () => void order.push('save draft'));
    onBeforeSignIn(() => {
      throw new Error('a broken hook must not stop the sign-in');
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    msal.acquireTokenRedirect = async () => void order.push('redirect');
    await session.signIn();
    off();
    expect(order).toEqual(['save draft', 'redirect']);
  });

  it('signs out through MSAL', async () => {
    const msal = fakeMsal();
    await createMsalAuth(msal, ['s'], () => {}).session.signOut();
    expect(msal.calls).toEqual(['logout']);
  });
});

describe('the API client with MSAL', () => {
  it('renews once after a 401 and marks the session expired when that fails', async () => {
    let expired = false;
    const mock = mockApi();
    mock.on('GET', '/api/v1/me', () => json({ code: 'http.401' }, 401));
    const { auth } = createMsalAuth(
      fakeMsal({ acquireTokenSilent: async () => Promise.reject(new Error('expired')) }),
      ['s'],
      () => {
        expired = true;
        useSessionState.getState().expire();
      },
    );
    const api = createApi({ baseUrl: 'http://api.test', auth, fetch: mock.fetch as typeof fetch });
    await expect(api.GET('/api/v1/me')).rejects.toMatchObject({ status: 401 });
    expect(expired).toBe(true);
    expect(useSessionState.getState().expired).toBe(true);
  });
});

describe('starting up', () => {
  const config = { mode: 'oidc', authority: 'https://login.example/tenant/v2.0', clientId: 'spa-id', scopes: ['api://x/access_as_user'] };

  function app(over: Partial<MsalApp> = {}): MsalApp & { logins: unknown[] } {
    const logins: unknown[] = [];
    return {
      ...fakeMsal(),
      logins,
      initialize: async () => {},
      handleRedirectPromise: async () => null,
      getAllAccounts: () => [],
      setActiveAccount: () => {},
      loginRedirect: async (request) => void logins.push(request),
      ...over,
    } as MsalApp & { logins: unknown[] };
  }

  it('does nothing when the server has sign-in off', async () => {
    const started = await startAuth({ config: { mode: 'disabled' }, createMsal: () => app() });
    expect(started).toEqual({ kind: 'ready', auth: noAuth, session: null });
  });

  it('offers a visitor with no account the landing page, and signs in (remembering the page) only when asked', async () => {
    window.history.replaceState(null, '', '/jobs/1001/track?x=1');
    const msal = app();
    const started = await startAuth({ config, createMsal: () => msal });
    expect(started.kind).toBe('signed-out');
    expect(msal.logins).toEqual([]); // nothing happens until the person chooses to sign in
    if (started.kind !== 'signed-out') throw new Error('unreachable');
    await started.signIn();
    expect(msal.logins).toEqual([{ scopes: ['api://x/access_as_user'] }]);
    expect(takeReturnTo()).toBe('/jobs/1001/track?x=1');
  });

  it('is ready when the sign-in page just sent the user back with an account', async () => {
    const active = vi.fn();
    const msal = app({ handleRedirectPromise: async () => ({ account }), setActiveAccount: active });
    const started = await startAuth({ config, createMsal: () => msal });
    expect(started.kind).toBe('ready');
    expect(active).toHaveBeenCalledWith(account);
    expect(msal.logins).toEqual([]);
  });

  it('reuses an account MSAL already has', async () => {
    const started = await startAuth({ config, createMsal: () => app({ getAllAccounts: () => [account] }) });
    expect(started.kind).toBe('ready');
  });

  it('refuses to start when the server asks for sign-in without saying where', async () => {
    await expect(startAuth({ config: { mode: 'oidc' }, createMsal: () => app() })).rejects.toThrow(/did not say where/);
  });

  it('reads the public auth config', async () => {
    const result = await fetchAuthConfig('http://api.test', async () => json({ mode: 'oidc', clientId: 'c', authority: 'a', scopes: ['s'] }));
    expect(result).toMatchObject({ mode: 'oidc', clientId: 'c' });
    await expect(fetchAuthConfig('http://api.test', async () => json({ code: 'x' }, 500))).rejects.toThrow(/500/);
  });
});

describe('return to the page after sign-in', () => {
  it('goes back once, only to a path on this site, never from the callback page itself', () => {
    rememberReturnTo({ pathname: '/jobs', search: '?q=a', hash: '' });
    expect(takeReturnTo()).toBe('/jobs?q=a');
    expect(takeReturnTo()).toBe('/'); // used up
    rememberReturnTo({ pathname: CALLBACK_PATH, search: '', hash: '#state=x' });
    expect(takeReturnTo()).toBe('/');
    window.sessionStorage.setItem('cvf.returnTo', '//evil.example/x');
    expect(takeReturnTo()).toBe('/');
  });
});

function renderWith(ui: React.ReactNode, mock = mockApi(), session: Services['session'] = null) {
  const api = createApi({ baseUrl: 'http://api.test', fetch: mock.fetch as typeof fetch });
  const services: Services = { api, config: { apiBaseUrl: 'http://api.test' }, auth: noAuth, session };
  const client = createQueryClient();
  client.setDefaultOptions({ queries: { retry: false } });
  return render(
    <ServicesProvider services={services}>
      <QueryClientProvider client={client}>{ui}</QueryClientProvider>
    </ServicesProvider>,
  );
}

describe('the user menu', () => {
  it('shows who is signed in and signs out through the session', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/me', () => ({ userId: 1, displayName: 'Ada L', status: 'active' }));
    const signOut = vi.fn(async () => {});
    renderWith(<UserMenu />, mock, { account, signIn: async () => {}, signOut });
    await userEvent.click(await screen.findByRole('button', { name: 'Account: Ada L' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Sign out' }));
    expect(signOut).toHaveBeenCalled();
  });

  it('offers no sign out when sign-in is off', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/me', () => ({ userId: 1, displayName: 'Dev', status: 'active' }));
    renderWith(<UserMenu />, mock);
    await userEvent.click(await screen.findByRole('button', { name: 'Account: Dev' }));
    expect(screen.queryByRole('menuitem', { name: 'Sign out' })).toBeNull();
  });

  it('a failed /me does not sign anyone out; it says the profile is unavailable', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/me', () => json({ code: 'storage.unavailable' }, 503));
    const signOut = vi.fn();
    renderWith(<UserMenu />, mock, { account, signIn: async () => {}, signOut });
    expect(await screen.findByText('Profile unavailable')).toBeInTheDocument();
    expect(signOut).not.toHaveBeenCalled();
  });

  it('closes on Escape and returns focus to the chip that opened it', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/me', () => ({ userId: 1, displayName: 'Ada L', status: 'active' }));
    renderWith(<UserMenu />, mock, { account, signIn: async () => {}, signOut: async () => {} });
    const trigger = await screen.findByRole('button', { name: 'Account: Ada L' });
    await userEvent.click(trigger);
    expect(screen.getByRole('menu')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it('moves between the items with the arrows, stopping at the ends', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/me', () => ({ userId: 1, displayName: 'Ada L', status: 'active' }));
    renderWith(<UserMenu />, mock, { account, signIn: async () => {}, signOut: async () => {} });
    const trigger = await screen.findByRole('button', { name: 'Account: Ada L' });
    await userEvent.click(trigger);
    const profile = screen.getByRole('menuitem', { name: 'Profile' });
    const matchDevice = screen.getByRole('menuitem', { name: 'Match my device' });
    const signOut = screen.getByRole('menuitem', { name: 'Sign out' });
    // Radix moves to the neighbouring item and does not wrap at the ends.
    profile.focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(matchDevice).toHaveFocus();
    await userEvent.keyboard('{ArrowUp}');
    expect(profile).toHaveFocus();
    await userEvent.keyboard('{ArrowUp}');
    expect(profile).toHaveFocus(); // first item: no wrap to the last
    await userEvent.keyboard('{ArrowDown}');
    await userEvent.keyboard('{ArrowDown}');
    await userEvent.keyboard('{ArrowDown}');
    await userEvent.keyboard('{ArrowDown}');
    expect(signOut).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    expect(signOut).toHaveFocus(); // last item: no wrap to the first
  });

  it('renames the user and shows the new name', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/me', () => ({ userId: 1, displayName: 'Ada L', status: 'active' }));
    let sent: unknown;
    mock.on('PATCH', '/api/v1/me', async (request) => {
      sent = await request.json();
      return { userId: 1, displayName: 'Ada Lovelace', status: 'active' };
    });
    renderWith(<UserMenu />, mock);
    await userEvent.click(await screen.findByRole('button', { name: 'Account: Ada L' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Profile' }));
    const input = await screen.findByLabelText('Display name');
    await userEvent.clear(input);
    await userEvent.type(input, 'Ada Lovelace');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Account: Ada Lovelace' })).toBeInTheDocument());
    expect(sent).toEqual({ displayName: 'Ada Lovelace' });
  });
});

describe('the expired-session prompt', () => {
  it('appears when the session ends, cannot be dismissed, and signs in on request', async () => {
    const signIn = vi.fn(async () => {});
    renderWith(<SessionExpiredDialog />, mockApi(), { account, signIn, signOut: async () => {} });
    expect(screen.queryByRole('dialog')).toBeNull();
    useSessionState.getState().expire();
    const dialog = await screen.findByRole('dialog', { name: 'Your session has ended' });
    await userEvent.keyboard('{Escape}');
    expect(dialog).toBeInTheDocument(); // Escape does not dismiss it
    await userEvent.click(screen.getByRole('button', { name: 'Sign in again' }));
    expect(signIn).toHaveBeenCalled();
  });
});
