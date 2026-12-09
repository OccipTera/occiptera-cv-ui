import { onlineManager, QueryClientProvider, QueryObserver } from '@tanstack/react-query';
import { act, render, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '@/app/queryClient.ts';
import { ServicesProvider, type Services } from '@/app/services.tsx';
import { activityCenterKey } from '@/features/activity/queries.ts';
import { forgetTickets, sourceLink } from '@/features/annotate/useVideoLink.ts';
import { activityKey } from '@/features/jobs/activity.ts';
import { jobKeys } from '@/features/jobs/queries.ts';
import { notificationsKey } from '@/features/notifications/queries.ts';
import { useLogStore } from '@/features/terminal/logStore.ts';
import { useJobLogs } from '@/features/terminal/useJobLogs.ts';
import { noAuth } from '@/shared/api/auth.ts';
import { createApi } from '@/shared/api/client.ts';
import { awayTiming, isAway } from '@/shared/lib/idleAway.ts';
import { json, mockApi } from '@/test/mockApi.ts';
import { RealtimeProvider } from './RealtimeProvider.tsx';

const USER = '/api/v1/me/job-updates';
const LOGS = '/api/v1/jobs/1005/events';
const timing = { ...awayTiming };
let visibility: DocumentVisibilityState = 'visible';

beforeEach(() => {
  Object.assign(awayTiming, { hiddenMs: 40, settleMs: 40 });
  visibility = 'visible';
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
  useLogStore.getState().clear();
  forgetTickets();
});

afterEach(() => {
  Object.assign(awayTiming, timing);
  Reflect.deleteProperty(document, 'visibilityState');
});

const pause = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
async function show(next: DocumentVisibilityState): Promise<void> {
  await act(async () => {
    visibility = next;
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
  });
}

interface StreamCall {
  path: string;
  lastEventId: string | null;
  signal: AbortSignal;
}

/** A stream that sends one frame and then stays open until the app closes it. `onSend` gets the way to send more. */
function openStream(frame: string, signal: AbortSignal, onSend: (send: (frame: string) => void) => void): Response {
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(frame));
      onSend((next) => controller.enqueue(new TextEncoder().encode(next)));
      signal.addEventListener('abort', () => controller.error(new DOMException('aborted', 'AbortError')));
    },
  });
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

function mount({ strict = false } = {}) {
  const mock = mockApi();
  mock.on('POST', '/api/v1/jobs/:id/video-ticket', () => ({ ticket: 't', expiresIn: 300 }));
  /** What the server says is running. */
  const server = { items: [] as unknown[], failing: false, signedOut: false, hanging: false, held: null as Promise<void> | null };
  /** The signal of each read, in order. */
  const signals: AbortSignal[] = [];
  mock.on('GET', '/api/v1/me/activity', async (request) => {
    signals.push(request.signal);
    // Never answers: only giving the request up ends it, as with a real fetch.
    if (server.hanging) await new Promise((_, reject) => request.signal.addEventListener('abort', () => reject(request.signal.reason)));
    if (server.held) await server.held;
    if (server.signedOut) return json({ code: 'http.401' }, 401);
    return server.failing ? json({ code: 'http.500' }, 500) : { items: server.items };
  });
  let sendToUser: (frame: string) => void = () => undefined;
  const streams: StreamCall[] = [];
  const streamFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input)).pathname;
    const signal = init!.signal!;
    streams.push({ path, lastEventId: new Headers(init?.headers).get('last-event-id'), signal });
    const n = streams.filter((s) => s.path === path).length;
    const data =
      path === USER
        ? { jobId: '1005', percent: n }
        : { id: `${n}00-0`, ts: '2026-11-14T10:00:00+00:00', jobId: '1005', scope: 'tracking', type: 'log', level: 'info', event: 'x', message: 'm', data: {} };
    return openStream(`id: ${n}00-0\nevent: update\ndata: ${JSON.stringify(data)}\n\n`, signal, (send) => {
      if (path === USER) sendToUser = send;
    });
  }) as typeof fetch;
  const api = createApi({ baseUrl: 'http://api.test', fetch: mock.fetch as typeof fetch });
  const services: Services = { api, config: { apiBaseUrl: 'http://api.test' }, auth: noAuth, session: null, streamFetch };
  const queryClient = createQueryClient();
  function Logs() {
    useJobLogs('1005');
    return null;
  }
  const tree = (
    <ServicesProvider services={services}>
      <QueryClientProvider client={queryClient}>
        <RealtimeProvider>
          <Logs />
        </RealtimeProvider>
      </QueryClientProvider>
    </ServicesProvider>
  );
  const view = render(strict ? <StrictMode>{tree}</StrictMode> : tree);
  const open = (path: string) => streams.filter((s) => s.path === path && !s.signal.aborted);
  const of = (path: string) => streams.filter((s) => s.path === path);
  /** Both streams are open and have delivered their first frame. */
  const connected = () =>
    waitFor(() => {
      expect(open(USER)).toHaveLength(1);
      expect(open(LOGS)).toHaveLength(1);
      expect(useLogStore.getState().jobs['1005']?.lastEventId).toBeTruthy();
    });
  const send = (frame: string) => act(async () => sendToUser(frame));
  const closed = () => waitFor(() => expect(streams.every((s) => s.signal.aborted)).toBe(true));
  const bothOpen = () => {
    expect(open(USER)).toHaveLength(1);
    expect(open(LOGS)).toHaveLength(1);
    expect(streams).toHaveLength(2);
  };
  const reads = () => mock.callsTo('/api/v1/me/activity').length;
  return { ...view, api, mock, server, signals, queryClient, streams, open, of, connected, send, closed, bothOpen, reads };
}

