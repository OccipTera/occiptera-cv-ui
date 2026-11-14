import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { jobKeys } from '@/features/jobs/queries.ts';
import { reviewKeys } from '@/features/review/queries.ts';
import { pollUntil } from '@/shared/lib/poll.ts';
import { toast } from '@/shared/ui/toast.ts';
import { qualityKeys, type IssueAction } from './issues.ts';

const CHECK_DONE = new Set(['COMPLETED', 'FAILED', 'CANCELLED']);
export const checkPolling = { ms: 1500 };

/**
 * Run the quality check and follow it until it ends, and reset it. The button that started it stays busy
 * and `progress` moves meanwhile; leaving the page stops the following (the check itself carries on).
 */
export function useQualityCheck(jobId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  const [progress, setProgress] = useState(0);
  const leaving = useRef(new AbortController());
  useEffect(() => {
    const controller = leaving.current;
    return () => controller.abort();
  }, []);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: qualityKeys.all(jobId) });
    void queryClient.invalidateQueries({ queryKey: jobKeys.workspace(jobId) });
    void queryClient.invalidateQueries({ queryKey: reviewKeys.excluded(jobId) });
  };

  const run = useMutation({
    mutationFn: async () => {
      const { data: started } = await api.POST('/api/v1/jobs/{job_id}/quality-checks', { params: { path: { job_id: jobId } } });
      setProgress(0);
      return pollUntil(
        async () => (await api.GET('/api/v1/jobs/{job_id}/quality-checks/{check_id}', { params: { path: { job_id: jobId, check_id: started!.runId } } })).data!,
        (check) => CHECK_DONE.has(check.state.toUpperCase()),
        { intervalMs: checkPolling.ms, signal: leaving.current.signal, onUpdate: (check) => setProgress(check.progress ?? 0) },
      );
    },
    onSuccess: (check) => {
      refresh();
      if (check.state.toUpperCase() === 'COMPLETED') toast.success('Quality check finished.', `check-${check.runId}`);
      else toast.error('The quality check did not finish. Try again.', `check-failed-${check.runId}`);
    },
  });

  const act = useMutation({
    mutationFn: async (input: { action: IssueAction; frameIds: string[]; objectId?: number }) =>
      (await api.PATCH('/api/v1/jobs/{job_id}/quality-issues', { params: { path: { job_id: jobId } }, body: input })).data!,
    onSuccess: refresh,
  });

  return { run, act, checking: run.isPending, progress, refresh };
}
