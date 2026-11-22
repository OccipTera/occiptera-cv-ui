import { pollMs } from '@/features/realtime/streamState.ts';
import { queryOptions } from '@tanstack/react-query';
import type { Api } from '@/shared/api/client.ts';

export const publishedKeys = {
  dataset: (datasetId: string) => ['datasets', datasetId] as const,
  versions: (datasetId: string) => ['datasets', datasetId, 'versions'] as const,
  version: (datasetId: string, versionId: string) => ['datasets', datasetId, 'versions', versionId] as const,
  outputs: (datasetId: string, versionId: string) => ['datasets', datasetId, 'versions', versionId, 'outputs'] as const,
  model: (runId: string) => ['models', runId] as const,
};

/** How often outputs are read again while one is still moving (a test shortens it). */
export const outputsPolling = { ms: 3000 };

/** The states in which an output is over: the same set the run states use. */
const DONE = new Set(['COMPLETED', 'FAILED', 'CANCELLED']);

/** One dataset: its name, newest version, source job and counts. Read again whenever a page opens: work elsewhere changes it. */
export function datasetOptions(api: Api, datasetId: string) {
  return queryOptions({
    queryKey: publishedKeys.dataset(datasetId),
    queryFn: async ({ signal }) => (await api.GET('/api/v1/datasets/{dataset_id}', { params: { path: { dataset_id: datasetId } }, signal })).data!,
    refetchOnMount: 'always',
  });
}

/** The dataset's versions, newest first. A version still being built is read again until it ends. */
export function datasetVersionsOptions(api: Api, datasetId: string) {
  return queryOptions({
    queryKey: publishedKeys.versions(datasetId),
    queryFn: async ({ signal }) =>
      (await api.GET('/api/v1/datasets/{dataset_id}/versions', { params: { path: { dataset_id: datasetId } }, signal })).data!,
    refetchInterval: (query) => (query.state.data?.items.some((v) => v.state === 'publishing' || v.state === 'queued') ? pollMs(2000) : false),
    refetchOnMount: 'always',
  });
}

/** One version of a dataset. */
export function datasetVersionOptions(api: Api, datasetId: string, versionId: string) {
  return queryOptions({
    queryKey: publishedKeys.version(datasetId, versionId),
    queryFn: async ({ signal }) =>
      (await api.GET('/api/v1/datasets/{dataset_id}/versions/{version_id}', { params: { path: { dataset_id: datasetId, version_id: versionId } }, signal })).data!,
    enabled: Boolean(datasetId && versionId),
  });
}

/**
 * Everything made from a version, newest first. Re-read every 3 s while any output is still moving, never when they are all
 * over, and always when the page opens.
 */
export function datasetOutputsOptions(api: Api, datasetId: string, versionId: string) {
  return queryOptions({
    queryKey: publishedKeys.outputs(datasetId, versionId),
    queryFn: async ({ signal }) =>
      (await api.GET('/api/v1/datasets/{dataset_id}/versions/{version_id}/outputs', { params: { path: { dataset_id: datasetId, version_id: versionId } }, signal })).data!,
    enabled: Boolean(datasetId && versionId),
    refetchOnMount: 'always',
    refetchInterval: (query) => (query.state.data?.items.some((o) => !DONE.has(o.state.toUpperCase())) ? pollMs(outputsPolling.ms) : false),
  });
}

/** One trained model: what it was trained on, its settings and scores. */
export function modelOptions(api: Api, runId: string) {
  return queryOptions({
    queryKey: publishedKeys.model(runId),
    queryFn: async ({ signal }) => (await api.GET('/api/v1/models/{run_id}', { params: { path: { run_id: runId } }, signal })).data!,
    refetchOnMount: 'always',
  });
}

/** Opens a short-lived download link (a plain link cannot carry the sign-in token). */
export function openLink(url: string) {
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.rel = 'noopener';
  anchor.download = '';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}