const running = { items: [{ jobId: '1005', kind: 'tracking' }] };

describe('the live streams of a hidden tab', () => {
  it('close when nothing is running, and nothing more is requested', async () => {
    const app = mount();
    await app.connected();
    await show('hidden');
    await waitFor(() => expect(app.streams.every((s) => s.signal.aborted)).toBe(true));
    const requests = app.mock.calls.length;
    await pause(150);
    expect(app.streams).toHaveLength(2);
    expect(app.mock.calls).toHaveLength(requests);
  });

  it('stay open while a run is active', async () => {
    const app = mount();
    app.server.items = running.items;
    app.queryClient.setQueryData(activityCenterKey, running);
    await app.connected();
    await show('hidden');
    await pause(150);
    expect(app.open(USER)).toHaveLength(1);
    expect(app.open(LOGS)).toHaveLength(1);
    expect(app.streams).toHaveLength(2);
  });

  it('close shortly after the run ends, not at once', async () => {
    Object.assign(awayTiming, { settleMs: 120 });
    const app = mount();
    app.server.items = running.items;
    app.queryClient.setQueryData(activityCenterKey, running);
    await app.connected();
    await show('hidden');
    await pause(80);
    act(() => {
      app.server.items = [];
      app.queryClient.setQueryData(activityCenterKey, { items: [] });
    });
    await pause(40);
    expect(app.open(USER)).toHaveLength(1);
    expect(app.open(LOGS)).toHaveLength(1);
    await waitFor(() => expect(app.streams.every((s) => s.signal.aborted)).toBe(true));
  });

  it.each([
    ['says nothing is running', { items: [] }],
    ['has not been read', undefined],
  ])('stay open for a run started after the cached list was read, when it %s', async (_name, cached) => {
    const app = mount();
    if (cached) app.queryClient.setQueryData(activityCenterKey, cached);
    app.server.items = running.items;
    await app.connected();
    await show('hidden');
    await pause(200);
    app.bothOpen();
    expect(app.reads()).toBeGreaterThan(0);
  });

  it('stay open for follow-on work that appears just after a run ends', async () => {
    Object.assign(awayTiming, { settleMs: 120 });
    const app = mount();
    app.server.items = running.items;
    app.queryClient.setQueryData(activityCenterKey, running);
    await app.connected();
    await show('hidden');
    act(() => {
      app.server.items = [];
      app.queryClient.setQueryData(activityCenterKey, { items: [] });
    });
    await pause(40);
    app.server.items = [{ jobId: '1005', kind: 'quality' }];
    await pause(250);
    app.bothOpen();
  });

  it('stay open while what is running cannot be read, and ask again', async () => {
    const app = mount();
    app.server.failing = true;
    await app.connected();
    await show('hidden');
    await waitFor(() => expect(app.reads()).toBeGreaterThan(2));
    app.bothOpen();
    app.server.failing = false;
    await app.closed();
  });

  it('close, and stop asking, when reads keep failing for too long', async () => {
    Object.assign(awayTiming, { giveUpMs: 200 });
    const app = mount();
    app.server.failing = true;
    await app.connected();
    await show('hidden');
    await app.closed();
    const reads = app.reads();
    await pause(150);
    expect(app.reads()).toBe(reads);
  });

  it('close without asking again when the session has ended', async () => {
    const app = mount();
    app.server.signedOut = true;
    await app.connected();
    await show('hidden');
    await app.closed();
    const reads = app.reads();
    await pause(150);
    expect(app.reads()).toBe(reads);
    expect(reads).toBeLessThanOrEqual(2);
  });

  it('give up a read that never answers, and ask again', async () => {
    Object.assign(awayTiming, { readTimeoutMs: 30 });
    const app = mount();
    app.server.hanging = true;
    await app.connected();
    await show('hidden');
    await waitFor(() => expect(app.reads()).toBeGreaterThan(2));
    expect(app.signals[0]!.aborted).toBe(true);
    app.bothOpen();
    app.server.hanging = false;
    await app.closed();
  });

  it('keep the cached list as it is when the tab is shown before the answer arrives', async () => {
    const app = mount();
    app.queryClient.setQueryData(activityCenterKey, { items: [] });
    let answer: () => void = () => undefined;
    app.server.held = new Promise<void>((resolve) => (answer = resolve));
    app.server.items = running.items;
    await app.connected();
    await show('hidden');
    await waitFor(() => expect(app.reads()).toBe(1));
    await show('visible');
    await act(async () => answer());
    await pause(30);
    expect(app.queryClient.getQueryData(activityCenterKey)).toEqual({ items: [] });
    app.bothOpen();
  });

  it('close in the end when the cached list still shows a run that is over', async () => {
    const app = mount();
    app.queryClient.setQueryData(activityCenterKey, running);
    await app.connected();
    await show('hidden');
    await app.closed();
  });

  it('deliver the completion notification of a run before they close', async () => {
    const app = mount();
    app.queryClient.setQueryData(notificationsKey, { pageParams: [undefined], pages: [{ items: [], unreadCount: 0, nextCursor: null }] });
    app.server.items = running.items;
    await app.connected();
    await show('hidden');
    await pause(150);
    app.server.items = [];
    const notification = { id: 'n1', type: 'tracking.completed', title: 'Tracking finished' };
    await app.send(`id: 150-0\nevent: update\ndata: ${JSON.stringify({ kind: 'notification', notification })}\n\n`);
    await waitFor(() => expect(JSON.stringify(app.queryClient.getQueryData(notificationsKey))).toContain('Tracking finished'));
    await app.closed();
  });

  it('open again once when the tab is shown, from the last event, and the lists and notifications are re-read', async () => {
    const app = mount();
    await app.connected();
    const invalidate = vi.spyOn(app.queryClient, 'invalidateQueries');
    for (const round of [1, 2]) {
      invalidate.mockClear();
      await show('hidden');
      await waitFor(() => expect(app.streams.every((s) => s.signal.aborted)).toBe(true));
      await show('visible');
      await app.connected();
      await pause(30);
      expect(app.of(USER)).toHaveLength(round + 1);
      expect(app.of(LOGS)).toHaveLength(round + 1);
      expect(app.of(USER)[round]!.lastEventId).toBe(`${round}00-0`);
      expect(app.of(LOGS)[round]!.lastEventId).toBe(`${round}00-0`);
      for (const queryKey of [jobKeys.lists(), notificationsKey, activityKey]) expect(invalidate).toHaveBeenCalledWith({ queryKey });
      await waitFor(() => expect(useLogStore.getState().jobs['1005']?.lastEventId).toBe(`${round + 1}00-0`));
    }
  });

  it('are left alone by a short look elsewhere', async () => {
    Object.assign(awayTiming, { hiddenMs: 200 });
    const app = mount();
    await app.connected();
    await show('hidden');
    await pause(20);
    await show('visible');
    await pause(250);
    expect(app.streams).toHaveLength(2);
    expect(app.streams.some((s) => s.signal.aborted)).toBe(false);
  });

  it('close with the app, and stay closed', async () => {
    const app = mount({ strict: true });
    await waitFor(() => expect(app.open(USER)).toHaveLength(1));
    await waitFor(() => expect(app.open(LOGS)).toHaveLength(1));
    const opened = app.streams.length;
    app.unmount();
    expect(app.streams.every((s) => s.signal.aborted)).toBe(true);
    await show('hidden');
    await pause(100);
    await show('visible');
    await pause(30);
    expect(isAway()).toBe(false);
    expect(app.streams).toHaveLength(opened);
  });
});

