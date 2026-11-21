import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { useApi } from '@/app/services.tsx';
import { jobLabel } from '@/shared/lib/format.ts';
import { activityLabel } from '@/features/jobs/activity.ts';
import { jobKeys } from '@/features/jobs/queries.ts';
import { libraryKeys } from '@/features/library/queries.ts';
import { versionsKey } from '@/features/publish/versions.ts';
import { tabTitle } from './model.ts';
import { readNotifyPreference } from './notifyPreference.ts';
import { activityCenterOptions } from './queries.ts';

/**
 * What the Activity center does besides listing: one quiet message on arrival when work ended while the person was away,
 * the tab title while a run on the open job is going, and (if switched on) a notification when a run ends in a hidden tab.
 */
export function useActivityEffects(jobId: string | null): void {
  const api = useApi();
  const queryClient = useQueryClient();
  const data = useQuery(activityCenterOptions(api)).data;
  const known = useRef<Set<string> | null>(null);
  const publishesSeen = useRef<Set<string> | null>(null);

  // A publish that ended since the last look: the job's versions, its workspace and the dataset lists are out of date.
  useEffect(() => {
    if (!data) return;
    const ended = (data.recent ?? []).filter((entry) => entry.kind === 'publish');
    const before = publishesSeen.current;
    publishesSeen.current = new Set(ended.map((entry) => entry.runId));
    if (before === null) return;
    for (const entry of ended.filter((e) => !before.has(e.runId))) {
      void queryClient.invalidateQueries({ queryKey: versionsKey(entry.jobId) });
      void queryClient.invalidateQueries({ queryKey: jobKeys.workspace(entry.jobId) });
      void queryClient.invalidateQueries({ queryKey: libraryKeys.datasets });
      void queryClient.invalidateQueries({ queryKey: ['datasets'] });
    }
  }, [data, queryClient]);

  // The tab title follows the run on the open job and goes back when it ends.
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

  // A run ended while this tab was hidden: say so, if the person asked.
  useEffect(() => {
    if (!data) return;
    const ended = new Set((data.recent ?? []).map((entry) => entry.runId));
    if (known.current === null) {
      known.current = ended; // what was already over when the page opened is not news
      return;
    }
    const fresh = (data.recent ?? []).filter((entry) => !known.current!.has(entry.runId));
    known.current = ended;
    if (fresh.length === 0 || !document.hidden || !readNotifyPreference()) return;
    for (const entry of fresh) {
      const outcome = entry.state === 'COMPLETED' ? 'finished' : entry.state === 'FAILED' ? 'failed' : 'stopped';
      try {
        new Notification(`${activityLabel(entry.kind)} ${outcome}`, { body: `${entry.jobName ?? jobLabel(entry.jobId)}${entry.error ? `: ${entry.error}` : ''}` });
      } catch {
        /* the browser refused; the Activity center still shows it */
      }
    }
  }, [data]);
}
