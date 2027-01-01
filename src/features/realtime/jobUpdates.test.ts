import { QueryClient, type InfiniteData } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { activityKey } from '@/features/jobs/activity.ts';
import { jobKeys } from '@/features/jobs/queries.ts';
import { libraryKeys } from '@/features/library/queries.ts';
import { notificationsKey, type Notification } from '@/features/notifications/queries.ts';
import { followJobUpdates, parseCardUpdate, parseKind } from './jobUpdates.ts';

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

const notificationFrame = (over: Record<string, unknown> = {}) =>
  JSON.stringify({ kind: 'notification', notification: { id: 'n1', type: 'tracking.completed', level: 'success', title: 'Tracking finished', body: '', createdAt: '2026-11-21T09:00:00+00:00', readAt: null, source: { jobId: '1' }, ...over } });

describe('parsing the other kinds of stream event', () => {
  it('accepts a notification with its id, type and title', () => {
    const parsed = parseKind(notificationFrame());
    expect(parsed).toMatchObject({ kind: 'notification', notification: { id: 'n1', type: 'tracking.completed', title: 'Tracking finished' } });
    // The wire may omit the optional fields; the cache fills them in.
    const bare = parseKind(JSON.stringify({ kind: 'notification', notification: { id: 'n2', type: 'export.failed', title: 'Export failed' } }));
    expect(bare).toMatchObject({ kind: 'notification', notification: { id: 'n2', level: 'info', readAt: null } });
  });

  it('accepts an activity change', () => {
    expect(parseKind(JSON.stringify({ kind: 'activity.changed' }))).toEqual({ kind: 'activity.changed' });
  });

  it('accepts a muted notification with its type and source', () => {
    const parsed = parseKind(JSON.stringify({ kind: 'notification.muted', type: 'publish.completed', source: { jobId: '1', datasetId: 'ds_1' } }));
    expect(parsed).toEqual({ kind: 'notification.muted', type: 'publish.completed', source: { jobId: '1', datasetId: 'ds_1' } });
    expect(parseKind(JSON.stringify({ kind: 'notification.muted' }))).toBeNull();
  });

  it('rejects a notification without its id, type or title', () => {
    expect(parseKind(JSON.stringify({ kind: 'notification', notification: { type: 'x', title: 'y' } }))).toBeNull();
    expect(parseKind(JSON.stringify({ kind: 'notification', notification: { id: 'n', title: 'y' } }))).toBeNull();
    expect(parseKind(JSON.stringify({ kind: 'notification', notification: { id: 'n', type: 'x' } }))).toBeNull();
    expect(parseKind(JSON.stringify({ kind: 'notification' }))).toBeNull();
  });

  it('rejects card updates and anything it does not know', () => {
    expect(parseKind(JSON.stringify({ jobId: '7', percent: 12.5 }))).toBeNull();
    expect(parseKind(JSON.stringify({ kind: 'job.update', data: { jobId: '7' } }))).toBeNull();
    expect(parseKind(JSON.stringify({ kind: 'nope' }))).toBeNull();
    expect(parseKind('not json')).toBeNull();
  });
});

