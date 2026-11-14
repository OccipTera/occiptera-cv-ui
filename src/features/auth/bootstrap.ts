import { z } from 'zod';
import { noAuth, type AuthProvider } from '@/shared/api/auth.ts';
import { rememberReturnTo } from './returnTo.ts';
import { createMsalAuth, type MsalLike, type Session } from './msalAuth.ts';
import { useSessionState } from './sessionState.ts';

const authConfigSchema = z.object({
  mode: z.string(),
  authority: z.string().optional(),
  clientId: z.string().optional(),
  scopes: z.array(z.string()).optional(),
});

export type ServerAuthConfig = z.infer<typeof authConfigSchema>;

/** `GET /api/v1/auth/config`: public, asked before there is a token. */
export async function fetchAuthConfig(apiBaseUrl: string, fetchFn: typeof fetch = fetch): Promise<ServerAuthConfig> {
  const response = await fetchFn(`${apiBaseUrl}/api/v1/auth/config`, { headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`The API did not say how to sign in (${response.status}).`);
  return authConfigSchema.parse(await response.json());
}

/** What MSAL's PublicClientApplication offers on top of {@link MsalLike}, for start-up. */
export interface MsalApp extends MsalLike {
  initialize(): Promise<void>;
  handleRedirectPromise(): Promise<{ account: { username: string; name?: string | undefined } | null } | null>;
  getAllAccounts(): Array<{ username: string; name?: string | undefined }>;
  setActiveAccount(account: { username: string; name?: string | undefined } | null): void;
  loginRedirect(request: { scopes: string[] }): Promise<void>;
}

export type AuthStart =
  | { kind: 'ready'; auth: AuthProvider; session: Session | null }
  /** Nobody is signed in: show the landing page; `signIn` sends the browser to the sign-in page. */
  | { kind: 'signed-out'; signIn: () => Promise<void> };

export interface BootstrapOptions {
  config: ServerAuthConfig;
  createMsal: (config: { clientId: string; authority: string }) => MsalApp;
}

/**
 * Get a signed-in session before the app renders (plan 08):
 * sign-in off on the server -> no auth; otherwise finish a redirect that just came
 * back, reuse an existing account, or offer to sign in (the landing page).
 */
export async function startAuth({ config, createMsal }: BootstrapOptions): Promise<AuthStart> {
  if (config.mode !== 'oidc') return { kind: 'ready', auth: noAuth, session: null };
  if (!config.clientId || !config.authority) throw new Error('The API asks for sign-in but did not say where. Check its AUTH_* settings.');

  const scopes = config.scopes ?? [];
  const msal = createMsal({ clientId: config.clientId, authority: config.authority });
  await msal.initialize();

  const returned = await msal.handleRedirectPromise();
  const account = returned?.account ?? msal.getAllAccounts()[0] ?? null;
  if (!account) {
    return {
      kind: 'signed-out',
      signIn: async () => {
        rememberReturnTo();
        await msal.loginRedirect({ scopes });
      },
    };
  }
  msal.setActiveAccount(account);

  const { auth, session } = createMsalAuth(msal, scopes, () => useSessionState.getState().expire());
  return { kind: 'ready', auth, session };
}
