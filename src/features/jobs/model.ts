import { z } from 'zod';
import type { components } from '@/shared/api/schema';
import { applyActivity, parseActivities } from './activity.ts';

export type JobCard = components['schemas']['JobCard'];

/** Statuses of a job that is being worked on right now. */
export const ACTIVE_STATUSES = new Set(['QUEUED', 'INITIALIZING', 'PROMPTING', 'TRACKING', 'QUALITY_CHECK', 'EXPORTING']);
export const TERMINAL_STATUSES = new Set(['COMPLETED', 'FAILED', 'CANCELLED']);

const liveSchema = z.object({
  percent: z.number().catch(0),
  stage: z.string().optional().catch(undefined),
  status: z.string().optional().catch(undefined),
  etaSeconds: z.number().nullable().optional().catch(undefined),
  currentFrame: z.number().nullable().optional().catch(undefined),
  totalFrames: z.number().nullable().optional().catch(undefined),
});

type Live = z.infer<typeof liveSchema>;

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
