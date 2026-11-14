import type { AuthProvider } from '@/shared/api/auth.ts';
import { rememberReturnTo } from './returnTo.ts';

/** The slice of MSAL's PublicClientApplication this app uses (so tests can stand in for it). */
export interface AccountLike {
  username: string;
  name?: string | undefined;
}

export interface MsalLike {
  getActiveAccount(): AccountLike | null;
  acquireTokenSilent(request: { scopes: string[]; account: AccountLike; forceRefresh?: boolean }): Promise<{ accessToken: string }>;
  acquireTokenRedirect(request: { scopes: string[]; account?: AccountLike }): Promise<void>;
  logoutRedirect(request?: { account?: AccountLike }): Promise<void>;
}

/** What the rest of the app can do about the session. */
export interface Session {
  /** True once the API refused a token we could not renew: the user must sign in again. */
  signIn(): Promise<void>;
  signOut(): Promise<void>;
  account: AccountLike | null;
}

type BeforeSignIn = () => void | Promise<void>;
const beforeSignInHooks = new Set<BeforeSignIn>();

/**
 * Register work to do before the page leaves for the sign-in screen (save an unsaved
 * annotation draft, say). Returns the function that unregisters it.
 */
export function onBeforeSignIn(hook: BeforeSignIn): () => void {
  beforeSignInHooks.add(hook);
  return () => beforeSignInHooks.delete(hook);
}

export async function runBeforeSignIn(): Promise<void> {
  for (const hook of [...beforeSignInHooks]) {
    try {
      await hook();
    } catch (error) {
      // Leaving to sign in matters more than any one hook; say what failed and go on.
      console.error('A before-sign-in hook failed', error);
    }
  }
}

/**
 * Bearer tokens from MSAL (plan 08): an access token for the API's scope, renewed
 * silently. The page never redirects on its own in the middle of work: when silent
 * renewal is impossible the provider reports the session as expired, and the user
 * chooses when to sign in again (after their work was saved).
 */
export function createMsalAuth(
  msal: MsalLike,
  scopes: string[],
  onSessionExpired: () => void,
): { auth: AuthProvider; session: Session } {
  async function silent(forceRefresh: boolean): Promise<string | null> {
    const account = msal.getActiveAccount();
    if (!account) return null;
    try {
      const result = await msal.acquireTokenSilent({ scopes, account, forceRefresh });
      return result.accessToken || null;
    } catch {
      // Interaction required, offline, or the refresh token is gone. The caller decides what that means.
      return null;
    }
  }

  const auth: AuthProvider = {
    getToken: () => silent(false),
    refreshToken: () => silent(true),
    onSessionExpired,
  };

  const session: Session = {
    get account() {
      return msal.getActiveAccount();
    },
    async signIn() {
      await runBeforeSignIn();
      rememberReturnTo();
      const account = msal.getActiveAccount();
      await msal.acquireTokenRedirect({ scopes, ...(account ? { account } : {}) });
    },
    async signOut() {
      const account = msal.getActiveAccount();
      await msal.logoutRedirect(account ? { account } : undefined);
    },
  };

  return { auth, session };
}
