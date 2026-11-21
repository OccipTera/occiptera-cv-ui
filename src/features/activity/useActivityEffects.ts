import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useApi } from '@/app/services.tsx';
import { jobLabel } from '@/shared/lib/format.ts';
import { tabTitle } from './model.ts';
import { activityCenterOptions } from './queries.ts';

/** The tab title follows the run on the open job and goes back when it ends. (What ended is a notification: see `useNotificationEffects`.) */
export function useActivityEffects(jobId: string | null): void {
  const api = useApi();
  const data = useQuery(activityCenterOptions(api)).data;

  useEffect(() => {
    if (!data) return undefined;
    const base = document.title.replace(/^\(\d+%\)\s.*? · .*$/, '') || document.title;
    const mine = jobId ? data.items.find((entry) => entry.jobId === jobId) : undefined;
    const next = tabTitle(base, mine?.jobName ?? (jobId ? jobLabel(jobId) : ''), data.items, jobId);
    const before = document.title;
    if (next !== before) document.title = next;
    return () => {
      document.title = base;
    };
  }, [data, jobId]);
}
