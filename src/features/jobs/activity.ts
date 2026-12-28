import { type QueryClient } from '@tanstack/react-query';
import { shownPercent } from './model.ts';

/**
 * Background work on a job: tracking, training, the quality check, re-annotating. One entry per piece of work.
 * A new kind of background work shows up on the cards and in the top bar once the server reports it; add its
 * label here (an unknown kind still shows, under its own name).
 */
interface Activity {
  kind: string;
  state?: string;
  percent: number;
  stage?: string | null;
}

interface JobActivity extends Activity {
  jobId: string;
}

const ACTIVITY_LABELS: Record<string, string> = {
  tracking: 'Tracking',
  training: 'Training',
  quality: 'Quality check',
  reanchor: 'Re-annotating',
  export: 'Export',
  evaluation: 'Evaluation',
  prediction: 'Trying a model',
  publish: 'Publish',
};

export const activityKey = ['activity'] as const;

export const activityLabel = (kind: string): string => ACTIVITY_LABELS[kind] ?? `${kind.charAt(0).toUpperCase()}${kind.slice(1)}`;

/** "Training 42%", or "Tracking: waiting" for work not started yet. */
export function activityText(activity: Activity): string {
  const label = activityLabel(activity.kind);
  const state = activity.state?.toUpperCase();
  if (state === 'QUEUED' || state === 'RETRYING') return `${label}: waiting`;
  if (state === 'CANCELLING') return `${label}: stopping`;
  if (state === 'STARTING') return `${label}: starting`;
  return `${label} ${Math.round(shownPercent(activity.percent, false))}%`;
}

/** A card's activity as the list endpoint sends it, tolerating anything unexpected. */
export function parseActivities(raw: unknown): Activity[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    const entry = item as Partial<Activity> | null;
    return entry && typeof entry.kind === 'string' ? [{ kind: entry.kind, state: entry.state, percent: Number(entry.percent ?? 0), stage: entry.stage ?? null }] : [];
  });
}

/** The fields of a live event that decide what is running. */
interface ActivityUpdate {
  scope?: string | undefined;
  percent?: number | undefined;
  stage?: string | undefined;
  ended?: boolean | undefined;
}

/** The list after one live event: the matching entry moves, a new kind appears, an ended one goes. */
export function applyActivity<T extends Activity>(items: T[], update: ActivityUpdate, make: (base: Activity) => T): T[] {
  const kind = update.scope;
  if (!kind || !(kind in ACTIVITY_LABELS)) return items;
  const index = items.findIndex((item) => item.kind === kind);
  if (update.ended) return index === -1 ? items : items.filter((_, i) => i !== index);
  if (index === -1) return [...items, make({ kind, state: 'RUNNING', percent: update.percent ?? 0, stage: update.stage ?? null })];
  const current = items[index]!;
  const next = { ...current, state: 'RUNNING', percent: update.percent ?? current.percent, stage: update.stage ?? current.stage };
  return items.map((item, i) => (i === index ? next : item));
}

/** Keep the top bar's list current from the live stream; an ended piece of work is also re-read, so a follow-on one appears. */
export function patchActivity(queryClient: QueryClient, update: ActivityUpdate & { jobId: string }): void {
  queryClient.setQueryData<JobActivity[]>(activityKey, (items) => {
    if (!items) return items;
    const forJob = items.filter((item) => item.jobId === update.jobId);
    const others = items.filter((item) => item.jobId !== update.jobId);
    return [...others, ...applyActivity(forJob, update, (base) => ({ ...base, jobId: update.jobId }))];
  });
  if (update.ended) void queryClient.invalidateQueries({ queryKey: activityKey });
}
