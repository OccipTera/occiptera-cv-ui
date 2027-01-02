import { EventStreamContentType, fetchEventSource } from '@microsoft/fetch-event-source';
import { useEffect } from 'react';
import { useServices } from '@/app/services.tsx';
import type { Api } from '@/shared/api/client.ts';
import { isApiError } from '@/shared/api/problem.ts';
import { useAway } from '@/shared/lib/idleAway.ts';
import { parseEvent, useLogStore, type LogEvent } from './logStore.ts';

const HISTORY_PAGE = 200;

class StopStream extends Error {}
class Reconnect extends Error {}

/** One page of history. `before`: older than that id. `after`: newer than it. Neither: the latest page. */
export async function fetchHistory(
  api: Api,
  jobId: string,
  cursor: { before?: string; after?: string } = {},
  signal?: AbortSignal,
): Promise<{ events: LogEvent[]; hasOlder: boolean }> {
  const { data } = await api.GET('/api/v1/jobs/{job_id}/logs', {
    params: { path: { job_id: jobId }, query: { limit: HISTORY_PAGE, minLevel: 'debug', ...cursor } },
    ...(signal ? { signal } : {}),
  });
  const events = (data?.items ?? []).flatMap((item) => {
    const event = parseEvent(item);
    return event ? [event] : [];
  });
  return { events, hasOlder: Boolean(data?.hasOlder) };
}

function initialHeaders(jobId: string): Record<string, string> {
  const headers: Record<string, string> = {};
  const last = useLogStore.getState().jobs[jobId]?.lastEventId;
  if (last) headers['Last-Event-ID'] = last;
  return headers;
}

export async function loadOlder(api: Api, jobId: string): Promise<void> {
  const log = useLogStore.getState().jobs[jobId];
  if (!log?.oldestId || !log.hasOlder) return;
  const { events, hasOlder } = await fetchHistory(api, jobId, { before: log.oldestId });
  useLogStore.getState().setHistory(jobId, events, hasOlder, 'older');
}

interface FollowOptions {
  api: Api;
  baseUrl: string;
  getToken: () => Promise<string | null>;
  jobId: string;
  signal: AbortSignal;
  fetch?: typeof fetch;
  /** Called for every event as it arrives (for example to refresh a run's status). */
  onEvent?: (event: LogEvent) => void;
  /** Schedules a flush; tests pass a synchronous one. */
  schedule?: (flush: () => void) => void;
  reconnectMs?: number;
}

/**
 * Fill a job's buffer: its recent history, then the live stream resumed from the newest id, so
 * nothing is missed and nothing is shown twice. Events are applied in batches (one store update per
 * animation frame) however fast they arrive. The stream reconnects on its own with the last id.
 */
export async function followJobLogs({
  api,
  baseUrl,
  getToken,
  jobId,
  signal,
  fetch: fetchFn = fetch,
  onEvent,
  schedule = (flush) => requestAnimationFrame(flush),
  reconnectMs = 1500,
}: FollowOptions): Promise<void> {
  const store = useLogStore.getState();
  store.touch(jobId);
  store.setConnection(jobId, 'connecting');

  let pending: LogEvent[] = [];
  let scheduled = false;
  const flush = () => {
    scheduled = false;
    if (pending.length === 0) return;
    const batch = pending;
    pending = [];
    useLogStore.getState().add(jobId, batch);
  };

  const load = async (cursor?: { after: string }) => {
    const { events, hasOlder } = await fetchHistory(api, jobId, cursor ?? {}, signal);
    useLogStore.getState().setHistory(jobId, events, hasOlder, 'newest');
  };

  try {
    if (!useLogStore.getState().jobs[jobId]?.loaded) await load();
  } catch (error) {
    if (signal.aborted) return;
    // A deleted job answers 404: its lines can never arrive, and the run page's Output says so.
    if (isApiError(error) && error.status === 404) useLogStore.getState().markGone(jobId);
    // The history is a convenience; the live stream below still works without it.
    console.warn('Could not load the job history', error);
  }
  // Closed while the history loaded: the library would not notice an already aborted signal and would open the stream anyway.
  if (signal.aborted) return;

  try {
    await fetchEventSource(`${baseUrl}/api/v1/jobs/${encodeURIComponent(jobId)}/events`, {
      signal,
      openWhenHidden: true,
      headers: initialHeaders(jobId),
      fetch: async (input, init) => {
        const token = await getToken();
        const headers = new Headers(init?.headers);
        if (token) headers.set('Authorization', `Bearer ${token}`);
        // After a drop, resume from what the buffer holds, not from where this loop started.
        const last = useLogStore.getState().jobs[jobId]?.lastEventId;
        if (last) headers.set('Last-Event-ID', last);
        return fetchFn(input, { ...init, headers });
      },
      async onopen(response) {
        if (response.ok && response.headers.get('content-type')?.startsWith(EventStreamContentType)) {
          useLogStore.getState().setConnection(jobId, 'live');
          return;
        }
        if (response.status === 503) {
          useLogStore.getState().setConnection(jobId, 'unavailable');
          throw new StopStream();
        }
        if (response.status === 404 || response.status === 403) throw new StopStream(); // not this user's job
        useLogStore.getState().setConnection(jobId, 'offline');
        throw new Reconnect(String(response.status));
      },
      onmessage(message) {
        if (message.event === 'gap') {
          // Some events were skipped: fetch the missing range from history.
          const last = useLogStore.getState().jobs[jobId]?.lastEventId;
          void load(last ? { after: last } : undefined).catch(() => undefined);
          return;
        }
        if (message.event === 'reauth') throw new Reconnect('reauth');
        let event: LogEvent | null = null;
        try {
          event = parseEvent(JSON.parse(message.data));
        } catch {
          return; // a frame we cannot read is skipped, never fatal
        }
        if (!event) return;
        pending.push(event);
        onEvent?.(event);
        if (!scheduled) {
          scheduled = true;
          schedule(flush);
        }
      },
      onclose() {
        throw new Reconnect('closed');
      },
      onerror(error) {
        if (error instanceof StopStream) throw error;
        useLogStore.getState().setConnection(jobId, 'offline');
        return reconnectMs;
      },
    });
  } catch (error) {
    if (!(error instanceof StopStream) && !signal.aborted) throw error;
  } finally {
    flush();
    if (useLogStore.getState().jobs[jobId]?.connection === 'live' || useLogStore.getState().jobs[jobId]?.connection === 'connecting') {
      useLogStore.getState().setConnection(jobId, 'idle');
    }
  }
}

/**
 * Follow one job's logs while the component is mounted. Leaving the job (or the page) closes the
 * stream; the buffer stays, and coming back resumes from its newest id. The same happens while the
 * tab is hidden with nothing running (see `idleAway.ts`).
 */
export function useJobLogs(jobId: string, onEvent?: (event: LogEvent) => void): void {
  const { api, config, auth, streamFetch } = useServices();
  const away = useAway();
  useEffect(() => {
    if (away) return;
    const controller = new AbortController();
    void followJobLogs({
      api,
      baseUrl: config.apiBaseUrl,
      getToken: () => auth.getToken(),
      jobId,
      signal: controller.signal,
      ...(streamFetch ? { fetch: streamFetch } : {}),
      ...(onEvent ? { onEvent } : {}),
    }).catch((error: unknown) => console.error('Live logs stopped', error));
    return () => controller.abort();
  }, [api, config.apiBaseUrl, auth, streamFetch, jobId, onEvent, away]);
}
