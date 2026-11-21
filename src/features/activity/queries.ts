import { queryOptions } from '@tanstack/react-query';
import type { Api } from '@/shared/api/client.ts';
import type { components } from '@/shared/api/schema';

export type ActivityEntry = components['schemas']['Activity'];

/** Starts with `['activity']`, so the live events that refresh the job cards (and "what is running changed") refresh this too. */
export const activityCenterKey = ['activity', 'center'] as const;

/** What is running now: tracking, training, a quality check, a publish… Not what ended (that is a notification). Read again when the live stream says it changed, not on a timer. */
export function activityCenterOptions(api: Api) {
  return queryOptions({
    queryKey: activityCenterKey,
    queryFn: async ({ signal }) => (await api.GET('/api/v1/me/activity', { signal })).data!,
    refetchOnMount: 'always',
  });
}
