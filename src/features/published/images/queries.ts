import { infiniteQueryOptions, keepPreviousData } from '@tanstack/react-query';
import { z } from 'zod';
import type { Api } from '@/shared/api/client.ts';

/** How many images one request asks for; the gallery loads more while scrolling. */
export const IMAGES_PAGE_SIZE = 48;

const count = z.number().catch(0);

const boxSchema = z.object({
  classId: count,
  className: z.string().nullish().catch(null),
  box: z.array(z.number()).catch([]),
  outline: z.array(z.array(z.number())).nullish().catch(null),
});

const findingSchema = z.object({ reason: z.string().catch(''), detail: z.string().catch('') });

const imageSchema = z.object({
  frame: count,
  split: z.enum(['train', 'val', 'both']).catch('both'),
  jobId: z.string().catch(''),
  previewUrl: z.string().nullish().catch(null),
  boxes: z.array(boxSchema).catch([]),
  findings: z.array(findingSchema).catch([]),
});

const pageSchema = z.object({
  filters: z
    .object({
      splits: z.record(z.string(), count).catch({}),
      classes: z.array(z.object({ classId: count, name: z.string().nullish().catch(null), images: count })).catch([]),
      findings: z.object({
        checked: z.boolean().catch(false),
        message: z.string().nullish().catch(null),
        truncated: z.boolean().catch(false),
        items: z.array(z.object({ reason: z.string().catch(''), images: count })).catch([]),
      }),
    })
    .catch({ splits: {}, classes: [], findings: { checked: false, message: null, truncated: false, items: [] } }),
  frame: z.object({ width: count, height: count }).catch({ width: 16, height: 9 }),
  items: z.array(imageSchema).catch([]),
  nextCursor: z.string().nullish().catch(null),
  pictures: z
    .object({
      available: z.boolean().catch(false),
      message: z.string().nullish().catch(null),
      reason: z.enum(['job_deleted', 'video_replaced', 'unavailable']).nullish().catch(null),
    })
    .catch({ available: false, message: null, reason: null }),
  total: count,
  indexTruncated: z.boolean().catch(false),
  skippedFiles: count,
  skippedLines: count,
});
export type VersionImagePage = z.infer<typeof pageSchema>;
export type VersionImage = z.infer<typeof imageSchema>;
export type ImagePageFilters = z.infer<typeof pageSchema>['filters'];

/** The filters the address carries, as the request sends them. */
export interface ImagesQueryFilters {
  split?: 'train' | 'val';
  cls?: string;
  finding?: string;
  every: number;
}

export const imagesKeys = {
  page: (datasetId: string, versionId: string, split: string, cls: string, finding: string, every: number) =>
    ['datasets', datasetId, 'versions', versionId, 'images', split, cls, finding, every] as const,
};

/** One page of a version's images, filtered by the address; the gallery pages through it with the cursor. */
export function versionImagesOptions(api: Api, datasetId: string, versionId: string, filters: ImagesQueryFilters) {
  return infiniteQueryOptions({
    queryKey: imagesKeys.page(datasetId, versionId, filters.split ?? '', filters.cls ?? '', filters.finding ?? '', filters.every),
    queryFn: async ({ pageParam, signal }) => {
      const { data } = await api.GET('/api/v1/datasets/{dataset_id}/versions/{version_id}/images', {
        params: {
          path: { dataset_id: datasetId, version_id: versionId },
          query: {
            split: filters.split ?? null,
            // The class id goes to the API only as all digits; anything else would arrive as NaN.
            classId: filters.cls !== undefined && /^\d+$/.test(filters.cls) ? Number(filters.cls) : null,
            finding: filters.finding || null,
            every: filters.every,
            limit: IMAGES_PAGE_SIZE,
            cursor: pageParam ?? null,
          },
        },
        signal,
      });
      return pageSchema.parse(data);
    },
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    // A changed filter keeps the previous pages on screen while the new one loads, so the filter row never unmounts.
    placeholderData: keepPreviousData,
  });
}
