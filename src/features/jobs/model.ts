import { z } from 'zod';
import type { components } from '@/shared/api/schema';
import { placementSchema } from '@/features/compute/types.ts';
import type { UploadEntry } from '@/features/uploads/uploadManager.ts';
import { relativeTime } from '@/shared/lib/format.ts';
import { statusOf } from '@/shared/ui/status.ts';
import { applyActivity, parseActivities } from './activity.ts';
import { STEP_LABELS, stepSegments } from './steps.ts';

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
  // Where the run is: kept as it came, so a live patch does not drop the machine's name.
  placement: z.unknown().optional().catch(undefined),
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

/** The created date as the mock draws it: relative while recent, then the month and the day ("Dec 22"). */
export function createdLabel(iso: string | null | undefined): string {
  if (!iso) return '—';
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return '—';
  if (Date.now() - then < 7 * 86_400_000) return relativeTime(iso);
  return new Date(then).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/** How full each of the three bars (Annotate, Track, Review) is: the step in progress at the live percent, the steps behind it full, the rest empty. */
export function barSegments(card: JobCard): number[] {
  const live = parseLive(card.live);
  const running = !card.draft && ACTIVE_STATUSES.has(card.status.toUpperCase());
  return stepSegments(card.step, shownPercent(live?.percent ?? 0, !running));
}

/** The machine a run of the job is on, from the live update's placement (cloud runs send none). */
export function machineOf(card: JobCard): string | null {
  const raw = card.live?.placement;
  if (raw == null || typeof raw !== 'object') return null;
  const parsed = placementSchema.safeParse(raw);
  return parsed.success && parsed.data.type === 'machine' ? (parsed.data.machineName ?? null) : null;
}

/** The one line the list shows for a job's state: the word of today's status vocabulary, with the machine where a run names one. */
export interface StatusLine {
  text: string;
  /** How the line is coloured: plain, done (published), attention (upload), failed, or live (work running now). */
  tone: 'ink' | 'ok' | 'warn' | 'bad' | 'live';
}

/** The status line of a card: running work first (with its percent and the machine), then failed or stopped work, then how far the job got. */
export function statusLine(card: JobCard, upload?: UploadEntry): StatusLine {
  const live = parseLive(card.live);
  const status = card.status.toUpperCase();
  const finishedLive = live?.status && TERMINAL_STATUSES.has(live.status.toUpperCase()) ? live.status.toUpperCase() : null;
  const running = !card.draft && ACTIVE_STATUSES.has(status);
  if (upload?.phase === 'verifying') return { text: 'Checking video', tone: 'warn' };
  if (upload && (upload.phase === 'uploading' || upload.phase === 'starting')) {
    const percent = upload.total > 0 ? Math.max(0, Math.min(99, Math.round((upload.sent / upload.total) * 100))) : 0;
    return { text: percent > 0 ? `Uploading ${percent}%` : 'Uploading', tone: 'warn' };
  }
  const terminal = finishedLive ?? status;
  if (terminal === 'FAILED') return { text: 'Tracking failed', tone: 'bad' };
  if (terminal === 'CANCELLED') return { text: 'Tracking stopped', tone: 'bad' };
  if (terminal === 'QUEUED' && !card.draft) return { text: 'Queued', tone: 'ink' };
  if (running) {
    // The mock draws the tracking line with a comma between the word and the percent; the other running words keep status.ts's.
    const base = status === 'TRACKING' ? `Tracking, ${shownPercent(live?.percent ?? 0, !running)}%` : statusOf({ status: card.status, draft: card.draft, percent: live?.percent ?? 0, stage: live?.stage }).label;
    const machine = machineOf(card);
    return { text: machine ? `${base} · ${machine}` : base, tone: 'live' };
  }
  if (!card.videoFile && !card.draft) return { text: 'Upload not finished', tone: 'warn' };
  if ((card.flaggedPending ?? 0) > 0) return { text: `${card.flaggedPending} frames to review`, tone: 'ink' };
  if (card.published || card.step === 'published') return { text: STEP_LABELS.published, tone: 'ok' };
  if (card.step != null && STEP_LABELS[card.step as keyof typeof STEP_LABELS]) return { text: STEP_LABELS[card.step as keyof typeof STEP_LABELS], tone: 'ink' };
  const fallback = statusOf({ status: card.status, draft: card.draft, percent: live?.percent ?? 0, stage: live?.stage });
  return { text: fallback.label, tone: fallback.key === 'published' ? 'ok' : fallback.key === 'failed' || fallback.key === 'stopped' ? 'bad' : 'ink' };
}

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
