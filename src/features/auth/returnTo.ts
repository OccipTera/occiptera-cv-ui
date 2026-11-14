const KEY = 'cvf.returnTo';
export const CALLBACK_PATH = '/auth/callback';

function storage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null; // storage blocked (private mode, policy): returning to the page is a nicety, not required
  }
}

/** Remember the page the user is on, before leaving for the sign-in page. */
export function rememberReturnTo(location: Pick<Location, 'pathname' | 'search' | 'hash'> = window.location): void {
  if (location.pathname === CALLBACK_PATH) return;
  storage()?.setItem(KEY, `${location.pathname}${location.search}${location.hash}`);
}

/** The page to go back to after signing in (once), or '/' when none was saved. Only same-site paths are honoured. */
export function takeReturnTo(): string {
  const store = storage();
  const value = store?.getItem(KEY) ?? null;
  store?.removeItem(KEY);
  return value && value.startsWith('/') && !value.startsWith('//') ? value : '/';
}
