import createClient, { type Middleware } from 'openapi-fetch';
import { noAuth, type AuthProvider } from './auth.ts';
import { errorFromResponse } from './problem.ts';
import type { paths } from './schema';

export type Api = ReturnType<typeof createApi>;

export interface ApiOptions {
  baseUrl: string;
  auth?: AuthProvider;
  fetch?: typeof fetch;
}

/**
 * The typed API client (plan 11 section 3.5).
 *
 * - Adds the bearer token to every request.
 * - On 401 asks the auth provider for a fresh token and retries the request once;
 *   if that fails it reports the session as expired.
 * - Turns every non-2xx answer into an ApiError (problem+json), so callers and
 *   TanStack Query see a rejected promise with a stable `code`, never a half parsed
 *   `{ error }` object to forget about.
 */
export function createApi({ baseUrl, auth = noAuth, fetch: fetchFn }: ApiOptions) {
  const copies = new Map<string, Request>();

  const middleware: Middleware = {
    async onRequest({ request, id }) {
      // Keep an unread copy: a body can only be sent once, and a retry needs it.
      copies.set(id, request.clone());
      const token = await auth.getToken();
      if (token) request.headers.set('Authorization', `Bearer ${token}`);
      return request;
    },
    async onResponse({ response, id }) {
      const original = copies.get(id);
      copies.delete(id);
      let result = response;
      if (result.status === 401 && original && auth.refreshToken) {
        const token = await auth.refreshToken();
        if (token) {
          original.headers.set('Authorization', `Bearer ${token}`);
          result = await (fetchFn ?? fetch)(original);
        }
      }
      if (result.status === 401) auth.onSessionExpired?.();
      if (!result.ok) throw await errorFromResponse(result);
      return result;
    },
    onError({ id }) {
      copies.delete(id);
    },
  };

  const client = createClient<paths>({ baseUrl, ...(fetchFn ? { fetch: fetchFn } : {}) });
  client.use(middleware);
  return client;
}
