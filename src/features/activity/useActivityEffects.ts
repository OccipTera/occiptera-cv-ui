import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { useApi } from '@/app/services.tsx';
import { jobLabel } from '@/shared/lib/format.ts';
import { activityLabel } from '@/features/jobs/activity.ts';
import { toast } from '@/shared/ui/toast.ts';
import { awaySummary, groupActivity, tabTitle } from './model.ts';
import { readNotifyPreference } from './notifyPreference.ts';
import { activityCenterOptions } from './queries.ts';

/**
 * What the Activity center does besides listing: one quiet message on arrival when work ended while the person was away,
 * the tab title while a run on the open job is going, and (if switched on) a notification when a run ends in a hidden tab.
 */
export function useActivityEffects(jobId: string | null): void {
  const api = useApi();
  const data = useQuery(activityCenterOptions(api)).data;
  const greeted = useRef(false);
  const known = useRef<Set<string> | null>(null);

  // On arrival: one message for everything that ended since the person last looked.
  useEffect(() => {
    if (!data || greeted.current) return;
    greeted.current = true;
    const summary = awaySummary(groupActivity(data).away);
    if (summary) toast.info(`While you were away: ${summary}. Open Activity in the top bar to see them.`, 'activity-away');
  }, [data]);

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
