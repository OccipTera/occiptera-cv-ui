import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import { z } from 'zod';
import { useApi, useServices } from '@/app/services.tsx';
import type { Api } from '@/shared/api/client.ts';
import { errorFromResponse, isApiError } from '@/shared/api/problem.ts';

/** How often a prediction that is waiting or running is read again (a test shortens it). */
export const predictionPolling = { ms: 2000 };

/** The states in which a prediction is still moving. Nothing is polled once it is over. */
export const predictionActive = (state: string | undefined) => state === 'QUEUED' || state === 'RUNNING';

export const predictionKeys = {
  list: (runId: string) => ['models', runId, 'predictions'] as const,
  one: (runId: string, predictionId: string) => ['models', runId, 'predictions', predictionId] as const,
  document: (runId: string, predictionId: string) => ['models', runId, 'predictions', predictionId, 'document'] as const,
  picture: (runId: string, predictionId: string) => ['models', runId, 'predictions', predictionId, 'picture'] as const,
};

const count = z.number().catch(0);
const unit = z.number().catch(0);

/** One try-out of a model, as the list and the poll read it. */
const predictionSchema = z.object({
  predictionId: z.string(),
  state: z.string().catch('').transform((state) => state.toUpperCase()),
  stage: z.string().nullish().catch(null),
  percent: z.number().catch(0),
  error: z.string().nullish().catch(null),
  task: z.string().catch(''),
  source: z.string().catch(''),
  modelRunId: z.string().catch(''),
  sourceJobId: z.string().nullish().catch(null),
  sourceName: z.string().nullish().catch(null),
  createdAt: z.string().catch(''),
  finishedAt: z.string().nullish().catch(null),
});
export type Prediction = z.infer<typeof predictionSchema>;

