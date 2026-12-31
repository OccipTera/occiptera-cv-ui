import { queryOptions } from '@tanstack/react-query';
import { z } from 'zod';
import type { Api } from '@/shared/api/client.ts';
import type { CompareRun } from './compare.ts';

export const comparisonKeys = {
  one: (datasetId: string, versionId: string, runIds: string[]) => ['datasets', datasetId, 'versions', versionId, 'training-comparison', runIds] as const,
};

/** One compared run as the page reads it: every field has a fallback, so a surprising value never breaks the page. */
const runSchema = z.object({
  runId: z.string().catch(''),
  family: z.string().catch(''),
  modelId: z.string().nullish().catch(null),
  bestEpoch: z.number().nullish().catch(null),
  startedAt: z.string().nullish().catch(null),
  finishedAt: z.string().nullish().catch(null),
  settings: z.record(z.string(), z.unknown()).catch({}),
  epochs: z.array(z.record(z.string(), z.unknown())).catch([]),
});

const comparisonSchema = z.object({
  datasetId: z.string().catch(''),
  versionId: z.string().catch(''),
  task: z.string().catch(''),
  runs: z
    .array(z.unknown())
    .catch([])
    .transform((rows) =>
      rows.flatMap((row) => {
        const parsed = runSchema.safeParse(row);
        return parsed.success ? [parsed.data satisfies CompareRun] : [];
      }),
    ),
});
export type Comparison = z.infer<typeof comparisonSchema>;

/**
 * The comparison of a version's finished training runs. The typed client serialises the `run` array as the
 * repeated query `?run=a&run=b` the route asks for. Finished runs do not change, so the page never polls;
 * a refused request keeps the API's own sentence for the page to show.
 */
export function comparisonOptions(api: Api, datasetId: string, versionId: string, runIds: string[]) {
  return queryOptions({
    queryKey: comparisonKeys.one(datasetId, versionId, runIds),
    queryFn: async ({ signal }) =>
      comparisonSchema.parse(
        (
          await api.GET('/api/v1/datasets/{dataset_id}/versions/{version_id}/training-comparison', {
            params: { path: { dataset_id: datasetId, version_id: versionId }, query: { run: runIds } },
            signal,
          })
        ).data ?? {},
      ),
    refetchInterval: false,
  });
}