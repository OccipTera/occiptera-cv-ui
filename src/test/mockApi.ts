/**
 * A tiny in-memory API for component tests. The app's own API client is given
 * `mock.fetch`, so nothing touches the network and a request nobody planned for
 * fails the test loudly instead of hanging.
 */

type Body = unknown;
type Handler = (request: Request, params: Record<string, string>) => Response | Body | Promise<Response | Body>;

interface Route {
  method: string;
  pattern: RegExp;
  keys: string[];
  handler: Handler;
}

export function json(body: Body, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': status >= 400 ? 'application/problem+json' : 'application/json', ...headers },
  });
}

export function mockApi() {
  const routes: Route[] = [];
  const calls: Array<{ method: string; url: URL }> = [];

  function on(method: string, path: string, handler: Handler): void {
    const keys: string[] = [];
    const pattern = new RegExp(
      '^' + path.replace(/:([A-Za-z_]+)/g, (_, key: string) => (keys.push(key), '([^/]+)')) + '$',
    );
    // Newest first, so a test can override an earlier default.
    routes.unshift({ method: method.toUpperCase(), pattern, keys, handler });
  }

  async function fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    calls.push({ method: request.method, url });
    for (const route of routes) {
      if (route.method !== request.method) continue;
      const match = route.pattern.exec(url.pathname);
      if (!match) continue;
      const params = Object.fromEntries(route.keys.map((key, i) => [key, decodeURIComponent(match[i + 1] ?? '')]));
      const result = await route.handler(request, params);
      return result instanceof Response ? result : json(result);
    }
    throw new Error(`No mock for ${request.method} ${url.pathname}${url.search}`);
  }

  // The terminal under every job asks for its history and opens its stream; by default the server has live updates off.
  on('GET', '/api/v1/jobs/:id/logs', () => ({ items: [], hasOlder: false, source: 'live' }));
  on('GET', '/api/v1/jobs/:id/events', () => json({ code: 'http.503', detail: 'Live updates are not enabled.' }, 503));
  on('GET', '/api/v1/me/job-updates', () => json({ code: 'http.503' }, 503));

  // Nothing runs in the background unless a test says so.
  on('GET', '/api/v1/me/activity', () => ({ items: [] }));
  on('GET', '/api/v1/jobs/:id/runs', () => ({ items: [] }));

  // No jobs unless a test says otherwise (the top bar always asks for the running ones).
  on('GET', '/api/v1/jobs', () => ({ items: [], total: 0, nextCursor: null }));

  // The side panel lists the latest datasets and models and counts the machines that are online: none unless a test says otherwise.
  on('GET', '/api/v1/datasets', () => ({ items: [] }));
  on('GET', '/api/v1/models', () => []);
  on('GET', '/api/v1/compute/machines', () => ({ items: [] }));

  // Nothing can be tried and no try-out exists unless a test says otherwise.
  on('GET', '/api/v1/training-runs/:id/predictions', () => ({ runnable: true, reason: null, message: null, items: [] }));

  // No saved preferences unless a test says otherwise.
  on('GET', '/api/v1/me/preferences', () => ({}));
  on('PATCH', '/api/v1/me/preferences', async (request) => request.json());

  // Every page shows the signed-in user; a test that cares about /me registers its own (newest wins).
  on('GET', '/api/v1/me', () => ({ userId: 1, displayName: 'Test User', status: 'active' }));

  /** Requests that went to `path` (the page also asks for /me, so tests count only what they care about). */
  const callsTo = (path: string) => calls.filter((call) => call.url.pathname === path);

  return { on, fetch, calls, callsTo };
}

export type MockApi = ReturnType<typeof mockApi>;
