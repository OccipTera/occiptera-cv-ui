import { z } from 'zod';
import type { Tone } from '@/shared/ui/Badge.tsx';
import type { components } from '@/shared/api/schema';
import { applyActivity, parseActivities } from './activity.ts';

export type JobCard = components['schemas']['JobCard'];

/** Statuses of a job that is being worked on right now. */
export const ACTIVE_STATUSES = new Set(['QUEUED', 'INITIALIZING', 'PROMPTING', 'TRACKING', 'QUALITY_CHECK', 'EXPORTING']);
export const TERMINAL_STATUSES = new Set(['COMPLETED', 'FAILED', 'CANCELLED']);

const STATUS_INFO: Record<string, { label: string; tone: Tone }> = {
  DRAFT: { label: 'Draft', tone: 'neutral' },
  QUEUED: { label: 'Queued', tone: 'info' },
  INITIALIZING: { label: 'Starting', tone: 'info' },
  PROMPTING: { label: 'Preparing', tone: 'info' },
  TRACKING: { label: 'Tracking', tone: 'info' },
  QUALITY_CHECK: { label: 'Checking', tone: 'info' },
  EXPORTING: { label: 'Exporting', tone: 'info' },
  COMPLETED: { label: 'Completed', tone: 'success' },
  FAILED: { label: 'Failed', tone: 'danger' },
  CANCELLED: { label: 'Cancelled', tone: 'warn' },
};

/** A status this build does not know shows neutrally instead of breaking the card. */
export function statusInfo(status: string, draft = false): { label: string; tone: Tone } {
  if (draft) return STATUS_INFO.DRAFT!;
  return STATUS_INFO[status.toUpperCase()] ?? { label: status || 'Unknown', tone: 'neutral' };
}

const liveSchema = z.object({
  percent: z.number().catch(0),
  stage: z.string().optional().catch(undefined),
  status: z.string().optional().catch(undefined),
  etaSeconds: z.number().nullable().optional().catch(undefined),
  currentFrame: z.number().nullable().optional().catch(undefined),
  totalFrames: z.number().nullable().optional().catch(undefined),
});

export type Live = z.infer<typeof liveSchema>;

export function parseLive(raw: unknown): Live | null {
  if (raw == null || typeof raw !== 'object') return null;
  const result = liveSchema.safeParse(raw);
  return result.success ? result.data : null;
}

/**
 * The percent to show for work that is still running: never 100 until it has actually finished (the last steps,
 * saving results and the quality check, run after the counter reaches its end). Every progress bar uses this one rule.
 */
export function shownPercent(percent: number, finished: boolean): number {
  const clamped = Math.max(0, Math.min(100, percent));
  return finished ? clamped : Math.min(99, clamped);
}

/** "Tracking 42%", "Queued", ... */
export function liveLabel(live: Live): string {
  const percent = `${Math.round(shownPercent(live.percent, false))}%`;
  switch (live.stage) {
    case 'queued':
      return 'Queued';
    case 'downloading':
      return 'Downloading video…';
    case 'staging':
    case 'extracting':
      return 'Preparing frames…';
    case 'publishing':
      return 'Saving results…';
    case 'quality':
      return `Quality check ${percent}`;
    case 'training':
      return `Training ${percent}`;
    default:
      return live.percent > 0 ? `Tracking ${percent}` : 'Starting…';
  }
}

/** One event from the job-updates stream: only what changed is present. */
export const cardUpdateSchema = z.object({
  jobId: z.string(),
  status: z.string().optional(),
  stage: z.string().optional(),
  percent: z.number().optional(),
  etaSeconds: z.number().nullable().optional(),
  // Which kind of work the event is about (tracking, training, ...), and whether that work just ended.
  scope: z.string().optional(),
  ended: z.boolean().optional(),
});

export type CardUpdate = z.infer<typeof cardUpdateSchema>;

/** The new card after an update; fields the event does not carry keep their value. */
export function applyUpdateToCard(card: JobCard, update: CardUpdate): JobCard {
  if (card.jobId !== update.jobId) return card;
  const previous = parseLive(card.live) ?? { percent: 0 };
  const live: Live = {
    ...previous,
    percent: update.percent ?? previous.percent,
    ...(update.stage !== undefined ? { stage: update.stage } : {}),
    ...(update.status !== undefined ? { status: update.status } : {}),
    ...(update.etaSeconds !== undefined ? { etaSeconds: update.etaSeconds } : {}),
  };
  const activity = applyActivity(parseActivities(card.activity), update, (base) => base) as unknown as JobCard['activity'];
  return { ...card, status: update.status ?? card.status, live, activity };
}
