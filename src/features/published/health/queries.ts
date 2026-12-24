import { pollMs } from '@/features/realtime/streamState.ts';
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { useApi } from '@/app/services.tsx';
import type { Api } from '@/shared/api/client.ts';
import type { components } from '@/shared/api/schema';
import { publishedKeys } from '../queries.ts';

export type VersionHealth = components['schemas']['VersionHealth'];
export type HealthReport = components['schemas']['HealthDocument'];
export type CheckStatus = components['schemas']['CheckResult']['status'];

const pathOf = (datasetId: string, versionId: string) => ({ params: { path: { dataset_id: datasetId, version_id: versionId } } });

export const healthKey = (datasetId: string, versionId: string) => [...publishedKeys.version(datasetId, versionId), 'health'] as const;

/** How often a running check is read again (a test shortens it). */
export const healthPolling = { ms: 2000 };

const ACTIVE = new Set(['queued', 'running']);

/** The version's health: none, running (read again every 2 s), done with its report, or failed. Read again whenever a page opens. */
export function versionHealthOptions(api: Api, datasetId: string, versionId: string) {
  return queryOptions({
    queryKey: healthKey(datasetId, versionId),
    queryFn: async ({ signal }): Promise<VersionHealth> => (await api.GET('/api/v1/datasets/{dataset_id}/versions/{version_id}/health', { ...pathOf(datasetId, versionId), signal })).data!,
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
    mutationFn: async (): Promise<VersionHealth> => (await api.POST('/api/v1/datasets/{dataset_id}/versions/{version_id}/health', pathOf(datasetId, versionId))).data!,
    onSuccess: (data) => queryClient.setQueryData(healthKey(datasetId, versionId), data),
    // A refusal means the state moved on (already running, already checked): read it again.
    onError: () => void queryClient.invalidateQueries({ queryKey: healthKey(datasetId, versionId) }),
  });
}