describe('following the job-updates stream', () => {
  it('puts a stream notification at the top of the panel and counts it unread', async () => {
    const client = new QueryClient();
    client.setQueryData(notificationsKey, {
      pageParams: [undefined],
      pages: [{ items: [{ id: 'old', type: 't', level: 'info', title: 'Old', body: '', createdAt: '2026-11-20T09:00:00+00:00', readAt: '2026-11-20T10:00:00+00:00', source: {} }], unreadCount: 0, nextCursor: null }],
    });
    const controller = new AbortController();
    let calls = 0;
    await followJobUpdates({
      baseUrl: 'http://api.test',
      auth: { getToken: async () => null },
      queryClient: client,
      signal: controller.signal,
      fetch: (async () => {
        calls += 1;
        if (calls > 1) controller.abort(); // the stream ended once; stop on the reconnect
        return sse(`id: 1-0\nevent: update\ndata: ${notificationFrame()}\n\n`);
      }) as typeof fetch,
      reconnectMs: 5,
    });
    const page = client.getQueryData<{ pages: Array<{ items: Notification[]; unreadCount: number }> }>(notificationsKey)?.pages[0];
    expect(page?.items.map((n) => n.id)).toEqual(['n1', 'old']);
    expect(page?.unreadCount).toBe(1);
  });

  it('re-reads the data of a muted publish without adding anything to the panel', async () => {
    const client = new QueryClient();
    const keys: Array<readonly unknown[]> = [];
    const controller = new AbortController();
    client.invalidateQueries = (async (options) => {
      keys.push(options?.queryKey ?? []);
      if (keys.length >= 4) controller.abort();
    }) as typeof client.invalidateQueries;
    const frame = JSON.stringify({ kind: 'notification.muted', type: 'publish.completed', source: { jobId: '7', datasetId: 'ds_1' } });
    await followJobUpdates({
      baseUrl: 'http://api.test',
      auth: { getToken: async () => null },
      queryClient: client,
      signal: controller.signal,
      fetch: (async () => sse(`id: 1-0\nevent: update\ndata: ${frame}\n\n`)) as typeof fetch,
      reconnectMs: 5,
    });
    controller.abort();
    expect(keys).toContainEqual(libraryKeys.datasets);
    expect(keys).toContainEqual(['datasets']);
    expect(keys).not.toContainEqual(notificationsKey);
  });

  it('re-reads what is running when the stream says it changed', async () => {
    const client = new QueryClient();
    const keys: Array<readonly unknown[]> = [];
    const controller = new AbortController();
    client.invalidateQueries = (async (options) => {
      keys.push(options?.queryKey ?? []);
      controller.abort();
    }) as typeof client.invalidateQueries;
    await followJobUpdates({
      baseUrl: 'http://api.test',
      auth: { getToken: async () => null },
      queryClient: client,
      signal: controller.signal,
      fetch: (async () => sse('id: 1-0\nevent: update\ndata: {"kind":"activity.changed"}\n\n')) as typeof fetch,
      reconnectMs: 5,
    });
    controller.abort();
    expect(keys).toContainEqual(activityKey);
  });

  it('re-reads the lists, the running work and the notifications on a gap', async () => {
    const client = new QueryClient();
    const keys: Array<readonly unknown[]> = [];
    const controller = new AbortController();
    client.invalidateQueries = (async (options) => {
      keys.push(options?.queryKey ?? []);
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
    expect(keys).toContainEqual(activityKey);
    expect(keys).toContainEqual(notificationsKey);
    expect(keys.some((key) => key[0] === 'jobs')).toBe(true);
  });

  it('re-reads the notifications when the stream opens again after a drop', async () => {
    const client = new QueryClient();
    const keys: string[][] = [];
    const controller = new AbortController();
    client.invalidateQueries = (async (options) => {
      keys.push((options?.queryKey ?? []) as string[]);
      if (keys.length > 2) controller.abort(); // the reopen happened; stop
    }) as typeof client.invalidateQueries;
    let calls = 0;
    await followJobUpdates({
      baseUrl: 'http://api.test',
      auth: { getToken: async () => null },
      queryClient: client,
      signal: controller.signal,
      fetch: (async () => {
        calls += 1;
        if (calls > 2) controller.abort();
        return sse('id: 1-0\nevent: update\ndata: {"jobId":"1","percent":50}\n\n');
      }) as typeof fetch,
      reconnectMs: 5,
    });
    // The first open re-reads the lists (a job no list shows); the reopen re-reads the notifications.
    expect(keys[0]).toEqual(['jobs', 'list']);
    expect(keys).toContainEqual(['notifications']);
  });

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

  it('continues from the last event when it is opened again after being closed', async () => {
    const resume = { lastEventId: null as string | null };
    const sent: Array<string | null> = [];
    const follow = async (frame: string) => {
      const controller = new AbortController();
      let calls = 0;
      await followJobUpdates({
        baseUrl: 'http://api.test',
        auth: { getToken: async () => null },
        queryClient: new QueryClient(),
        signal: controller.signal,
        resume,
        fetch: (async (_input: RequestInfo | URL, init?: RequestInit) => {
          calls += 1;
          if (calls > 1) controller.abort(); // the stream ended once; stop on the reconnect
          else sent.push(new Headers(init?.headers).get('last-event-id'));
          return sse(frame);
        }) as typeof fetch,
        reconnectMs: 5,
      });
    };
    await follow('id: 7-0\nevent: update\ndata: {"jobId":"1","percent":1}\n\n');
    await follow('id: 8-0\nevent: update\ndata: {"jobId":"1","percent":2}\n\n');
    await follow('event: gap\ndata: {}\n\n'); // a frame without an id keeps the last one
    expect(sent).toEqual([null, '7-0', '8-0']);
    expect(resume.lastEventId).toBe('8-0');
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
