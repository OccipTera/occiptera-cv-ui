import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { jobKeys } from '@/features/jobs/queries.ts';
import { checkIsStarting, refreshRuns, useJobRuns } from '@/features/runs/jobRuns.ts';
import { reviewKeys } from '@/features/review/queries.ts';
import { toast } from '@/shared/ui/toast.ts';
import { qualityKeys, type IssueAction } from './issues.ts';

/**
 * Start the quality check and follow it until it ends, and reset it. The check's state and progress
 * come from the job's run list, so a reload in the middle of a check shows it running with its
 * percent; when it ends, the issues and workspace are re-read and the outcome told.
 */
export function useQualityCheck(jobId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  const { runs, activeOf, latestOf } = useJobRuns(jobId);

  // The "check is about to start" window ends by the clock, not by data: look again every few seconds while it is open.
  const starting = checkIsStarting(runs);
  const [beat, recheck] = useState(0);
  useEffect(() => {
    if (!starting) return;
    const timer = window.setTimeout(() => recheck((n) => n + 1), 4000);
    return () => window.clearTimeout(timer);
  }, [starting, beat]);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: qualityKeys.all(jobId) });
    void queryClient.invalidateQueries({ queryKey: jobKeys.workspace(jobId) });
    void queryClient.invalidateQueries({ queryKey: reviewKeys.excluded(jobId) });
  };

  const run = useMutation({
    mutationFn: async () =>
      (await api.POST('/api/v1/jobs/{job_id}/quality-checks', { params: { path: { job_id: jobId } } })).data!,
    onSuccess: () => {
      refreshRuns(queryClient, jobId);
    },
  });

  // The check that ended while this page was open: the result is re-read and the outcome told.
  // A check that was already over when the page opened (a reload after the end) is not toasted.
  const active = activeOf('quality');
  const latest = latestOf('quality');
  const seen = useRef<string | null>(null);
  useEffect(() => {
    if (!latest) return;
    if (active) {
      seen.current = latest.runId; // the check that is going
      return;
    }
    if (seen.current === latest.runId) {
      seen.current = null;
      refresh();
      if (latest.state.toUpperCase() === 'COMPLETED') toast.success('Quality check finished.', `check-${latest.runId}`);
      else toast.error('The quality check did not finish. Try again.', `check-failed-${latest.runId}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- react to the check ending, not to every render
  }, [latest?.runId, Boolean(active)]);

  const act = useMutation({
    mutationFn: async (input: { action: IssueAction; frameIds: string[]; objectId?: number }) =>
      (await api.PATCH('/api/v1/jobs/{job_id}/quality-issues', { params: { path: { job_id: jobId } }, body: input })).data!,
    onSuccess: refresh,
  });

  return {
    run,
    act,
    // Also "checking" in the moment between tracking ending and the check it triggers appearing: no button to start a second one.
    checking: run.isPending || Boolean(active) || checkIsStarting(runs),
    progress: active?.percent ?? 0,
    refresh,
  };
}
