import { queryOptions } from '@tanstack/react-query';
import { placementSchema, waitingSchema, type Placement, type Waiting } from '@/features/compute/types.ts';
import type { Api } from '@/shared/api/client.ts';
import { parseMetrics, polling, type RunMetrics } from '../runs.ts';

/** The query keys of the run page, so its own invalidations cannot miss a spelling. */
export const runPageKeys = {
  run: (runId: string) => ['training-run-page', runId] as const,
};

/** The states in which a run is still moving: the page re-reads while one of them holds. */
const MOVING = new Set(['QUEUED', 'STARTING', 'RETRYING', 'PREPARING', 'TRAINING', 'CANCELLING']);

/** One training run in full: its state and times, where it runs, what it was started with and its metrics. */
export interface RunDetail {
  runId: string;
  status: string;
  percent: number;
  error: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  jobId: string | null;
  versionId: string | null;
  modelId: string | null;
  modelPath: string | null;
  published: boolean;
  placement: Placement | null;
  waiting: Waiting | null;
  settings: Record<string, unknown>;
  metrics: RunMetrics;
}

/**
 * One training run, read whole: the states and times the run page shows come from here, and the metrics
 * are parsed the way the results panel reads them. Re-read while the run moves, never when it has ended.
 */
export function runDetailOptions(api: Api, runId: string) {
  return queryOptions<RunDetail, Error, RunDetail, readonly unknown[]>({
    queryKey: runPageKeys.run(runId),
    refetchInterval: (query) => (MOVING.has((query.state.data?.status ?? '').toUpperCase()) ? polling.ms : false),
    queryFn: async ({ signal }) => {
      const { data } = await api.GET('/api/v1/training-runs/{run_id}', {
        params: { path: { run_id: runId }, query: { include: 'metrics' } },
        signal,
      });
      const run = data as
        | {
            runId?: string;
            status?: string;
            percent?: number;
            error?: string | null;
            startedAt?: string | null;
            finishedAt?: string | null;
            jobId?: string | null;
            versionId?: string | null;
            modelId?: string | null;
            modelPath?: string | null;
            published?: boolean;
            placement?: unknown;
            waiting?: unknown;
            settings?: Record<string, unknown>;
            metrics?: unknown;
          }
        | undefined;
      const placement = run?.placement == null ? null : placementSchema.safeParse(run.placement);
      const waiting = run?.waiting == null ? null : waitingSchema.safeParse(run.waiting);
      return {
        runId: run?.runId ?? runId,
        status: run?.status ?? '',
        percent: run?.percent ?? 0,
        error: run?.error ?? null,
        startedAt: run?.startedAt ?? null,
        finishedAt: run?.finishedAt ?? null,
        jobId: run?.jobId ?? null,
        versionId: run?.versionId ?? null,
        modelId: run?.modelId ?? null,
        modelPath: run?.modelPath ?? null,
        published: run?.published ?? true,
        placement: placement?.success === true ? placement.data : null,
        waiting: waiting?.success === true ? waiting.data : null,
        settings: run?.settings ?? {},
        metrics: parseMetrics(run?.metrics),
      };
    },
  });
}
