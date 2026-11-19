import { queryOptions } from '@tanstack/react-query';
import { z } from 'zod';
import type { Api } from '@/shared/api/client.ts';

export const trackingKeys = {
  runs: (jobId: string) => ['tracking-runs', jobId] as const,
  models: ['catalog', 'tracking-models'] as const,
};

const runSchema = z.object({
  runId: z.string(),
  jobId: z.string(),
  state: z.string(),
  progress: z.number().nullish().catch(null),
  stage: z.string().nullish().catch(null),
  currentFrame: z.number().nullish().catch(null),
  totalFrames: z.number().nullish().catch(null),
  queuePosition: z.number().nullish().catch(null),
  queuedAt: z.string().nullish().catch(null),
  startedAt: z.string().nullish().catch(null),
  finishedAt: z.string().nullish().catch(null),
  error: z.string().nullish().catch(null),
});

export type TrackingRun = z.infer<typeof runSchema>;

/** States in which a run still holds the job (nothing else may start). */
const ACTIVE = new Set(['QUEUED', 'RETRYING', 'STARTING', 'RUNNING', 'FINALIZING', 'CANCELLING']);

export function isActive(run: Pick<TrackingRun, 'state'> | null | undefined): boolean {
  return Boolean(run && ACTIVE.has(run.state.toUpperCase()));
}

export function parseRuns(raw: unknown): TrackingRun[] {
  return (Array.isArray(raw) ? raw : []).flatMap((item) => {
    const parsed = runSchema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
}

/** The run to show: the one in progress, else the most recent. Run ids sort by creation time. */
export function currentRun(runs: TrackingRun[]): TrackingRun | null {
  const sorted = [...runs].sort((a, b) => a.runId.localeCompare(b.runId));
  return sorted.filter(isActive).pop() ?? sorted.pop() ?? null;
}

/** The interval in use (tests shorten it). */
export const polling = { ms: 15000 };

/**
 * The one tracking run from the job's run list (`features/runs`), in the shape this page's
 * helpers read: the run's percent is the overall percent the server sends.
 */
export function trackingRunFrom(jobRun: { runId: string; jobId: string; state: string; percent: number; stage?: string | null; currentFrame?: number | null; totalFrames?: number | null; queuePosition?: number | null; queuedAt?: string | null; startedAt?: string | null; finishedAt?: string | null; error?: string | null } | null | undefined): TrackingRun | null {
  if (!jobRun) return null;
  return {
    runId: jobRun.runId,
    jobId: jobRun.jobId,
    state: jobRun.state,
    progress: jobRun.percent,
    stage: jobRun.stage ?? null,
    currentFrame: jobRun.currentFrame ?? null,
    totalFrames: jobRun.totalFrames ?? null,
    queuePosition: jobRun.queuePosition ?? null,
    queuedAt: jobRun.queuedAt ?? null,
    startedAt: jobRun.startedAt ?? null,
    finishedAt: jobRun.finishedAt ?? null,
    error: jobRun.error ?? null,
  };
}

const modelSchema = z.object({ id: z.string(), name: z.string(), description: z.string().optional(), default: z.boolean().optional() });

export function trackingModelsOptions(api: Api) {
  return queryOptions({
    queryKey: trackingKeys.models,
    staleTime: 10 * 60_000,
    queryFn: async ({ signal }) => {
      const raw = (await api.GET('/api/v1/catalog/tracking-models', { signal })).data as unknown;
      return (Array.isArray(raw) ? raw : []).flatMap((m) => {
        const parsed = modelSchema.safeParse(m);
        return parsed.success ? [parsed.data] : [];
      });
    },
  });
}

/** "Tracking 126 of 300 frames", "Waiting in line (2nd)", ... for people. */
export function runSummary(run: TrackingRun): string {
  const state = run.state.toUpperCase();
  if (state === 'QUEUED' || state === 'RETRYING') {
    const place = run.queuePosition;
    return place && place > 1 ? `Waiting in line (${ordinal(place)})` : 'Waiting for a GPU worker';
  }
  if (state === 'STARTING') return 'Starting the GPU worker…';
  if (state === 'CANCELLING') return 'Stopping…';
  if (state === 'COMPLETED') return 'Tracking finished';
  if (state === 'CANCELLED') return 'Tracking was cancelled';
  if (state === 'FAILED') return 'Tracking failed';
  if (run.stage === 'downloading') return 'Downloading the video…';
  if (run.stage === 'publishing') return 'Saving the results…';
  if (run.currentFrame != null && run.totalFrames) return `Tracking frame ${run.currentFrame} of ${run.totalFrames}`;
  return 'Tracking…';
}

function ordinal(n: number): string {
  const rest = n % 100;
  if (rest >= 11 && rest <= 13) return `${n}th`;
  return `${n}${{ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th'}`;
}
