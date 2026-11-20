import { queryOptions } from '@tanstack/react-query';
import type { Api } from '@/shared/api/client.ts';

export const libraryKeys = { versions: ['library', 'versions'] as const, models: ['library', 'models'] as const };

/** Every published version across the person's jobs. Read again whenever the page opens: work elsewhere changes it. */
export function libraryVersionsOptions(api: Api) {
  return queryOptions({
    queryKey: libraryKeys.versions,
    queryFn: async ({ signal }) => (await api.GET('/api/v1/versions', { signal })).data!,
    refetchOnMount: 'always',
  });
}

/** Every finished model across the person's jobs. */
export function libraryModelsOptions(api: Api) {
  return queryOptions({
    queryKey: libraryKeys.models,
    queryFn: async ({ signal }) => (await api.GET('/api/v1/models', { signal })).data!,
    refetchOnMount: 'always',
  });
}
