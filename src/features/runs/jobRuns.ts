import { queryOptions, useQuery, type QueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { useApi } from '@/app/services.tsx';
import { useLogStore } from '@/features/terminal/logStore.ts';
import type { Api } from '@/shared/api/client.ts';

/** Query key of the job's run list: one place, so invalidation cannot miss a spelling. */
export const runsKeys = {
  runs: (jobId: string) => ['runs', jobId] as const,
};

/**
 * One background run of the job, as `GET /api/v1/jobs/{job_id}/runs` sends it (the server's
 * `run_view`). Kinds and fields this build does not know are kept, not dropped, so a new kind
 * of run needs no change here.
 */
const runSchema = z.object({
  runId: z.string(),
  jobId: z.string(),
  kind: z.string(),
  state: z.string(),
  percent: z.number().catch(0),
  stage: z.string().nullish().catch(null),
  currentFrame: z.number().nullish().catch(null),
  totalFrames: z.number().nullish().catch(null),
  etaSeconds: z.number().nullish().catch(null),
  queuePosition: z.number().nullish().catch(null),
  queuedAt: z.string().nullish().catch(null),
  startedAt: z.string().nullish().catch(null),
  finishedAt: z.string().nullish().catch(null),
  error: z.string().nullish().catch(null),
  ended: z.boolean().catch(false),
  cancellable: z.boolean().catch(false),
});

export type JobRun = z.infer<typeof runSchema>;

/** The states in which a run is over: the same set the server's `ended` flag is built from. */
const TERMINAL = new Set(['COMPLETED', 'FAILED', 'CANCELLED']);

export function isActiveRun(run: Pick<JobRun, 'state'> | null | undefined): boolean {
  if (!run) return false;
  return !TERMINAL.has(run.state.toUpperCase());
}

/** The interval in use (tests shorten it). */
export const polling = { ms: 5000 };

/** How long after a tracking run ends the automatic quality check is still expected to appear. */
export const CHECK_GRACE_MS = 90_000;

const newestOf = (runs: readonly JobRun[], kind: string): JobRun | undefined =>
  runs.filter((r) => r.kind === kind).sort((a, b) => b.runId.localeCompare(a.runId))[0]; // run ids sort by creation time

/**
 * A tracking run finished a moment ago and the quality check that follows it has not shown up in the
 * list yet. The check is started by the server right after tracking ends, a beat after the run list
 * last said "finished": in that gap the page must say the check is starting, not offer a button to start one.
 */
export function checkIsStarting(runs: readonly JobRun[], now: number = Date.now()): boolean {
  const tracking = newestOf(runs, 'tracking');
  if (!tracking || tracking.state.toUpperCase() !== 'COMPLETED' || !tracking.finishedAt) return false;
  const since = now - Date.parse(tracking.finishedAt);
  if (Number.isNaN(since) || since < -60_000 || since > CHECK_GRACE_MS) return false;
  const check = newestOf(runs, 'quality');
  return !check || check.runId.localeCompare(tracking.runId) < 0;
}

/**
 * How often the run list re-reads itself: every 30 s while the job's live stream is open (the stream refreshes it as things happen);
 * otherwise every 5 s while any run is active, every 3 s while one
 * is starting, finishing or stopping (so a stop is shown as soon as it lands) or while the quality
 * check that follows tracking is about to start, never when idle.
 */
export function runPollIntervalMs(runs: readonly JobRun[], now: number = Date.now(), live: boolean = false): number | false {
  // The job's live stream tells when a run moves or ends (and the page re-reads on it): the timer is only a safety net.
  if (live) return runs.some(isActiveRun) || checkIsStarting(runs, now) ? 30_000 : false;
  if (runs.some((r) => ['STARTING', 'FINALIZING', 'CANCELLING'].includes(r.state.toUpperCase())) || checkIsStarting(runs, now)) {
    return Math.min(polling.ms, 3000);
  }
  return runs.some(isActiveRun) ? polling.ms : false;
}

/** The list as the server sent it, minus the entries it cannot describe. */
export function parseRuns(raw: unknown): JobRun[] {
  const items = Array.isArray(raw) ? raw : raw && typeof raw === 'object' && Array.isArray((raw as { items?: unknown }).items) ? (raw as { items: unknown[] }).items : [];
  return items.flatMap((item) => {
    const parsed = runSchema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
}

function jobRunsOptions(api: Api, jobId: string, enabled: boolean = true) {
  return queryOptions({
    queryKey: runsKeys.runs(jobId),
    enabled: enabled && Boolean(jobId),
    queryFn: async ({ signal }) =>
      parseRuns((await api.GET('/api/v1/jobs/{job_id}/runs', { params: { path: { job_id: jobId } }, signal })).data),
    // A page opened hours after the run started must not show cached state.
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    refetchInterval: (query) => runPollIntervalMs(query.state.data ?? [], Date.now(), useLogStore.getState().jobs[jobId]?.connection === 'live'),
  });
}

/**
 * The job's runs, one hook for every page: `byKind` filters, `activeOf` the one of that kind that
 * is still moving, `latestOf` the newest of that kind (the one to show).
 */
export function useJobRuns(jobId: string, enabled: boolean = true) {
  const api = useApi();
  const query = useQuery(jobRunsOptions(api, jobId, enabled));
  const runs = query.data ?? [];
  const byKind = (kind: string) => runs.filter((r) => r.kind === kind);
  const activeOf = (kind: string) => byKind(kind).find(isActiveRun) ?? null;
  const latestOf = (kind: string) => [...byKind(kind)].sort((a, b) => b.runId.localeCompare(a.runId))[0] ?? null; // run ids sort by creation time
  return { runs, byKind, activeOf, latestOf, isLoading: query.isLoading };
}

/** Re-read the run list after starting or stopping any run: the one call every page makes. */
export function refreshRuns(queryClient: QueryClient, jobId: string): void {
  void queryClient.invalidateQueries({ queryKey: runsKeys.runs(jobId) });
}
