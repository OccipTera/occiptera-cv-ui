import { queryOptions } from '@tanstack/react-query';
import { z } from 'zod';
import type { Api } from '@/shared/api/client.ts';

const trackingKeys = {
  runs: (jobId: string) => ['tracking-runs', jobId] as const,
  models: ['catalog', 'tracking-models'] as const,
};

type TrackingRun = {
  runId: string;
  jobId: string;
  state: string;
  progress: number | null;
  stage: string | null;
  currentFrame: number | null;
  totalFrames: number | null;
  queuePosition: number | null;
  queuedAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  error: string | null;
};

/** States in which a run still holds the job (nothing else may start). */
const ACTIVE = new Set(['QUEUED', 'RETRYING', 'STARTING', 'RUNNING', 'FINALIZING', 'CANCELLING']);

export function isActive(run: Pick<TrackingRun, 'state'> | null | undefined): boolean {
  return Boolean(run && ACTIVE.has(run.state.toUpperCase()));
}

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
