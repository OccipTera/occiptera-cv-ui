import { QueryClient, type InfiniteData } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { jobKeys } from '@/features/jobs/queries.ts';
import { followJobUpdates, parseCardUpdate } from './jobUpdates.ts';

const sse = (...frames: string[]) =>
  new Response(
    new ReadableStream({
      start(controller) {
        for (const frame of frames) controller.enqueue(new TextEncoder().encode(frame));
        controller.close();
      },
    }),
    { status: 200, headers: { 'content-type': 'text/event-stream' } },
  );

const listWith = (...jobs: Array<{ jobId: string; percent: number }>): InfiniteData<unknown> => ({
  pageParams: [null],
  pages: [
    {
      total: jobs.length,
      nextCursor: null,
      items: jobs.map((j) => ({
        jobId: j.jobId, status: 'TRACKING', draft: false, objectsCount: 1, live: { percent: j.percent, stage: 'tracking' },
      })),
    },
  ],
});

function percentOf(client: QueryClient, jobId: string): number | undefined {
  const data = client.getQueryData<{ pages: Array<{ items: Array<{ jobId: string; live: { percent: number } }> }> }>(
    jobKeys.list({ status: 'all', search: '' }, 20),
  );
  return data?.pages[0]?.items.find((item) => item.jobId === jobId)?.live.percent;
}

describe('parsing a card update', () => {
  it('reads the server envelope and a bare payload, and ignores anything else', () => {
    const envelope = JSON.stringify({ event: 'job.update', data: { jobId: '7', percent: 12.5, status: 'TRACKING' } });
    expect(parseCardUpdate(envelope)).toMatchObject({ jobId: '7', percent: 12.5 });
    expect(parseCardUpdate(JSON.stringify({ jobId: '7', stage: 'queued' }))).toMatchObject({ jobId: '7', stage: 'queued' });
    expect(parseCardUpdate('not json')).toBeNull();
    expect(parseCardUpdate(JSON.stringify({ hello: 'world' }))).toBeNull();
  });
});

describe('following the job-updates stream', () => {
  it('patches the cached lists as events arrive, with the token in a header', async () => {
    const client = new QueryClient();
    client.setQueryData(jobKeys.list({ status: 'all', search: '' }, 20), listWith({ jobId: '1', percent: 5 }, { jobId: '2', percent: 9 }));
    const controller = new AbortController();
    const seen: { url: string; auth: string | null } = { url: '', auth: null };
    let calls = 0;

    const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
      seen.url = String(input);
      seen.auth = new Headers(init?.headers).get('authorization');
      calls += 1;
      if (calls > 1) controller.abort(); // the stream ended once; stop on the reconnect
      return sse(
        'id: 1-0\nevent: update\ndata: {"data":{"jobId":"1","percent":40,"stage":"tracking"}}\n\n',
        'id: 2-0\nevent: update\ndata: {"jobId":"2","percent":60}\n\n',
      );
    }) as typeof fetch;

    await followJobUpdates({
      baseUrl: 'http://api.test',
      auth: { getToken: async () => 'tok' },
      queryClient: client,
      signal: controller.signal,
      fetch: fetchFn,
      reconnectMs: 5,
    });

    expect(seen.url).toBe('http://api.test/api/v1/me/job-updates');
    expect(seen.auth).toBe('Bearer tok');
    expect(percentOf(client, '1')).toBe(40);
    expect(percentOf(client, '2')).toBe(60);
    expect(calls).toBeGreaterThan(1); // it reconnected after the stream ended
  });

  it('refetches the lists when the server says it could not replay (gap)', async () => {
    const client = new QueryClient();
    client.setQueryData(jobKeys.list({ status: 'all', search: '' }, 20), listWith({ jobId: '1', percent: 5 }));
    const controller = new AbortController();
    let invalidated = 0;
    client.invalidateQueries = (async () => {
      invalidated += 1;
      controller.abort();
    }) as typeof client.invalidateQueries;

    await followJobUpdates({
      baseUrl: 'http://api.test',
      auth: { getToken: async () => null },
      queryClient: client,
      signal: controller.signal,
      fetch: (async () => sse('event: gap\ndata: {}\n\n')) as typeof fetch,
      reconnectMs: 5,
    });
    expect(invalidated).toBeGreaterThan(0);
  });

  it('fetches the lists once when a job no list shows starts working, not once per tick', async () => {
    const client = new QueryClient();
    client.setQueryData(jobKeys.list({ status: 'all', search: '' }, 20), listWith({ jobId: '1', percent: 5 }));
    const controller = new AbortController();
    let invalidated = 0;
    let calls = 0;
    client.invalidateQueries = (async () => {
      invalidated += 1;
    }) as typeof client.invalidateQueries;
    await followJobUpdates({
      baseUrl: 'http://api.test',
      auth: { getToken: async () => null },
      queryClient: client,
      signal: controller.signal,
      fetch: (async () => {
        calls += 1;
        if (calls > 1) controller.abort(); // the stream ended once; stop on the reconnect
        return sse(
          'id: 1-0\nevent: update\ndata: {"jobId":"9","status":"TRACKING","percent":1}\n\n',
          'id: 2-0\nevent: update\ndata: {"jobId":"9","percent":2}\n\n',
          'id: 3-0\nevent: update\ndata: {"jobId":"1","percent":50}\n\n', // a job a list does show
        );
      }) as typeof fetch,
      reconnectMs: 5,
    });
    expect(invalidated).toBe(1);
  });

  it('stops quietly when live updates are switched off on the server (503)', async () => {
    let calls = 0;
    await followJobUpdates({
      baseUrl: 'http://api.test',
      auth: { getToken: async () => null },
      queryClient: new QueryClient(),
      signal: new AbortController().signal,
      fetch: (async () => {
        calls += 1;
        return new Response('{}', { status: 503 });
      }) as typeof fetch,
      reconnectMs: 5,
    });
    expect(calls).toBe(1);
  });
});