describe('other requests of a hidden, idle tab', () => {
  it('holds a video ticket back until the tab is shown', async () => {
    const app = mount();
    await app.connected();
    await show('hidden');
    await waitFor(() => expect(isAway()).toBe(true));
    const link = sourceLink(app.api, 'http://api.test', '1005', '/api/v1/jobs/1005/video');
    await pause(50);
    expect(app.mock.callsTo('/api/v1/jobs/1005/video-ticket')).toHaveLength(0);
    await show('visible');
    await expect(link).resolves.toContain('?ticket=t');
    expect(app.mock.callsTo('/api/v1/jobs/1005/video-ticket')).toHaveLength(1);
  });

  it('does not read again when the network comes back', async () => {
    const app = mount();
    await app.connected();
    let reads = 0;
    const observer = new QueryObserver(app.queryClient, { queryKey: ['probe'], queryFn: async () => (reads += 1), staleTime: 0 });
    const unsubscribe = observer.subscribe(() => undefined);
    await waitFor(() => expect(reads).toBe(1));
    app.queryClient.mount();
    try {
      await show('hidden');
      await waitFor(() => expect(isAway()).toBe(true));
      await act(async () => {
        onlineManager.setOnline(false);
        onlineManager.setOnline(true);
      });
      await pause(30);
      expect(reads).toBe(1);
    } finally {
      onlineManager.setOnline(true);
      unsubscribe();
      app.queryClient.unmount();
    }
  });
});
