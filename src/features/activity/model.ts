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

/** What the browser tab shows while a run on the open job is going: "(34%) Tracking · street-cars". */
export function tabTitle(base: string, jobLabel: string, running: readonly ActivityEntry[], jobId: string | null): string {
  const mine = jobId ? running.find((entry) => entry.jobId === jobId) : undefined;
  if (!mine) return base;
  if (mine.kind === 'publish') return `${activityLabel(mine.kind)} · ${jobLabel}`;
  const percent = Math.round(Math.max(0, Math.min(99, mine.percent)));
  return `(${percent}%) ${activityLabel(mine.kind)} · ${jobLabel}`;
}

/** Where "Open" goes for work of this kind. Training and export belong to a dataset version, so they open there. */
export type OpenTarget =
  | { to: 'track' | 'review' }
  | { to: 'model'; runId: string }
  | { to: 'option'; datasetId: string; versionId: string; optionId: 'train' | 'export' }
  | { to: 'datasets' }
  | { to: 'dataset'; datasetId: string; versionId: string };

export function openTarget(entry: Pick<ActivityEntry, 'kind' | 'state' | 'runId' | 'datasetId' | 'versionId'>): OpenTarget {
  switch (entry.kind) {
    case 'quality':
    case 'reanchor':
      return { to: 'review' };
    case 'publish':
      // A finished publish opens its dataset; one that failed opens Review, where the dialog can try again.
      return entry.state === 'COMPLETED' && entry.datasetId && entry.versionId ? { to: 'dataset', datasetId: entry.datasetId, versionId: entry.versionId } : { to: 'review' };
    case 'training':
      if (entry.state === 'COMPLETED' && entry.runId) return { to: 'model', runId: entry.runId };
      return entry.datasetId && entry.versionId ? { to: 'option', datasetId: entry.datasetId, versionId: entry.versionId, optionId: 'train' } : { to: 'datasets' };
    case 'export':
      return entry.datasetId && entry.versionId ? { to: 'option', datasetId: entry.datasetId, versionId: entry.versionId, optionId: 'export' } : { to: 'datasets' };
    default:
      return { to: 'track' };
  }
}

/** Only these can be stopped from the panel; the entry's own `cancellable` must be true as well. */
export const STOPPABLE = new Set(['tracking', 'training']);