function readPrediction(raw: unknown): Prediction | null {
  const parsed = predictionSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

const predictionListSchema = z.object({
  runnable: z.boolean().catch(false),
  reason: z.enum(['licence', 'family', 'weights', 'not-yet', 'no-machine']).nullish().catch(null),
  message: z.string().nullish().catch(null),
  items: z.array(z.unknown()).catch([]).transform((rows) =>
    rows.flatMap((row) => {
      const parsed = predictionSchema.safeParse(row);
      return parsed.success ? [parsed.data] : [];
    }),
  ),
});
export type PredictionList = z.infer<typeof predictionListSchema>;

const detectionSchema = z.object({
  classId: count,
  confidence: unit,
  box: z.tuple([z.number(), z.number(), z.number(), z.number()]).catch([0, 0, 0, 0]),
  polygon: z.array(z.tuple([z.number(), z.number()])).optional().catch(undefined),
});

const itemSchema = z.object({
  frame: count,
  detections: z.array(detectionSchema).catch([]),
});

/**
 * The stored prediction document (type `prediction`, version 1) as the page reads it. The API has already refused
 * anything that is not a valid document, so this only keeps a surprising value from breaking the page: every field
 * has a fallback, and a document whose type, version or frames do not fit reads as null.
 */
const documentSchema = z.object({
  type: z.literal('prediction'),
  version: z.literal(1),
  predictionId: z.string().catch(''),
  task: z.string().catch(''),
  source: z.string().catch(''),
  classes: z.array(z.string().catch('')).catch([]),
  width: z.number().catch(0),
  height: z.number().catch(0),
  frames: z.object({ total: count, covered: count, stride: count }),
  settings: z
    .object({
      minConfidence: unit,
      iou: unit,
      maxDetections: count,
      imageSize: z.number().catch(0),
      device: z.string().optional().catch(undefined),
    })
    .catch({ minConfidence: 0, iou: 0, maxDetections: 0, imageSize: 0 }),
  items: z.array(itemSchema).catch([]),
});
export type PredictionDocument = z.infer<typeof documentSchema>;

/** The document as the page reads it, or null when it does not fit (a wrong type or version, no frames). */
export function readPredictionDocument(raw: unknown): PredictionDocument | null {
  if (raw == null || typeof raw !== 'object') return null;
  const parsed = documentSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

const pictureSchema = z.object({ url: z.string() });

/** The model's try-outs, newest first, with whether it can be tried now and why not. A 404 reaches the caller: the page hides the button on it. */
export function predictionsOptions(api: Api, runId: string) {
  return queryOptions({
    queryKey: predictionKeys.list(runId),
    queryFn: async ({ signal }): Promise<PredictionList> => {
      const { data } = await api.GET('/api/v1/training-runs/{run_id}/predictions', {
        params: { path: { run_id: runId } },
        signal,
      });
      return predictionListSchema.parse(data ?? {});
    },
    refetchOnMount: 'always',
    refetchInterval: (query) => (query.state.data?.items.some((p) => predictionActive(p.state)) ? predictionPolling.ms : false),
  });
}

/** One try-out, read on its own timer while it is queued or running and never again once it is over: the live stream carries no try-out data, so whether it is open does not matter here. */
export function predictionOptions(api: Api, runId: string, predictionId: string) {
  return queryOptions({
    queryKey: predictionKeys.one(runId, predictionId),
    queryFn: async ({ signal }): Promise<Prediction | null> => {
      const { data } = await api.GET('/api/v1/training-runs/{run_id}/predictions/{prediction_id}', {
        params: { path: { run_id: runId, prediction_id: predictionId } },
        signal,
      });
      return readPrediction(data);
    },
    refetchOnMount: 'always',
    refetchInterval: (query) => (predictionActive(query.state.data?.state) ? predictionPolling.ms : false),
  });
}

/** The result document of a completed try-out: read once per visit (it never changes) and only when the page asks for it. */
export function predictionDocumentOptions(api: Api, runId: string, predictionId: string, enabled: boolean) {
  return queryOptions({
    queryKey: predictionKeys.document(runId, predictionId),
    enabled,
    staleTime: Infinity,
    queryFn: async ({ signal }): Promise<PredictionDocument | null> => {
      const { data } = await api.GET('/api/v1/training-runs/{run_id}/predictions/{prediction_id}/document', {
        params: { path: { run_id: runId, prediction_id: predictionId } },
        signal,
      });
      return readPredictionDocument(data);
    },
  });
}

/** The five-minute link to the picture an image try-out was run on; `enabled` only once the try-out is completed. */
export function predictionPictureOptions(api: Api, runId: string, predictionId: string, enabled: boolean) {
  return queryOptions({
    queryKey: predictionKeys.picture(runId, predictionId),
    enabled,
    queryFn: async ({ signal }): Promise<string | null> => {
      const { data } = await api.GET('/api/v1/training-runs/{run_id}/predictions/{prediction_id}/picture', {
        params: { path: { run_id: runId, prediction_id: predictionId } },
        signal,
      });
      const parsed = pictureSchema.safeParse(data);
      return parsed.success ? parsed.data.url : null;
    },
  });
}

/**
 * The Idempotency-Key of one attempt, tied to its identity (a job, a picture): a new key when the slot is empty or
 * holds another identity, kept when no answer came (a network error) and cleared when the API answered.
 */
function useAttemptKey() {
  const ref = useRef<{ id: string; key: string } | null>(null);
  return {
    keyFor(id: string): string {
      if (!ref.current || ref.current.id !== id) ref.current = { id, key: crypto.randomUUID() };
      return ref.current.key;
    },
    clear(): void {
      ref.current = null;
    },
  };
}

/** Starts a video try-out on one of the user's jobs. One Idempotency-Key per attempt, tied to the job, so retrying a request that may have arrived cannot start a second try-out. */
export function useStartPrediction(runId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  const attempt = useAttemptKey();
  return useMutation({
    meta: { inlineStatuses: [409, 429, 503] },
    mutationFn: async (jobId: string) => {
      const key = attempt.keyFor(jobId);
      return (
        await api.POST('/api/v1/training-runs/{run_id}/predictions', {
          params: { path: { run_id: runId }, header: { 'Idempotency-Key': key } },
          body: { jobId },
        })
      ).data;
    },
    onSuccess: () => {
      attempt.clear();
      void queryClient.invalidateQueries({ queryKey: predictionKeys.list(runId) });
    },
    onError: (error) => {
      // Keep the key when no answer came (a network error): the request may have arrived, and a retry must not start a second try-out.
      if (isApiError(error)) attempt.clear();
    },
  });
}

/**
 * Starts an image try-out: the picture is the raw request body, which the typed client cannot send (it would
 * JSON-stringify it), so this posts it with fetch, through the same address and bearer token the client uses.
 * A picture over 10 MB or of another type is refused before anything is sent.
 */
export function useStartImagePrediction(runId: string) {
  const services = useServices();
  const queryClient = useQueryClient();
  const attempt = useAttemptKey();
  return useMutation({
    meta: { inlineStatuses: [409, 429, 503] },
    mutationFn: async (file: File) => {
      if (file.size > 10 * 1024 * 1024) throw new Error('The picture is larger than 10 MB.');
      if (file.type !== 'image/jpeg' && file.type !== 'image/png') throw new Error('Choose a JPEG or PNG picture.');
      const key = attempt.keyFor(`${file.name}:${file.size}:${file.lastModified}`);
      const token = await services.auth.getToken();
      const response = await fetch(`${services.config.apiBaseUrl}/api/v1/training-runs/${encodeURIComponent(runId)}/predictions/image`, {
        method: 'POST',
        headers: { 'Content-Type': file.type, 'Idempotency-Key': key, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: file,
      });
      if (!response.ok) throw await errorFromResponse(response);
      return readPrediction(await response.json());
    },
    onSuccess: () => {
      attempt.clear();
      void queryClient.invalidateQueries({ queryKey: predictionKeys.list(runId) });
    },
    onError: (error) => {
      // Keep the key when no answer came (a network error): the request may have arrived, and a retry must not start a second try-out.
      if (isApiError(error)) attempt.clear();
    },
  });
}

/** Stops a try-out and removes it: Stop and Delete are one API call (the same DELETE route), the page words them differently. */
export function useDeletePrediction(runId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (predictionId: string) => {
      await api.DELETE('/api/v1/training-runs/{run_id}/predictions/{prediction_id}', {
        params: { path: { run_id: runId, prediction_id: predictionId } },
      });
    },
    onSuccess: (_data, predictionId) => {
      void queryClient.invalidateQueries({ queryKey: predictionKeys.list(runId) });
      queryClient.removeQueries({ queryKey: predictionKeys.one(runId, predictionId) });
    },
  });
}

/** The page words the same DELETE as "Stop" while a try-out is running. */
export function useStopPrediction(runId: string) {
  return useDeletePrediction(runId);
}

/** Saves a try-out's detections as COCO JSON or YOLO labels, through the API client (a plain link cannot carry the sign-in token). */
export async function savePredictionFile(api: Api, runId: string, predictionId: string, format: 'coco' | 'yolo', confidence: number) {
  const { data } = await api.GET('/api/v1/training-runs/{run_id}/predictions/{prediction_id}/download', {
    params: { path: { run_id: runId, prediction_id: predictionId }, query: { format, confidence: Math.round(confidence * 100) / 100 } },
    parseAs: 'blob',
  });
  if (!(data instanceof Blob)) throw new Error('The file could not be downloaded.');
  const extension = format === 'coco' ? 'json' : 'zip';
  const base = /^pr_[0-9a-f]{16}$/.test(predictionId) ? `${predictionId}-${format}` : `prediction-${format}`;
  const url = URL.createObjectURL(data);
  try {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${base}.${extension}`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}