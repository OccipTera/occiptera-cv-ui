import { pollMs } from '@/features/realtime/streamState.ts';
import { queryOptions } from '@tanstack/react-query';
import { z } from 'zod';
import { licenceSchema } from '@/features/train/contract.ts';
import type { Api } from '@/shared/api/client.ts';

export const publishedKeys = {
  dataset: (datasetId: string) => ['datasets', datasetId] as const,
  versions: (datasetId: string) => ['datasets', datasetId, 'versions'] as const,
  version: (datasetId: string, versionId: string) => ['datasets', datasetId, 'versions', versionId] as const,
  outputs: (datasetId: string, versionId: string) => ['datasets', datasetId, 'versions', versionId, 'outputs'] as const,
  model: (runId: string) => ['models', runId] as const,
  package: (runId: string) => ['models', runId, 'package'] as const,
  exports: (runId: string) => ['models', runId, 'exports'] as const,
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

/**
 * A model's package as the API serves it. Every field has a fallback, so an older or partial answer shows the box's empty values
 * and never an error. The manifest may be null: the box then says what it can from the weights entry alone.
 */
export const packageSchema = z.object({
  manifest: z.object({ family: z.string().catch('') }).passthrough().nullable().catch(null),
  weights: z
    .object({
      file: z.string().catch(''),
      formatLabel: z.string().catch(''),
      size: z.number().catch(0),
      sha256: z.string().regex(/^[0-9a-f]{64}$/i).nullable().catch(null),
      checksum: z.string().catch('unavailable'),
    })
    .catch({ file: '', formatLabel: '', size: 0, sha256: null, checksum: 'unavailable' }),
  licence: licenceSchema,
  files: z.array(z.object({ name: z.string(), size: z.number().catch(0) })).catch([]),
});
export type ModelPackage = z.infer<typeof packageSchema>;

/** The package of a finished model: read once per visit (the answer changes only if the stored file does). A 404 or an error hides the box. */
export function packageOptions(api: Api, runId: string, enabled: boolean) {
  return queryOptions({
    queryKey: publishedKeys.package(runId),
    enabled,
    retry: false,
    refetchOnMount: 'always',
    queryFn: async ({ signal }): Promise<ModelPackage | null> => {
      const { data } = await api.GET('/api/v1/training-runs/{run_id}/package', { params: { path: { run_id: runId } }, signal });
      return data == null ? null : packageSchema.parse(data);
    },
  });
}

/** Saves a package file (the licence text or model.json) through the API client, which carries the sign-in token a plain link cannot. */
export async function savePackageFile(api: Api, runId: string, name: string) {
  const { data } = await api.GET('/api/v1/training-runs/{run_id}/package/files/{name}', {
    params: { path: { run_id: runId, name } },
    parseAs: 'blob',
  });
  if (!(data instanceof Blob)) throw new Error('The file could not be downloaded.');
  const url = URL.createObjectURL(data);
  try {
    const anchor = document.createElement('a');
    anchor.href = url;
    const base = name.split('/').pop() ?? '';
    anchor.download = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,99}$/.test(base) ? base : 'model-file';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

const exportSchema = z.object({
  exportId: z.string(),
  format: z.string().catch(''),
  state: z.string().catch('FAILED').transform((v) => v.toUpperCase()),
  percent: z.number().catch(0),
  stage: z.string().nullable().catch(null),
  placement: z.string().catch('cloud'),
  error: z.string().nullable().catch(null),
  checksum: z.string().nullable().catch(null),
  file: z
    .object({ name: z.string().catch(''), size: z.number().catch(0), sha256: z.string().regex(/^[0-9a-f]{64}$/i).nullable().catch(null) })
    .nullable()
    .catch(null),
  parity: z
    .object({ images: z.number().catch(0), source: z.string().catch(''), maxAbsDiff: z.number(), rtol: z.number().catch(0), atol: z.number() })
    .nullable()
    .catch(null),
  downloadPath: z.string().nullable().catch(null),
});
export type ModelExportView = z.infer<typeof exportSchema>;

const formatSchema = z.object({
  format: z.string(),
  label: z.string().catch(''),
  extension: z.string().catch(''),
  help: z.string().catch(''),
  machineOnly: z.boolean().catch(false),
});
export type ExportFormatView = z.infer<typeof formatSchema>;

/** A run's exports and the formats its family offers. Every field has a fallback; an unreadable entry is dropped. */
export const exportsSchema = z.object({
  exports: z.array(z.unknown()).catch([]).transform((list) => list.flatMap((e) => { const r = exportSchema.safeParse(e); return r.success ? [r.data] : []; })),
  formats: z.array(z.unknown()).catch([]).transform((list) => list.flatMap((e) => { const r = formatSchema.safeParse(e); return r.success ? [r.data] : []; })),
});
export type ModelExports = z.infer<typeof exportsSchema>;

/** How often exports are read again while one is queued or running (a test shortens it). */
export const exportsPolling = { ms: 2500 };

export const exportActive = (e: { state: string }) => e.state === 'QUEUED' || e.state === 'RUNNING';

/** The exports of a run. Polled only while one is queued or running; a 404 (or any failure) hides the box. */
export function exportsOptions(api: Api, runId: string, enabled: boolean) {
  return queryOptions({
    queryKey: publishedKeys.exports(runId),
    enabled,
    retry: false,
    refetchOnMount: 'always',
    queryFn: async ({ signal }): Promise<ModelExports> => {
      const { data } = await api.GET('/api/v1/training-runs/{run_id}/exports', { params: { path: { run_id: runId } }, signal });
      return exportsSchema.parse(data ?? {});
    },
    refetchInterval: (query) => (query.state.data?.exports.some(exportActive) ? pollMs(exportsPolling.ms) : false),
  });
}
