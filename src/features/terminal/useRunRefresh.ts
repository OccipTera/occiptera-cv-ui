import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useRef } from 'react';
import { qualityKeys } from '@/features/fix/issues.ts';
import { jobKeys } from '@/features/jobs/queries.ts';
import { trainingKeys } from '@/features/train/runs.ts';
import { runsKeys } from '@/features/runs/jobRuns.ts';
import type { LogEvent } from './logStore.ts';

const THROTTLE_MS = 5000;

/**
 * Turns the job's live events into fresh data: a status or progress event means the run list (and
 * after a status change, the workspace) is out of date, so it is re-read, at most once a second.
 * With this the run and check panels update as things happen; their slow polling is only a safety net.
 */
export function useRunRefresh(jobId: string): (event: LogEvent) => void {
  const queryClient = useQueryClient();
  const last = useRef(0);
  return useCallback(
    (event: LogEvent) => {
      if (event.type !== 'status' && event.type !== 'progress') return;
      const now = Date.now();
      if (now - last.current < THROTTLE_MS && event.type === 'progress') return;
      last.current = now;
      void queryClient.invalidateQueries({ queryKey: runsKeys.runs(jobId) });
      if (event.scope === 'training') void queryClient.invalidateQueries({ queryKey: trainingKeys.runs(jobId) });
      if (event.scope === 'quality') void queryClient.invalidateQueries({ queryKey: qualityKeys.all(jobId) });
      if (event.type === 'status') void queryClient.invalidateQueries({ queryKey: jobKeys.workspace(jobId) });
    },
    [jobId, queryClient],
  );
}
