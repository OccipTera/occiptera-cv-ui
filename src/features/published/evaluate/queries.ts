import { queryOptions } from '@tanstack/react-query';
import { z } from 'zod';
import { pollMs } from '@/features/realtime/streamState.ts';
import type { Api } from '@/shared/api/client.ts';
import type { Outcome } from '@/shared/predictions/PredictionOverlay.tsx';

/** How often an evaluation that is waiting or running is read again (a test shortens it). */
export const evaluationPolling = { ms: 2000 };

/** The states in which an evaluation is still moving. Nothing is polled once it is over. */
export const evaluationActive = (state: string | undefined) => state === 'QUEUED' || state === 'RUNNING';

export const evaluationKeys = {
  candidates: (datasetId: string, versionId: string) => ['datasets', datasetId, 'versions', versionId, 'evaluation-candidates'] as const,
  list: (datasetId: string, versionId: string) => ['datasets', datasetId, 'versions', versionId, 'evaluations'] as const,
  one: (datasetId: string, versionId: string, evaluationId: string) => ['datasets', datasetId, 'versions', versionId, 'evaluations', evaluationId] as const,
  frames: (datasetId: string, versionId: string, evaluationId: string) => ['datasets', datasetId, 'versions', versionId, 'evaluations', evaluationId, 'frames'] as const,
};

/** The four ways a scored box can end up, as the document words them. Anything else reads as `found`'s opposite, a false alarm. */
const outcomes = ['found', 'missed', 'false-alarm', 'wrong-class'] as const;
const outcomeOf = (value: unknown): Outcome => (outcomes as readonly unknown[]).includes(value) ? (value as Outcome) : 'false-alarm';

const unit = z.number().catch(0);
const count = z.number().catch(0);
const box = z.tuple([z.number(), z.number(), z.number(), z.number()]).catch([0, 0, 0, 0]);

const drawnBox = z.object({
  classId: count,
  box,
  outcome: z.unknown().transform(outcomeOf),
  confidence: z.number().optional().catch(undefined),
});
export type DrawnBox = z.infer<typeof drawnBox>;

const worstFrame = z.object({
  index: count,
  frame: count,
  width: z.number().catch(16),
  height: z.number().catch(9),
  misses: count,
  falseAlarms: count,
  truths: z.array(drawnBox).catch([]),
  predictions: z.array(drawnBox).catch([]),
});
export type WorstFrame = z.infer<typeof worstFrame>;

/**
 * The stored evaluation document (type `evaluation`, version 1) as the page reads it. The API has already refused anything that is
 * not a valid document, so this only keeps a surprising value from breaking the page: every field has a fallback.
 */
const documentSchema = z.object({
  classes: z.array(z.object({ name: z.string().catch(''), inModel: z.boolean().catch(false), inVersion: z.boolean().catch(false) })).catch([]),
  frames: z.object({ evaluated: count, inSplit: count, sampled: z.boolean().catch(false) }).catch({ evaluated: 0, inSplit: 0, sampled: false }),
  settings: z.object({ confidence: unit, device: z.string().optional().catch(undefined) }).catch({ confidence: 0 }),
  metrics: z.record(z.string(), z.number()).catch({}),
  perClass: z
    .array(z.object({ classId: count, objects: count, frames: count, precision: unit, recall: unit, map50: unit, map5095: unit }))
    .catch([]),
  unmatched: z
    .object({
      modelOnly: z.array(z.object({ classId: count, predicted: count })).catch([]),
      versionOnly: z.array(z.object({ classId: count, objects: count })).catch([]),
    })
    .catch({ modelOnly: [], versionOnly: [] }),
  confusion: z
    .object({
      confidence: unit,
      classes: z.array(z.string()).optional().catch(undefined),
      matrix: z.array(z.array(z.number())).optional().catch(undefined),
      pairs: z.array(z.object({ trueClassId: count, predictedClassId: count, count })).optional().catch(undefined),
    })
    .catch({ confidence: 0 }),
  worst: z.array(worstFrame).catch([]),
  errorFrames: z.array(z.unknown()).catch([]),
});
export type EvaluationDocument = z.infer<typeof documentSchema>;

const modelSchema = z.object({
  baseModel: z.string().catch(''),
  deleted: z.boolean().catch(false),
  family: z.string().catch(''),
  runId: z.string().catch(''),
  task: z.string().catch(''),
  trainedOnDataset: z.string().catch(''),
  trainedOnVersion: z.string().catch(''),
});

const evaluationSchema = z.object({
  evaluationId: z.string(),
  state: z.string().catch('').transform((state) => state.toUpperCase()),
  stage: z.string().nullish().catch(null),
  percent: z.number().catch(0),
  error: z.string().nullish().catch(null),
  placement: z.string().catch('cloud'),
  split: z.enum(['val', 'train', 'all']).catch('val'),
  createdAt: z.string().catch(''),
  finishedAt: z.string().nullish().catch(null),
  versionId: z.string().catch(''),
  classes: z.array(z.string()).catch([]),
  model: modelSchema.catch({ baseModel: '', deleted: false, family: '', runId: '', task: '', trainedOnDataset: '', trainedOnVersion: '' }),
  /** Null until the evaluation is completed and its stored document could be read. */
  document: z.unknown().transform((raw) => {
    if (raw == null || typeof raw !== 'object') return null;
    const parsed = documentSchema.safeParse(raw);
    return parsed.success ? parsed.data : null;
  }),
});
export type Evaluation = z.infer<typeof evaluationSchema>;

