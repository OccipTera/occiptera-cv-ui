import { queryOptions } from '@tanstack/react-query';
import type { Api } from '@/shared/api/client.ts';

export const outputsKey = (jobId: string, versionId: string) => ['outputs', jobId, versionId] as const;

/** The states in which an output is over: the same set the run states use. */
const DONE = new Set(['COMPLETED', 'FAILED', 'CANCELLED']);

/**
 * Everything made from a version, newest first. Re-read every 3 s while any output is still
 * moving, never when they are all over, and always when the page opens.
 */
export function outputsOptions(api: Api, jobId: string, versionId: string) {
  return queryOptions({
    queryKey: outputsKey(jobId, versionId),
    queryFn: async ({ signal }) =>
      (await api.GET('/api/v1/jobs/{job_id}/versions/{version_id}/outputs', { params: { path: { job_id: jobId, version_id: versionId } }, signal })).data!,
    refetchOnMount: 'always',
    refetchInterval: (query) => (query.state.data?.items.some((o) => !DONE.has(o.state.toUpperCase())) ? 3000 : false),
  });
}
