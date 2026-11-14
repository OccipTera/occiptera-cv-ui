import { queryOptions } from '@tanstack/react-query';
import { z } from 'zod';
import type { Api } from '@/shared/api/client.ts';

export const datasetKeys = {
  summary: (jobId: string) => ['dataset', jobId] as const,
  folder: (jobId: string, path: string) => ['dataset-files', jobId, path] as const,
};

const summarySchema = z.object({
  fileCount: z.number().catch(0),
  totalBytes: z.number().catch(0),
  entries: z.array(z.string()).catch([]),
});
export type DatasetSummary = z.infer<typeof summarySchema>;

/** What the job's dataset holds; `null` when tracking has not produced one yet (the API answers 404). */
export function datasetSummaryOptions(api: Api, jobId: string) {
  return queryOptions({
    queryKey: datasetKeys.summary(jobId),
    queryFn: async ({ signal }): Promise<DatasetSummary | null> => {
      try {
        const { data } = await api.GET('/api/v1/jobs/{job_id}/dataset', { params: { path: { job_id: jobId } }, signal });
        return summarySchema.parse(data);
      } catch (error) {
        if ((error as { status?: number }).status === 404) return null;
        throw error;
      }
    },
  });
}

const entrySchema = z.object({
  name: z.string(),
  path: z.string(),
  kind: z.enum(['file', 'directory']).catch('file'),
  sizeBytes: z.number().catch(0),
  childCount: z.number().nullish().catch(null),
});
export type DatasetEntry = z.infer<typeof entrySchema>;

const pageSchema = z.object({
  items: z.array(z.unknown()).catch([]),
  total: z.number().catch(0),
  nextCursor: z.string().nullish().catch(null),
});

export interface FolderPage {
  items: DatasetEntry[];
  total: number;
  nextCursor: string | null;
}

export const FOLDER_PAGE = 100;

export async function readFolder(api: Api, jobId: string, path: string, cursor: string | null, signal?: AbortSignal): Promise<FolderPage> {
  const { data } = await api.GET('/api/v1/jobs/{job_id}/dataset/files', {
    params: { path: { job_id: jobId }, query: { path, limit: FOLDER_PAGE, ...(cursor ? { cursor } : {}) } },
    ...(signal ? { signal } : {}),
  });
  const page = pageSchema.parse(data);
  return {
    items: page.items.flatMap((item) => {
      const parsed = entrySchema.safeParse(item);
      return parsed.success ? [parsed.data] : [];
    }),
    total: page.total,
    nextCursor: page.nextCursor ?? null,
  };
}

export function folderOptions(api: Api, jobId: string, path: string) {
  return queryOptions({
    queryKey: datasetKeys.folder(jobId, path),
    queryFn: ({ signal }) => readFolder(api, jobId, path, null, signal),
  });
}

const IMAGE = /\.(jpe?g|png|webp)$/i;
export const isImage = (path: string): boolean => IMAGE.test(path);

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}