/** One evaluation as the page reads it (a body the schema cannot read at all gives null, which the page treats as not found). */
export function readEvaluation(raw: unknown): Evaluation | null {
  const parsed = evaluationSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** One evaluation, polled every 2 s while it is queued or running and never again once it is over. */
export function evaluationOptions(api: Api, datasetId: string, versionId: string, evaluationId: string) {
  return queryOptions({
    queryKey: evaluationKeys.one(datasetId, versionId, evaluationId),
    queryFn: async ({ signal }) =>
      readEvaluation(
        (
          await api.GET('/api/v1/datasets/{dataset_id}/versions/{version_id}/evaluations/{evaluation_id}', {
            params: { path: { dataset_id: datasetId, version_id: versionId, evaluation_id: evaluationId } },
            signal,
          })
        ).data,
      ),
    refetchOnMount: 'always',
    refetchInterval: (query) => (evaluationActive(query.state.data?.state) ? pollMs(evaluationPolling.ms) : false),
  });
}

/** The evaluations of a version, newest first (one per row of "Earlier evaluations"). */
export function evaluationsOptions(api: Api, datasetId: string, versionId: string) {
  return queryOptions({
    queryKey: evaluationKeys.list(datasetId, versionId),
    queryFn: async ({ signal }) => {
      const raw = (
        await api.GET('/api/v1/datasets/{dataset_id}/versions/{version_id}/evaluations', {
          params: { path: { dataset_id: datasetId, version_id: versionId } },
          signal,
        })
      ).data;
      const items = Array.isArray(raw?.items) ? raw.items : [];
      return items.map(readEvaluation).filter((item): item is Evaluation => item != null);
    },
    refetchOnMount: 'always',
  });
}

/** One model of the picker. */
const candidateSchema = z.object({
  runId: z.string(),
  baseModel: z.string().nullish().catch(null),
  family: z.string().nullish().catch(null),
  task: z.string().nullish().catch(null),
  evaluable: z.boolean().catch(false),
  disabledReason: z.string().nullish().catch(null),
  disabledMessage: z.string().nullish().catch(null),
  placement: z.string().catch('unknown'),
  sameVersion: z.boolean().catch(false),
  sameVideo: z.boolean().catch(false),
  finishedAt: z.string().nullish().catch(null),
  finalMetrics: z.record(z.string(), z.unknown()).nullish().catch(null),
  trainedOn: z
    .object({ datasetName: z.string().catch(''), versionName: z.string().catch(''), versionId: z.string().catch(''), datasetId: z.string().catch('') })
    .catch({ datasetName: '', versionName: '', versionId: '', datasetId: '' }),
  classes: z
    .object({
      model: count,
      shared: count,
      modelOnly: z.array(z.string()).catch([]),
      versionOnly: z.array(z.string()).catch([]),
    })
    .nullish()
    .catch(null),
});
export type Candidate = z.infer<typeof candidateSchema>;

const candidatesSchema = z.object({
  models: z.array(z.unknown()).catch([]).transform((rows) => rows.flatMap((row) => {
    const parsed = candidateSchema.safeParse(row);
    return parsed.success ? [parsed.data] : [];
  })),
  splits: z.array(z.object({ id: z.string(), label: z.string().catch(''), help: z.string().catch(''), frames: count })).catch([]),
});
export type Candidates = z.infer<typeof candidatesSchema>;

/** The models that can be offered on a version, each with its class overlap and, when it cannot be evaluated, the reason. */
export function candidatesOptions(api: Api, datasetId: string, versionId: string) {
  return queryOptions({
    queryKey: evaluationKeys.candidates(datasetId, versionId),
    queryFn: async ({ signal }): Promise<Candidates> => {
      const raw = (
        await api.GET('/api/v1/datasets/{dataset_id}/versions/{version_id}/evaluations/candidates', {
          params: { path: { dataset_id: datasetId, version_id: versionId } },
          signal,
        })
      ).data;
      const parsed = candidatesSchema.safeParse(raw ?? {});
      return parsed.success ? parsed.data : { models: [], splits: [] };
    },
    refetchOnMount: 'always',
  });
}

const frameLinksSchema = z.object({
  frames: z.array(z.object({ index: z.number(), frame: z.number().catch(0), url: z.string() })).catch([]),
});
export type FrameLink = z.infer<typeof frameLinksSchema>['frames'][number];

/** Short-lived picture links of the worst frames; `enabled` only once the evaluation is completed. */
export function evaluationFramesOptions(api: Api, datasetId: string, versionId: string, evaluationId: string, enabled: boolean) {
  return queryOptions({
    queryKey: evaluationKeys.frames(datasetId, versionId, evaluationId),
    queryFn: async ({ signal }): Promise<FrameLink[]> => {
      const raw = (
        await api.GET('/api/v1/datasets/{dataset_id}/versions/{version_id}/evaluations/{evaluation_id}/frames', {
          params: { path: { dataset_id: datasetId, version_id: versionId, evaluation_id: evaluationId } },
          signal,
        })
      ).data;
      const parsed = frameLinksSchema.safeParse(raw ?? {});
      return parsed.success ? parsed.data.frames : [];
    },
    enabled,
    // The links are short-lived: a page that stays open asks again rather than serving old ones.
    staleTime: 60_000,
  });
}
