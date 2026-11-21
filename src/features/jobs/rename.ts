import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useApi } from '@/app/services.tsx';
import { activityCenterKey } from '@/features/activity/queries.ts';
import { toast } from '@/shared/ui/toast.ts';
import { jobKeys } from './queries.ts';

export const MAX_JOB_NAME = 80;

/** Rename a job: read it for its ETag, then send the new name with it, as every change to a job does. */
export function useRenameJob(jobId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (name: string) => {
      const read = await api.GET('/api/v1/jobs/{job_id}', { params: { path: { job_id: jobId } } });
      const etag = read.response.headers.get('ETag') ?? '*';
      return (await api.PATCH('/api/v1/jobs/{job_id}', { params: { path: { job_id: jobId }, header: { 'If-Match': etag } }, body: { name } })).data!;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: jobKeys.lists() });
      void queryClient.invalidateQueries({ queryKey: jobKeys.workspace(jobId) });
      void queryClient.invalidateQueries({ queryKey: activityCenterKey });
      toast.success('Job renamed.');
    },
  });
}
