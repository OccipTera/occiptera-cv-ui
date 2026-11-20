import { queryOptions } from '@tanstack/react-query';
import type { Api } from '@/shared/api/client.ts';

export const libraryKeys = { datasets: ['library', 'datasets'] as const, models: ['library', 'models'] as const };

/** Every dataset the person has published, newest first. Read again whenever the page opens: work elsewhere changes it. */
export function libraryDatasetsOptions(api: Api) {
  return queryOptions({
    queryKey: libraryKeys.datasets,
    queryFn: async ({ signal }) => (await api.GET('/api/v1/datasets', { signal })).data!.items,
    refetchOnMount: 'always',
  });
}

/** Every finished model on the person's datasets. */
export function libraryModelsOptions(api: Api) {
  return queryOptions({
    queryKey: libraryKeys.models,
    queryFn: async ({ signal }) => (await api.GET('/api/v1/models', { signal })).data!,
    refetchOnMount: 'always',
  });
}
