import { pollMs } from '@/features/realtime/streamState.ts';
import { queryOptions } from '@tanstack/react-query';
import { z } from 'zod';
import type { Api } from '@/shared/api/client.ts';
import { licenceSchema, tierSchema, type ContractParameter } from './contract.ts';

export const trainingKeys = {
  runs: (jobId: string) => ['training-runs', jobId] as const,
  run: (runId: string) => ['training-run', runId] as const,
  models: ['catalog', 'training-models'] as const,
  predictions: (runId: string) => ['training-run-predictions', runId] as const,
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
  etaSeconds: number | null;
  queuePosition: number | null;
};

const ACTIVE = new Set(['PREPARING', 'QUEUED', 'STARTING', 'TRAINING', 'CANCELLING']);

export const isActiveRun = (run: Pick<TrainingRun, 'status'> | null | undefined): boolean =>
  Boolean(run && ACTIVE.has(run.status.toUpperCase()));

export const polling = { ms: 5000 };

/**
 * The one training run from the job's run list (`features/runs`), in the shape this page's
 * helpers read: the run's percent is the overall percent the server sends.
 */
export function trainingRunFrom(jobRun: { runId: string; jobId?: string | null; state: string; percent: number; stage?: string | null; modelId?: string | null; modelPath?: string | null; error?: string | null; startedAt?: string | null; finishedAt?: string | null; etaSeconds?: number | null; queuePosition?: number | null } | null | undefined): TrainingRun | null {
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
    etaSeconds: jobRun.etaSeconds ?? null,
    queuePosition: jobRun.queuePosition ?? null,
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

/** A sample-predictions document: one to six frames the model did not train on, each with its own index. */
const samplePredictionsDocumentSchema = z
  .object({
    type: z.literal('sample-predictions'),
    version: z.number().optional(),
    items: z.array(z.object({ index: z.number().int().min(1).max(6), file: z.string() })).min(1).max(6),
  })
  .refine((doc) => new Set(doc.items.map((item) => item.index)).size === doc.items.length, 'the sample indexes must be unique');
export type SamplePredictionsDocument = z.infer<typeof samplePredictionsDocumentSchema>;

/** A sample-masks document: up to six frames the model did not train on, each with the outlines, boxes and confidences it predicts. */
export const sampleMasksDocumentSchema = z
  .object({
    type: z.literal('sample-masks'),
    version: z.number().optional(),
    classes: z.array(z.string()).max(100),
    items: z
      .array(
        z.object({
          index: z.number().int().min(1).max(6),
          width: z.number().int().positive(),
          height: z.number().int().positive(),
          detections: z
            .array(
              z.object({
                classId: z.number().int(),
                confidence: z.number().min(0).max(1),
                box: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1), z.number().min(0).max(1), z.number().min(0).max(1)]),
                polygon: z.array(z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)])).min(3).max(200),
              }),
            )
            .max(50),
        }),
      )
      .min(1)
      .max(6),
  })
  .refine((doc) => new Set(doc.items.map((item) => item.index)).size === doc.items.length, 'the sample indexes must be unique')
  .refine((doc) => doc.items.every((item) => item.detections.every((detection) => detection.classId >= 0 && detection.classId < doc.classes.length)), 'a classId must index into the classes');
export type SampleMasksDocument = z.infer<typeof sampleMasksDocumentSchema>;

/**
 * A crop-summary document: how the object pictures of a classification run were cut and split. The limits
 * are the core's (`cvf_core/domain/training_results.py`): 1 to 100 class names, a padding of 0 to 0.5,
 * shape "square", split by "object", one row per class at most, class ids within the classes.
 */
export const cropSummaryDocumentSchema = z
  .object({
    type: z.literal('crop-summary'),
    version: z.number().optional(),
    classes: z.array(z.string()).min(1).max(100),
    padding: z.number().min(0).max(0.5),
    shape: z.literal('square'),
    minSide: z.number().int().min(1).max(4096),
    maxPerObject: z.number().int().min(1).max(100000),
    splitBy: z.literal('object'),
    perClass: z
      .array(
        z.object({
          classId: z.number().int(),
          trainPictures: z.number().int().min(0),
          valPictures: z.number().int().min(0),
          trainObjects: z.number().int().min(0),
          valObjects: z.number().int().min(0),
        }),
      )
      .max(100),
    skipped: z.object({
      tooSmall: z.number().int().min(0),
      degenerate: z.number().int().min(0),
      noObject: z.number().int().min(0),
    }),
    thinned: z.number().int().min(0),
    classesWithoutValidation: z.array(z.number().int()),
  })
  .refine(
    (doc) => doc.perClass.length <= doc.classes.length && new Set(doc.perClass.map((row) => row.classId)).size === doc.perClass.length && doc.perClass.every((row) => row.classId >= 0 && row.classId < doc.classes.length),
    'a classId must index into the classes, at most one row per class',
  )
  .refine(
    (doc) => doc.classesWithoutValidation.length <= doc.classes.length && new Set(doc.classesWithoutValidation).size === doc.classesWithoutValidation.length && doc.classesWithoutValidation.every((id) => id >= 0 && id < doc.classes.length),
    'a class id must index into the classes, once each',
  );
export type CropSummaryDocument = z.infer<typeof cropSummaryDocumentSchema>;

