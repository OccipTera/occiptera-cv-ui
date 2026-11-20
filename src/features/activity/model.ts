import type { ActivityEntry } from './queries.ts';
import { activityLabel } from '@/features/jobs/activity.ts';

const time = (iso: string | null | undefined): number => {
  const value = Date.parse(iso ?? '');
  return Number.isFinite(value) ? value : 0;
};

export interface ActivityGroups {
  running: ActivityEntry[];
  /** Ended after the person last looked. */
  away: ActivityEntry[];
  /** Ended before that (within the week the server keeps). */
  earlier: ActivityEntry[];
}

/** Sorts the server's lists into the three groups the panel shows. With no "seen" time yet, everything recent counts as new. */
export function groupActivity(data: { items: ActivityEntry[]; recent?: ActivityEntry[]; activitySeenAt?: string | null | undefined }): ActivityGroups {
  const seen = time(data.activitySeenAt);
  const away: ActivityEntry[] = [];
  const earlier: ActivityEntry[] = [];
  for (const entry of data.recent ?? []) (time(entry.finishedAt) > seen ? away : earlier).push(entry);
  return { running: data.items, away, earlier };
}

/** "2 finished, 1 failed" (stopped runs count with neither). Empty when nothing ended. */
export function awaySummary(away: readonly ActivityEntry[]): string {
  const failed = away.filter((entry) => entry.state === 'FAILED').length;
  const finished = away.filter((entry) => entry.state === 'COMPLETED').length;
  const parts = [finished ? `${finished} finished` : '', failed ? `${failed} failed` : ''].filter(Boolean);
  return parts.join(', ');
}

/** What the browser tab shows while a run on the open job is going: "(34%) Tracking · Job#1002". */
export function tabTitle(base: string, jobLabel: string, running: readonly ActivityEntry[], jobId: string | null): string {
  const mine = jobId ? running.find((entry) => entry.jobId === jobId) : undefined;
  if (!mine) return base;
  const percent = Math.round(Math.max(0, Math.min(99, mine.percent)));
  return `(${percent}%) ${activityLabel(mine.kind)} · ${jobLabel}`;
}

/** Where "Open" goes for work of this kind. */
export type OpenTarget = { to: 'track' | 'review' | 'train' | 'dataset' };

export function openTarget(kind: string): OpenTarget['to'] {
  switch (kind) {
    case 'quality':
    case 'reanchor':
      return 'review';
    case 'training':
      return 'train';
    case 'export':
      return 'dataset';
    default:
      return 'track';
  }
}

/** Only these can be stopped from the panel; the entry's own `cancellable` must be true as well. */
export const STOPPABLE = new Set(['tracking', 'training']);
