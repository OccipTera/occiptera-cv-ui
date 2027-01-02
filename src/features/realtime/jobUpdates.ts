import { fetchEventSource, EventStreamContentType } from '@microsoft/fetch-event-source';
import type { InfiniteData, QueryClient } from '@tanstack/react-query';
import type { AuthProvider } from '@/shared/api/auth.ts';
import { applyUpdateToCard, cardUpdateSchema, type CardUpdate, type JobCard } from '@/features/jobs/model.ts';
import { activityKey, patchActivity } from '@/features/jobs/activity.ts';
import { refreshForNotification } from '@/features/notifications/refresh.ts';
import { notificationsKey, receiveNotification, type Notification } from '@/features/notifications/queries.ts';
import { jobKeys } from '@/features/jobs/queries.ts';
import type { components } from '@/shared/api/schema';
import { setUserStreamLive } from './streamState.ts';

type JobList = components['schemas']['JobList'];

/**
 * Patch one job's card in every cached job list. Other cards keep their identity (no re-render).
 * Returns whether any cached list holds that job (a job no list shows yet has to be fetched).
 */
export function patchJobLists(queryClient: QueryClient, update: CardUpdate): boolean {
  let found = false;
  queryClient.setQueriesData<InfiniteData<JobList>>({ queryKey: jobKeys.lists() }, (data) => {
    if (!data) return data;
    let changed = false;
    const pages = data.pages.map((page) => {
      const items = page.items.map((card: JobCard) => {
        if (card.jobId === update.jobId) found = true;
        const next = applyUpdateToCard(card, update);
        if (next !== card) changed = true;
        return next;
      });
      return changed ? { ...page, items } : page;
    });
    return changed ? { ...data, pages } : data;
  });
  return found;
}

