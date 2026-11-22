import { queryOptions } from '@tanstack/react-query';
import { pollMs } from '@/features/realtime/streamState.ts';
import type { Api } from '@/shared/api/client.ts';

export const versionsKey = (jobId: string) => ['versions', jobId] as const;

/** The job's published versions, newest first, and whether the draft changed since the newest. */
export function versionsOptions(api: Api, jobId: string) {
  return queryOptions({
    queryKey: versionsKey(jobId),
    queryFn: async () => (await api.GET('/api/v1/jobs/{job_id}/versions', { params: { path: { job_id: jobId } } })).data!,
    // A version that is waiting or being built is read again until it ends.
    refetchInterval: (query) => (query.state.data?.items.some((v) => v.state === 'publishing' || v.state === 'queued') ? pollMs(2000) : false),
    refetchOnMount: 'always',
  });
}
