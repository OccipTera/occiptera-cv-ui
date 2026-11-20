import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { useApi } from '@/app/services.tsx';
import type { Api } from '@/shared/api/client.ts';
import type { components } from '@/shared/api/schema';

export type ActivityEntry = components['schemas']['Activity'];

/** Starts with `['activity']`, so the live events that refresh the job cards refresh this too. */
export const activityCenterKey = ['activity', 'center'] as const;

/** Running work, work that ended in the last 7 days, and when the person last looked. */
export function activityCenterOptions(api: Api) {
  return queryOptions({
    queryKey: activityCenterKey,
    queryFn: async ({ signal }) =>
      (await api.GET('/api/v1/me/activity', { params: { query: { include: 'recent' } }, signal })).data!,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    // Ended work arrives with the live events; while something runs, its percent is read every few seconds.
    refetchInterval: (query) => (query.state.data?.items.length ? 5_000 : false),
  });
}

/** Records that the person looked now: "while you were away" is whatever ended after it. Stored on the server. */
export function useMarkActivitySeen() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => (await api.POST('/api/v1/me/activity/seen')).data,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: activityCenterKey }),
  });
}
