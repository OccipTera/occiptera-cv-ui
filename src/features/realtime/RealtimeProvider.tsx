import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, type ReactNode } from 'react';
import { useServices } from '@/app/services.tsx';
import { activityCenterKey } from '@/features/activity/queries.ts';
import { activityKey } from '@/features/jobs/activity.ts';
import { jobKeys } from '@/features/jobs/queries.ts';
import { notificationsKey } from '@/features/notifications/queries.ts';
import { startAwayWatch, useAway } from '@/shared/lib/idleAway.ts';
import { followJobUpdates, type ResumePoint } from './jobUpdates.ts';

/**
 * Keeps every job list live while the app is open; closes the stream when it unmounts. A tab left hidden with nothing running
 * closes it too (see `idleAway.ts`), and opens it again from the last event when the tab is shown.
 */
export function RealtimeProvider({ children }: { children: ReactNode }) {
  const { config, auth, streamFetch } = useServices();
  const queryClient = useQueryClient();
  const away = useAway();
  const resume = useRef<ResumePoint>({ lastEventId: null });
  const wasAway = useRef(false);

  // "Busy" is the server's list of waiting and running work, which the stream keeps current while it is open.
  useEffect(
    () =>
      startAwayWatch({
        isBusy: () => (queryClient.getQueryData<{ items: unknown[] }>(activityCenterKey)?.items.length ?? 0) > 0,
        subscribeBusy: (onChange) => queryClient.getQueryCache().subscribe(onChange),
      }),
    [queryClient],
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
