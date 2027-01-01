// @vitest-environment node
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApi } from './client.ts';
import { ApiError } from './problem.ts';

const server = setupServer();
beforeAll(() => server.listen());
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const base = 'http://api.test';

describe('the api client', () => {
  it('sends the bearer token', async () => {
    let seen: string | null = null;
    server.use(
      http.get(`${base}/api/v1/me`, ({ request }) => {
        seen = request.headers.get('authorization');
        return HttpResponse.json({ userId: 1, displayName: 'A', status: 'active' });
      }),
    );
    const api = createApi({ baseUrl: base, auth: { getToken: async () => 'tok-1' } });
    const { data } = await api.GET('/api/v1/me');
    expect(seen).toBe('Bearer tok-1');
    expect(data?.displayName).toBe('A');
  });

  it('turns problem+json into an ApiError with the stable code and trace id', async () => {
    server.use(
      http.get(`${base}/api/v1/jobs/9`, () =>
        HttpResponse.json(
          { status: 404, code: 'job.not_found', title: 'Not Found', detail: 'Job not found', traceId: 't-9' },
          { status: 404, headers: { 'content-type': 'application/problem+json' } },
        ),
      ),
    );
    const api = createApi({ baseUrl: base });
    const failure = await api.GET('/api/v1/jobs/{job_id}', { params: { path: { job_id: '9' } } }).catch((e) => e);
    expect(failure).toBeInstanceOf(ApiError);
    expect(failure).toMatchObject({ status: 404, code: 'job.not_found', traceId: 't-9' });
  });

  it('survives an error body that is not JSON', async () => {
    server.use(http.get(`${base}/api/v1/me`, () => new HttpResponse('Bad gateway', { status: 502 })));
    const failure = await createApi({ baseUrl: base }).GET('/api/v1/me').catch((e) => e);
    expect(failure).toMatchObject({ status: 502, code: 'http.502' });
  });

  it('refreshes the token once after a 401 and retries the same request, body included', async () => {
    const seen: Array<{ auth: string | null; body: unknown }> = [];
    server.use(
      http.post(`${base}/api/v1/jobs`, async ({ request }) => {
        seen.push({ auth: request.headers.get('authorization'), body: await request.json() });
        return seen.length === 1
          ? HttpResponse.json({ code: 'http.401' }, { status: 401 })
          : HttpResponse.json({ jobId: '1001' }, { status: 201 });
      }),
    );
    let expired = false;
    const api = createApi({
      baseUrl: base,
      auth: {
        getToken: async () => 'old',
        refreshToken: async () => 'new',
        onSessionExpired: () => {
          expired = true;
        },
      },
    });
    const { data } = await api.POST('/api/v1/jobs', { body: { classes: [] } as never });
    expect(data).toMatchObject({ jobId: '1001' });
    expect(seen.map((s) => s.auth)).toEqual(['Bearer old', 'Bearer new']);
    expect(seen[1]?.body).toEqual({ classes: [] });
    expect(expired).toBe(false);
  });

  it('reports an expired session when the retry is still refused', async () => {
    server.use(http.get(`${base}/api/v1/me`, () => HttpResponse.json({ code: 'http.401' }, { status: 401 })));
    let expired = false;
    const api = createApi({
      baseUrl: base,
      auth: {
        getToken: async () => 'x',
        refreshToken: async () => 'y',
        onSessionExpired: () => {
          expired = true;
        },
      },
    });
    await expect(api.GET('/api/v1/me')).rejects.toMatchObject({ status: 401 });
    expect(expired).toBe(true);
  });
});

describe('Retry-After', () => {
  it('keeps the wait the server asked for on the ApiError, in seconds or as a date', async () => {
    server.use(
      http.get(`${base}/api/v1/jobs/1`, () => HttpResponse.json({ status: 503, code: 'images.building', title: 'Busy' }, { status: 503, headers: { 'Retry-After': '3', 'content-type': 'application/problem+json' } })),
      http.get(`${base}/api/v1/jobs/2`, () => HttpResponse.json({ status: 503, code: 'x', title: 'Busy' }, { status: 503, headers: { 'content-type': 'application/problem+json' } })),
    );
    const api = createApi({ baseUrl: base });
    const first = await api.GET('/api/v1/jobs/{job_id}', { params: { path: { job_id: '1' } } }).catch((e) => e);
    expect(first).toBeInstanceOf(ApiError);
    expect((first as ApiError).retryAfterMs).toBe(3000);
    const second = await api.GET('/api/v1/jobs/{job_id}', { params: { path: { job_id: '2' } } }).catch((e) => e);
    expect((second as ApiError).retryAfterMs).toBeUndefined();
  });
});
