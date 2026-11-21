import type { ActivityEntry } from './queries.ts';
import { activityLabel } from '@/features/jobs/activity.ts';

/** What the browser tab shows while a run on the open job is going: "(34%) Tracking · street-cars". */
export function tabTitle(base: string, jobLabel: string, running: readonly ActivityEntry[], jobId: string | null): string {
  const mine = jobId ? running.find((entry) => entry.jobId === jobId) : undefined;
  if (!mine) return base;
  // A publish is a short step with no percent.
  if (mine.kind === 'publish') return `${activityLabel(mine.kind)} · ${jobLabel}`;
  const percent = Math.round(Math.max(0, Math.min(99, mine.percent)));
  return `(${percent}%) ${activityLabel(mine.kind)} · ${jobLabel}`;
}