/** A sample-classes document: the class names and, per sample picture, the true class and its best guesses. */
export const sampleClassesDocumentSchema = z
  .object({
    type: z.literal('sample-classes'),
    version: z.number().optional(),
    classes: z.array(z.string()).min(1).max(100),
    items: z
      .array(
        z.object({
          index: z.number().int().min(1).max(6),
          trueClassId: z.number().int(),
          top: z.array(z.object({ classId: z.number().int(), confidence: z.number().min(0).max(1) })).min(1).max(3),
        }),
      )
      .min(1)
      .max(6),
  })
  .refine((doc) => new Set(doc.items.map((item) => item.index)).size === doc.items.length, 'the sample indexes must be unique')
  .refine(
    (doc) => doc.items.every((item) => item.trueClassId >= 0 && item.trueClassId < doc.classes.length && item.top.every((guess) => guess.classId >= 0 && guess.classId < doc.classes.length)),
    'a classId must index into the classes',
  );
export type SampleClassesDocument = z.infer<typeof sampleClassesDocumentSchema>;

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
  /** The run's sample-predictions document, when it left one that reads back (anything else is refused here). */
  samplePredictions: SamplePredictionsDocument | undefined;
  /** The run's sample-masks document, when the `sample-masks` entry reads back. */
  sampleMasks: SampleMasksDocument | undefined;
  /** The raw documents record has a `sample-masks` key at all, readable or not. */
  sampleMasksListed: boolean;
  /** The run's crop-summary document, when the `crop-summary` entry reads back. */
  cropSummary: CropSummaryDocument | undefined;
  /** The run's sample-classes document, when the `sample-classes` entry reads back. */
  sampleClasses: SampleClassesDocument | undefined;
  /** The raw documents record has a `sample-classes` key at all, readable or not. */
  sampleClassesListed: boolean;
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

/** The run's sample-predictions document: the first entry of the documents record that reads back as one. */
function parseSamplePredictions(raw: Record<string, unknown> | undefined): SamplePredictionsDocument | undefined {
  for (const doc of Object.values(raw ?? {})) {
    const parsed = samplePredictionsDocumentSchema.safeParse(doc);
    if (parsed.success) return parsed.data;
  }
  return undefined;
}

/** The run's sample-masks document: the `sample-masks` entry of the documents record, when it reads back. */
function parseSampleMasks(raw: Record<string, unknown> | undefined): SampleMasksDocument | undefined {
  const doc = raw?.['sample-masks'];
  if (doc == null) return undefined;
  const parsed = sampleMasksDocumentSchema.safeParse(doc);
  return parsed.success ? parsed.data : undefined;
}

/** The run's crop-summary document: the `crop-summary` entry of the documents record, when it reads back. */
function parseCropSummary(raw: Record<string, unknown> | undefined): CropSummaryDocument | undefined {
  const doc = raw?.['crop-summary'];
  if (doc == null) return undefined;
  const parsed = cropSummaryDocumentSchema.safeParse(doc);
  return parsed.success ? parsed.data : undefined;
}

/** The run's sample-classes document: the `sample-classes` entry of the documents record, when it reads back. */
function parseSampleClasses(raw: Record<string, unknown> | undefined): SampleClassesDocument | undefined {
  const doc = raw?.['sample-classes'];
  if (doc == null) return undefined;
  const parsed = sampleClassesDocumentSchema.safeParse(doc);
  return parsed.success ? parsed.data : undefined;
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
    samplePredictions: parseSamplePredictions(data.documents),
    sampleMasks: parseSampleMasks(data.documents),
    sampleMasksListed: data.documents != null && 'sample-masks' in data.documents,
    cropSummary: parseCropSummary(data.documents),
    sampleClasses: parseSampleClasses(data.documents),
    sampleClassesListed: data.documents != null && 'sample-classes' in data.documents,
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
        published?: boolean;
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
        published: run?.published ?? true,
        placement,
        waiting: run?.waiting ?? null,
      };
    },
  });
}

/** One sample-prediction picture: its position in the run's list and the short-lived link to it. */
const predictionItemSchema = z.object({ index: z.number().int(), url: z.string() });
export type PredictionLink = z.infer<typeof predictionItemSchema>;

/**
 * The run's sample-prediction pictures, sorted by index. The links are short-lived, so the answer is
 * never cached: every mount asks again, and a failed picture asks for a new set.
 */
export function trainingRunPredictionsOptions(api: Api, runId: string) {
  return queryOptions({
    queryKey: trainingKeys.predictions(runId),
    staleTime: 0,
    refetchOnWindowFocus: false,
    gcTime: 0,
    queryFn: async ({ signal }) => {
      const { data } = await api.GET('/api/v1/training-runs/{run_id}/artifacts/predictions', {
        params: { path: { run_id: runId } },
        signal,
      });
      const items = (data as { items?: unknown } | undefined)?.items;
      return (Array.isArray(items) ? items : [])
        .flatMap((item) => {
          const parsed = predictionItemSchema.safeParse(item);
          return parsed.success ? [parsed.data] : [];
        })
        .sort((a, b) => a.index - b.index);
    },
  });
}

const modelSchema = z.object({
  id: z.string(),
  name: z.string(),
  family: z.string().optional().catch(undefined),
  /** The model's own tier when the catalogue overrides it; the family's tier otherwise. */
  tier: tierSchema.optional(),
  /** The model's own licence when the catalogue overrides it; the family's licence otherwise. */
  licence: licenceSchema,
  /** The short size/speed hint the catalogue carries; optional, so the UI works without it. */
  hint: z.string().nullish().catch(undefined),
});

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
