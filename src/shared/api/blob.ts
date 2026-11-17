import type { AuthProvider } from './auth.ts';
import { errorFromResponse } from './problem.ts';

interface BlobOptions {
  baseUrl: string;
  auth: AuthProvider;
  fetch?: typeof fetch;
  signal?: AbortSignal;
}

/**
 * Download one file from the API with the user's sign-in (an `<img>` tag cannot send a bearer token, and the API never hands
 * out open storage links). `path` is an API path such as `/api/v1/jobs/1001/thumbnail`. On 401 it renews the token once.
 */
export async function fetchBlob(path: string, { baseUrl, auth, fetch: fetchFn = fetch, signal }: BlobOptions): Promise<Blob> {
  const url = /^https?:\/\//.test(path) ? path : `${baseUrl.replace(/\/$/, '')}${path}`;
  const send = async (token: string | null) => {
    const init: RequestInit = { headers: token ? { Authorization: `Bearer ${token}` } : {} };
    if (signal) init.signal = signal;
    return fetchFn(url, init);
  };
  let response = await send(await auth.getToken());
  if (response.status === 401 && auth.refreshToken) {
    const fresh = await auth.refreshToken();
    if (fresh) response = await send(fresh);
  }
  if (response.status === 401) auth.onSessionExpired?.();
  if (!response.ok) throw await errorFromResponse(response);
  return response.blob();
}
