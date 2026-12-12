import { pollMs } from '@/features/realtime/streamState.ts';
import { queryOptions } from '@tanstack/react-query';
import { z } from 'zod';
import type { Api } from '@/shared/api/client.ts';
import type { ContractParameter } from './contract.ts';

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

type TrainingRun = {
  runId: string;
  status: string;
  percent: number;
  jobId: string | null;
  modelId: string | null;
  modelPath: string | null;
  error: string | null;
  startedAt: string | null;
  finishedAt: string | null;
};

const ACTIVE = new Set(['PREPARING', 'QUEUED', 'STARTING', 'TRAINING', 'CANCELLING']);

export const isActiveRun = (run: Pick<TrainingRun, 'status'> | null | undefined): boolean =>
  Boolean(run && ACTIVE.has(run.status.toUpperCase()));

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

/** One epoch's point: the epoch, plus every contract metric the point carries as a finite number. */
const epochSchema = z.looseObject({ epoch: z.number() });
export type EpochPoint = { epoch: number; values: Record<string, number> };

/** A confusion matrix document: the true class in rows by the predicted class in columns. */
const matrixDocumentSchema = z
  .object({
    type: z.string(),
    version: z.number().optional(),
    classes: z.array(z.string()),
    matrix: z.array(z.array(z.number())),
  })
  .refine((doc) => doc.matrix.length === doc.classes.length && doc.matrix.every((row) => row.length === doc.classes.length), 'a confusion matrix must be square');
export type ConfusionMatrixDocument = z.infer<typeof matrixDocumentSchema>;

const metricsSchema = z.object({
  epochs: z.array(z.unknown()).catch([]),
  finalMetrics: z.record(z.string(), z.unknown()).nullish().catch(null),
  family: z.string().optional().catch(undefined),
  bestEpoch: z.number().int().nullish().catch(undefined),
  documents: z.record(z.string(), z.unknown()).optional().catch(undefined),
});

export interface RunMetrics {
  epochs: EpochPoint[];
  finalMetrics: Record<string, unknown> | null;
  family: string | undefined;
  bestEpoch: number | null | undefined;
  documents: Record<string, ConfusionMatrixDocument>;
}

/** The documents a run left: only the ones that read back as a square matrix (anything else is refused here). */
function parseDocuments(raw: Record<string, unknown> | undefined): Record<string, ConfusionMatrixDocument> {
  const documents: Record<string, ConfusionMatrixDocument> = {};
  for (const [type, doc] of Object.entries(raw ?? {})) {
    const parsed = matrixDocumentSchema.safeParse(doc);
    if (parsed.success) documents[type] = parsed.data;
  }
  return documents;
}

export function parseMetrics(raw: unknown): RunMetrics {
  const parsed = metricsSchema.safeParse(raw ?? {});
  const data = parsed.success ? parsed.data : { epochs: [], finalMetrics: null, family: undefined, bestEpoch: undefined, documents: undefined };
  return {
    epochs: data.epochs.flatMap((p) => {
      const point = epochSchema.safeParse(p);
      if (!point.success) return [];
      const values: Record<string, number> = {};
      for (const [key, value] of Object.entries(point.data)) {
        if (key !== 'epoch' && typeof value === 'number' && Number.isFinite(value)) values[key] = value;
      }
      return [{ epoch: point.data.epoch, values }];
    }),
    finalMetrics: data.finalMetrics ?? null,
    family: data.family,
    bestEpoch: data.bestEpoch ?? null,
    documents: parseDocuments(data.documents),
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
      const run = data as {
        metrics?: unknown;
        modelPath?: string | null;
        jobId?: string | null;
        placement?: { type: string; machineId?: string | null; machineName?: string | null; requested?: string } | null;
        waiting?: { reason: string; since?: string | null } | null;
      } | undefined;
      const placement = run?.placement
        ? {
            type: run.placement.type,
            machineId: run.placement.machineId ?? null,
            machineName: run.placement.machineName ?? null,
            requested: run.placement.requested ?? 'any',
          }
        : null;
      return {
        ...parseMetrics(run?.metrics),
        modelPath: run?.modelPath ?? null,
        jobId: run?.jobId ?? null,
        placement,
        waiting: run?.waiting ?? null,
      };
    },
  });
}

const modelSchema = z.object({ id: z.string(), name: z.string(), family: z.string().optional().catch(undefined) });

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

/**
 * The value an earlier run's settings give for one contract parameter: the `parameters` entry keyed by
 * the parameter id, else the legacy top-level key, else the parameter id itself. No parameter id or
 * legacy key is named here: they all come from the contract.
 */
export function earlierValue(settings: Record<string, unknown>, parameter: ContractParameter): unknown {
  const parameters = settings.parameters;
  if (parameters != null && typeof parameters === 'object') {
    const value = (parameters as Record<string, unknown>)[parameter.id];
    if (value != null) return value;
  }
  if (parameter.legacyKey != null) {
    const value = settings[parameter.legacyKey];
    if (value != null) return value;
  }
  return settings[parameter.id];
}

export type FormValues = { epochs: string; batchSize: string; imageSize: string };

/** The error of one contract parameter's value, or undefined when it is within the contract's bounds. */
function parameterError(parameter: ContractParameter, value: string): string | undefined {
  if (parameter.type === 'choice') {
    return parameter.choices.some((choice) => choice.id === value) ? undefined : 'Choose one of the options.';
  }
  if (parameter.type === 'autoFloat' && value === 'auto') return undefined;
  const n = Number(value);
  const whole = parameter.type === 'int';
  const message = whole ? `Enter a whole number from ${parameter.min} to ${parameter.max}.` : `Enter a number from ${parameter.min} to ${parameter.max}.`;
  if (whole && !Number.isInteger(n)) return message;
  if (!Number.isFinite(n)) return message;
  if (parameter.min != null && n < parameter.min) return message;
  if (parameter.max != null && n > parameter.max) return message;
  return undefined;
}

/**
 * Checks the form and returns a message per field that is wrong. With the contract's parameters the
 * bounds are the contract's; without them (the settings page) the usual ones from `LIMITS`.
 */
export function validateForm(values: Record<string, string>, parameters?: ContractParameter[]): Partial<Record<string, string>> {
  const errors: Partial<Record<string, string>> = {};
  if (parameters) {
    for (const parameter of parameters) {
      const message = parameterError(parameter, values[parameter.id] ?? '');
      if (message) errors[parameter.id] = message;
    }
    return errors;
  }
  for (const [key, limit] of Object.entries(LIMITS) as Array<[keyof typeof LIMITS, (typeof LIMITS)[keyof typeof LIMITS]]>) {
    const n = Number(values[key]);
    if (!Number.isInteger(n) || n < limit.min || n > limit.max) errors[key] = `Enter a whole number from ${limit.min} to ${limit.max}.`;
  }
  return errors;
}
