import { pollMs } from '@/features/realtime/streamState.ts';
import { queryOptions } from '@tanstack/react-query';
import { z } from 'zod';
import type { Api } from '@/shared/api/client.ts';

export const trainingKeys = {
  runs: (jobId: string) => ['training-runs', jobId] as const,
  run: (runId: string) => ['training-run', runId] as const,
  models: ['catalog', 'training-models'] as const,
};

/** What the server accepts when starting a run (the same bounds as its request schema, for the form's own checks). */
export const LIMITS = {
  epochs: { min: 1, max: 1000, fallback: 50 },
  batchSize: { min: 1, max: 256, fallback: 16 },
  imageSize: { min: 32, max: 2048, fallback: 640 },
} as const;

const runSchema = z.object({
  runId: z.string(),
  status: z.string(),
  percent: z.number().nullish().catch(0),
  jobId: z.string().nullish().catch(null),
  modelId: z.string().nullish().catch(null),
  modelPath: z.string().nullish().catch(null),
  error: z.string().nullish().catch(null),
  startedAt: z.string().nullish().catch(null),
  finishedAt: z.string().nullish().catch(null),
});
export type TrainingRun = z.infer<typeof runSchema>;

const ACTIVE = new Set(['PREPARING', 'QUEUED', 'STARTING', 'TRAINING', 'CANCELLING']);

export const isActiveRun = (run: Pick<TrainingRun, 'status'> | null | undefined): boolean =>
  Boolean(run && ACTIVE.has(run.status.toUpperCase()));

export function parseRuns(raw: unknown): TrainingRun[] {
  return (Array.isArray(raw) ? raw : []).flatMap((item) => {
    const parsed = runSchema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
}

/** Newest first (run ids sort by creation time; the start time breaks ties). */
export function newestFirst(runs: TrainingRun[]): TrainingRun[] {
  return [...runs].sort((a, b) => (b.startedAt ?? '').localeCompare(a.startedAt ?? '') || b.runId.localeCompare(a.runId));
}

/** The run to show: the one in progress, else the newest. */
export function currentRun(runs: TrainingRun[]): TrainingRun | null {
  const sorted = newestFirst(runs);
  return sorted.find(isActiveRun) ?? sorted[0] ?? null;
}

export const polling = { ms: 5000 };

/**
 * The one training run from the job's run list (`features/runs`), in the shape this page's
 * helpers read: the run's percent is the overall percent the server sends.
 */
export function trainingRunFrom(jobRun: { runId: string; jobId?: string | null; state: string; percent: number; stage?: string | null; modelId?: string | null; modelPath?: string | null; error?: string | null; startedAt?: string | null; finishedAt?: string | null } | null | undefined): TrainingRun | null {
  if (!jobRun) return null;
  return {
    runId: jobRun.runId,
    status: jobRun.state,
    percent: jobRun.percent,
    jobId: jobRun.jobId ?? null,
    modelId: jobRun.modelId ?? null,
    modelPath: jobRun.modelPath ?? null,
    error: jobRun.error ?? null,
    startedAt: jobRun.startedAt ?? null,
    finishedAt: jobRun.finishedAt ?? null,
  };
}

const epochSchema = z.object({
  epoch: z.number(),
  boxLoss: z.number().nullish().catch(null),
  map5095: z.number().nullish().catch(null),
});
export type EpochPoint = z.infer<typeof epochSchema>;

const metricsSchema = z.object({
  epochs: z.array(z.unknown()).catch([]),
  finalMetrics: z.record(z.string(), z.unknown()).nullish().catch(null),
});

interface RunMetrics {
  epochs: EpochPoint[];
  finalMetrics: Record<string, unknown> | null;
}

export function parseMetrics(raw: unknown): RunMetrics {
  const parsed = metricsSchema.safeParse(raw ?? {});
  const data = parsed.success ? parsed.data : { epochs: [], finalMetrics: null };
  return {
    epochs: data.epochs.flatMap((p) => {
      const point = epochSchema.safeParse(p);
      return point.success ? [point.data] : [];
    }),
    finalMetrics: data.finalMetrics ?? null,
  };
}

/** One run with its per-epoch series (for the chart) and the weights' path. Re-read while the run is going. */
export function trainingRunOptions(api: Api, runId: string, active: boolean) {
  return queryOptions({
    queryKey: trainingKeys.run(runId),
    refetchInterval: active ? pollMs(polling.ms) : false,
    queryFn: async ({ signal }) => {
      const { data } = await api.GET('/api/v1/training-runs/{run_id}', {
        params: { path: { run_id: runId }, query: { include: 'metrics' } },
        signal,
      });
      const run = data as { metrics?: unknown; modelPath?: string | null } | undefined;
      return { ...parseMetrics(run?.metrics), modelPath: run?.modelPath ?? null };
    },
  });
}

const modelSchema = z.object({ id: z.string(), name: z.string() });

export function trainingModelsOptions(api: Api) {
  return queryOptions({
    queryKey: trainingKeys.models,
    staleTime: 10 * 60_000,
    queryFn: async ({ signal }) => {
      const raw = (await api.GET('/api/v1/catalog/training-models', { signal })).data as unknown;
      return (Array.isArray(raw) ? raw : []).flatMap((m) => {
        const parsed = modelSchema.safeParse(m);
        return parsed.success ? [parsed.data] : [];
      });
    },
  });
}

const LABELS: Record<string, string> = {
  PREPARING: 'Preparing the dataset…',
  QUEUED: 'Waiting for a GPU worker',
  STARTING: 'Starting the GPU worker…',
  CANCELLING: 'Stopping…',
  COMPLETED: 'Training finished',
  CANCELLED: 'Training was cancelled',
  FAILED: 'Training failed',
};

export function runLabel(run: TrainingRun, epochs: EpochPoint[]): string {
  const status = run.status.toUpperCase();
  if (status === 'TRAINING') {
    const last = epochs[epochs.length - 1];
    return last ? `Training, epoch ${last.epoch} done` : 'Training…';
  }
  return LABELS[status] ?? run.status;
}

export type FormValues = { epochs: string; batchSize: string; imageSize: string };

/** Checks the form against the server's bounds; returns a message per field that is wrong. */
export function validateForm(values: FormValues): Partial<Record<keyof FormValues, string>> {
  const errors: Partial<Record<keyof FormValues, string>> = {};
  for (const [key, limit] of Object.entries(LIMITS) as Array<[keyof typeof LIMITS, (typeof LIMITS)[keyof typeof LIMITS]]>) {
    const n = Number(values[key]);
    if (!Number.isInteger(n) || n < limit.min || n > limit.max) errors[key] = `Enter a whole number from ${limit.min} to ${limit.max}.`;
  }
  return errors;
}