/** Parse one SSE data payload from the job-updates stream; null when it is not a card update. */
export function parseCardUpdate(data: string): CardUpdate | null {
  let wire: unknown;
  try {
    wire = JSON.parse(data);
  } catch {
    return null;
  }
  // The server wraps the compact update in an event envelope (`data`), older frames are bare.
  const inner = (wire as { data?: unknown } | null)?.data;
  const candidate = inner && typeof inner === 'object' && 'jobId' in inner ? inner : wire;
  const parsed = cardUpdateSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

const TERMINAL = new Set(['COMPLETED', 'FAILED', 'CANCELLED']);

type OtherEvent = { kind: 'notification'; notification: Notification } | { kind: 'notification.muted'; type: string; source: { jobId?: string; datasetId?: string } }
  | { kind: 'activity.changed' };

/** A notification or an activity change from the user's stream (not a card update); null for anything else. */
export function parseKind(data: string): OtherEvent | null {
  let wire: { kind?: unknown; notification?: unknown; type?: unknown; source?: unknown } | null;
  try {
    wire = JSON.parse(data) as typeof wire;
  } catch {
    return null;
  }
  if (!wire || typeof wire !== 'object') return null;
  if (wire.kind === 'activity.changed') return { kind: 'activity.changed' };
  // A notification the person turned the bell off for: nothing to show, but the data it is about is out of date.
  if (wire.kind === 'notification.muted' && typeof wire.type === 'string') {
    const source = wire.source && typeof wire.source === 'object' ? (wire.source as { jobId?: string; datasetId?: string }) : {};
    return { kind: 'notification.muted', type: wire.type, source };
  }
  const n = wire.notification as Partial<Notification> | undefined;
  if (wire.kind === 'notification' && n && typeof n.id === 'string' && typeof n.type === 'string' && typeof n.title === 'string') {
    return { kind: 'notification', notification: { level: 'info', body: '', createdAt: new Date().toISOString(), readAt: null, source: {}, ...n } as Notification };
  }
  return null;
}

class StopStream extends Error {}
class Reconnect extends Error {}

/** Where the stream got to. It outlives one connection, so a stream closed on purpose continues where it stopped. */
export interface ResumePoint {
  lastEventId: string | null;
}

interface JobUpdatesOptions {
  baseUrl: string;
  auth: AuthProvider;
  queryClient: QueryClient;
  signal: AbortSignal;
  fetch?: typeof fetch;
  reconnectMs?: number;
  resume?: ResumePoint;
}

/**
 * Follow `GET /api/v1/me/job-updates` and keep the cached job lists current.
 *
 * - The token travels in a header (never in the URL); a fresh one is read for every
 *   (re)connect, so a renewed session just works.
 * - `Last-Event-ID` is sent by the library after a drop, so nothing is missed. The
 *   library forgets it when the call ends; `resume` carries it to the next call.
 * - `gap` (the server could not replay) and a 401 refetch the lists, which are the
 *   truth. `reauth` ends the stream at token expiry; it reconnects with a new token.
 * - A 503 means live updates are off on this server: stop, the lists still work
 *   (they refetch on focus).
 */
export async function followJobUpdates({
  baseUrl,
  auth,
  queryClient,
  signal,
  fetch: fetchFn = fetch,
  reconnectMs = 1500,
  resume,
}: JobUpdatesOptions): Promise<void> {
  // Jobs seen in the stream that no cached list showed; each is fetched once, not once per tick.
  const unseen = new Set<string>();
  let opened = false;
  try {
    await fetchEventSource(`${baseUrl}/api/v1/me/job-updates`, {
      signal,
      openWhenHidden: true, // the library would close on every hide; `idleAway.ts` decides when to close
      // Lower case: the key the library itself overwrites as new ids arrive.
      ...(resume?.lastEventId ? { headers: { 'last-event-id': resume.lastEventId } } : {}),
      fetch: async (input, init) => {
        const token = await auth.getToken();
        const headers = new Headers(init?.headers);
        if (token) headers.set('Authorization', `Bearer ${token}`);
        return fetchFn(input, { ...init, headers });
      },
      async onopen(response) {
        if (response.ok && response.headers.get('content-type')?.startsWith(EventStreamContentType)) {
          // Opened again after a drop: read what was missed (the first open needs nothing, the panel reads on its own).
          if (opened) void queryClient.invalidateQueries({ queryKey: notificationsKey });
          opened = true;
          setUserStreamLive(true);
          return;
        }
        if (response.status === 503) throw new StopStream();
        if (response.status === 401) {
          await auth.refreshToken?.();
          void queryClient.invalidateQueries({ queryKey: jobKeys.lists() });
        }
        throw new Reconnect(String(response.status));
      },
      onmessage(event) {
        if (resume && event.id) resume.lastEventId = event.id;
        if (event.event === 'gap') {
          // The server could not replay everything: what the lists, the running work and the notifications say is the truth.
          void queryClient.invalidateQueries({ queryKey: jobKeys.lists() });
          void queryClient.invalidateQueries({ queryKey: activityKey });
          void queryClient.invalidateQueries({ queryKey: notificationsKey });
          return;
        }
        if (event.event === 'reauth') throw new Reconnect('reauth');
        // Other kinds of event share the stream: a notification (put at the top of the panel) or "what is running changed".
        const other = parseKind(event.data);
        if (other) {
          if (other.kind === 'notification') receiveNotification(queryClient, other.notification);
          else if (other.kind === 'notification.muted') refreshForNotification(queryClient, other.type, other.source);
          else void queryClient.invalidateQueries({ queryKey: activityKey });
          return;
        }
        const update = parseCardUpdate(event.data);
        if (!update) return;
        const found = patchJobLists(queryClient, update);
        patchActivity(queryClient, update);
        // A run that just ended: the lists (badge, progress bar) are re-read, so what the server says wins over what the stream last said.
        if (update.ended) void queryClient.invalidateQueries({ queryKey: jobKeys.lists() });
        const status = update.status?.toUpperCase();
        if (status && TERMINAL.has(status)) {
          unseen.delete(update.jobId);
        } else if (!found && !unseen.has(update.jobId)) {
          // A run started on a job none of the lists on screen shows (a tray, a list on another page).
          unseen.add(update.jobId);
          void queryClient.invalidateQueries({ queryKey: jobKeys.lists() });
        }
      },
      onclose() {
        setUserStreamLive(false);
        // The server ended the stream: connect again (the library resumes with Last-Event-ID).
        throw new Reconnect('closed');
      },
      onerror(error) {
        setUserStreamLive(false);
        if (error instanceof StopStream) throw error;
        return reconnectMs; // retry after a pause
      },
    });
  } catch (error) {
    if (!(error instanceof StopStream) && !signal.aborted) throw error;
  } finally {
    setUserStreamLive(false);
  }
}
