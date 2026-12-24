import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, type ReactNode } from 'react';
import { useServices } from '@/app/services.tsx';
import { activityCenterKey } from '@/features/activity/queries.ts';
import { activityKey } from '@/features/jobs/activity.ts';
import { jobKeys } from '@/features/jobs/queries.ts';
import { notificationsKey } from '@/features/notifications/queries.ts';
import { isApiError } from '@/shared/api/problem.ts';
import { awayTiming, SignedOut, startAwayWatch, useAway } from '@/shared/lib/idleAway.ts';
import { followJobUpdates, type ResumePoint } from './jobUpdates.ts';

/**
 * Keeps every job list live while the app is open; closes the stream when it unmounts. A tab left hidden with nothing running
 * closes it too (see `idleAway.ts`), and opens it again from the last event when the tab is shown.
 */
export function RealtimeProvider({ children }: { children: ReactNode }) {
  const { api, config, auth, streamFetch } = useServices();
  const queryClient = useQueryClient();
  const away = useAway();
  const resume = useRef<ResumePoint>({ lastEventId: null });
  const wasAway = useRef(false);

  // "Busy" is the server's list of waiting and running work. The cached copy is not told when a run starts, so before the
  // streams are closed the list is read again.
  useEffect(
    () =>
      startAwayWatch({
        isBusy: () => (queryClient.getQueryData<{ items: unknown[] }>(activityCenterKey)?.items.length ?? 0) > 0,
        subscribeBusy: (onChange) => queryClient.getQueryCache().subscribe(onChange),
        checkBusy: async (dropped) => {
          // Given up when it takes too long, or when nobody waits for the answer any more.
          const request = new AbortController();
          const giveUp = () => request.abort();
          const timeout = setTimeout(giveUp, awayTiming.readTimeoutMs);
          dropped.addEventListener('abort', giveUp);
          try {
            const data = (await api.GET('/api/v1/me/activity', { signal: request.signal })).data!;
            if (!dropped.aborted) queryClient.setQueryData(activityCenterKey, data);
            return data.items.length > 0;
          } catch (error) {
            if (isApiError(error) && error.status === 401) throw new SignedOut();
            throw error;
          } finally {
            clearTimeout(timeout);
            dropped.removeEventListener('abort', giveUp);
          }
        },
      }),
    [api, queryClient],
  );

  useEffect(() => {
    if (away) {
      wasAway.current = true;
      return;
    }
    if (wasAway.current) {
      wasAway.current = false;
      // Whatever happened in between (work started elsewhere, a notification) is read again.
      for (const queryKey of [jobKeys.lists(), notificationsKey, activityKey]) void queryClient.invalidateQueries({ queryKey });
    }
    const controller = new AbortController();
    void followJobUpdates({
      baseUrl: config.apiBaseUrl,
      auth,
      queryClient,
      signal: controller.signal,
      resume: resume.current,
      ...(streamFetch ? { fetch: streamFetch } : {}),
    }).catch((error: unknown) => console.error('Live updates stopped', error));
    return () => controller.abort();
  }, [config.apiBaseUrl, auth, streamFetch, queryClient, away]);

  return children;
}
