import { fetchEventSource, EventStreamContentType } from '@microsoft/fetch-event-source';
import type { InfiniteData, QueryClient } from '@tanstack/react-query';
import type { AuthProvider } from '@/shared/api/auth.ts';
import { applyUpdateToCard, cardUpdateSchema, type CardUpdate, type JobCard } from '@/features/jobs/model.ts';
import { patchActivity } from '@/features/jobs/activity.ts';
import { jobKeys } from '@/features/jobs/queries.ts';
import type { components } from '@/shared/api/schema';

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

class StopStream extends Error {}
class Reconnect extends Error {}

interface JobUpdatesOptions {
  baseUrl: string;
  auth: AuthProvider;
  queryClient: QueryClient;
  signal: AbortSignal;
  fetch?: typeof fetch;
  reconnectMs?: number;
}

/**
 * Follow `GET /api/v1/me/job-updates` and keep the cached job lists current.
 *
 * - The token travels in a header (never in the URL); a fresh one is read for every
 *   (re)connect, so a renewed session just works.
 * - `Last-Event-ID` is sent by the library after a drop, so nothing is missed.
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
}: JobUpdatesOptions): Promise<void> {
  // Jobs seen in the stream that no cached list showed; each is fetched once, not once per tick.
  const unseen = new Set<string>();
  try {
    await fetchEventSource(`${baseUrl}/api/v1/me/job-updates`, {
      signal,
      openWhenHidden: true,
      fetch: async (input, init) => {
        const token = await auth.getToken();
        const headers = new Headers(init?.headers);
        if (token) headers.set('Authorization', `Bearer ${token}`);
        return fetchFn(input, { ...init, headers });
      },
      async onopen(response) {
        if (response.ok && response.headers.get('content-type')?.startsWith(EventStreamContentType)) return;
        if (response.status === 503) throw new StopStream();
        if (response.status === 401) {
          await auth.refreshToken?.();
          void queryClient.invalidateQueries({ queryKey: jobKeys.lists() });
        }
        throw new Reconnect(String(response.status));
      },
      onmessage(event) {
        if (event.event === 'gap') {
          void queryClient.invalidateQueries({ queryKey: jobKeys.lists() });
          return;
        }
        if (event.event === 'reauth') throw new Reconnect('reauth');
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
        // The server ended the stream: connect again (the library resumes with Last-Event-ID).
        throw new Reconnect('closed');
      },
      onerror(error) {
        if (error instanceof StopStream) throw error;
        return reconnectMs; // retry after a pause
      },
    });
  } catch (error) {
    if (!(error instanceof StopStream) && !signal.aborted) throw error;
  }
}
