import { pollMs } from '@/features/realtime/streamState.ts';
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { useApi } from '@/app/services.tsx';
import type { Api } from '@/shared/api/client.ts';
import { publishedKeys } from '../queries.ts';

// The health document and the answer around it, as the API serves them (the document is core's `HealthDocument`; the
// text of every check, finding and headline is written there). Each field has a fallback, so an older or partial answer
// shows empty values and never breaks the page. Replace these with the generated types once the API's contract is copied in.
const count = z.number().catch(0);
const text = z.string().catch('');
const histogram = z
  .object({ edges: z.array(z.number()).catch([]), train: z.array(z.number()).catch([]), val: z.array(z.number()).catch([]) })
  .catch({ edges: [], train: [], val: [] });

export const checkStatusSchema = z.enum(['warning', 'note', 'passed', 'skipped']).catch('skipped');
export type CheckStatus = z.infer<typeof checkStatusSchema>;

export const healthReportSchema = z.object({
  createdAt: text,
  summary: z
    .object({ frames: count, train: count, val: count, instances: count, objects: count, classes: count, warnings: count, notes: count })
    .catch({ frames: 0, train: 0, val: 0, instances: 0, objects: 0, classes: 0, warnings: 0, notes: 0 }),
  checks: z
    .array(z.object({ id: text, title: text, status: checkStatusSchema, reason: text, nextStep: text, count, total: count }))
    .catch([]),
  classes: z.array(z.object({ id: count, name: text, trainInstances: count, valInstances: count })).catch([]),
  histograms: z.object({ boxArea: histogram, objectsPerFrame: histogram, timeline: histogram }).catch({ boxArea: { edges: [], train: [], val: [] }, objectsPerFrame: { edges: [], train: [], val: [] }, timeline: { edges: [], train: [], val: [] } }),
  headline: z.object({ title: text, text, nextStep: text }).nullable().catch(null),
  flagged: z
    .array(z.object({ frame: count, split: z.enum(['train', 'val', 'both']).catch('train'), reasons: z.array(z.string()).catch([]), detail: text }))
    .catch([]),
  truncated: z.object({ flagged: count }).catch({ flagged: 0 }),
});
export type HealthReport = z.infer<typeof healthReportSchema>;

export const versionHealthSchema = z.object({
  state: z.enum(['none', 'queued', 'running', 'ready', 'failed']).catch('failed'),
  percent: z.number().nullable().catch(null),
  error: z.string().nullable().catch(null),
  startedAt: z.string().nullable().catch(null),
  finishedAt: z.string().nullable().catch(null),
  report: healthReportSchema.nullable().catch(null),
});
export type VersionHealth = z.infer<typeof versionHealthSchema>;

/** The two operations are not in the generated client until the API's contract is copied in, so they go through the client's own request function. */
interface HealthRoutes {
  GET(path: string, init: { params: { path: Record<string, string> }; signal?: AbortSignal }): Promise<{ data?: unknown }>;
  POST(path: string, init: { params: { path: Record<string, string> } }): Promise<{ data?: unknown }>;
}
const PATH = '/api/v1/datasets/{dataset_id}/versions/{version_id}/health';
const routes = (api: Api) => api as unknown as HealthRoutes;
const pathOf = (datasetId: string, versionId: string) => ({ params: { path: { dataset_id: datasetId, version_id: versionId } } });

export const healthKey = (datasetId: string, versionId: string) => [...publishedKeys.version(datasetId, versionId), 'health'] as const;

/** How often a running check is read again (a test shortens it). */
export const healthPolling = { ms: 2000 };

const ACTIVE = new Set(['queued', 'running']);

/** The version's health: none, running (read again every 2 s), done with its report, or failed. Read again whenever a page opens. */
export function versionHealthOptions(api: Api, datasetId: string, versionId: string) {
  return queryOptions({
    queryKey: healthKey(datasetId, versionId),
    queryFn: async ({ signal }): Promise<VersionHealth> => versionHealthSchema.parse((await routes(api).GET(PATH, { ...pathOf(datasetId, versionId), signal })).data ?? {}),
    enabled: Boolean(datasetId && versionId),
    refetchOnMount: 'always',
    refetchInterval: (query) => (query.state.data && ACTIVE.has(query.state.data.state) ? pollMs(healthPolling.ms) : false),
  });
}

/** Starts a check (once; the box then shows it running). A refusal (409, 429) is the mutation's error, with the API's own sentence. */
export function useCheckHealth(datasetId: string, versionId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    // A refusal (409 already running or checked, 429 too many) is shown under the button, so it gets no toast.
    meta: { inlineStatuses: [409, 429] },
    mutationFn: async (): Promise<VersionHealth> => versionHealthSchema.parse((await routes(api).POST(PATH, pathOf(datasetId, versionId))).data ?? { state: 'queued' }),
    onSuccess: (data) => queryClient.setQueryData(healthKey(datasetId, versionId), data),
    // A refusal means the state moved on (already running, already checked): read it again.
    onError: () => void queryClient.invalidateQueries({ queryKey: healthKey(datasetId, versionId) }),
  });
}
