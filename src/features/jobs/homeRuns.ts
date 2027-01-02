import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { useApi } from '@/app/services.tsx';
import type { Api } from '@/shared/api/client.ts';
import { placementSchema, type Placement } from '@/features/compute/types.ts';
import { activityLabel } from './activity.ts';
import type { RunRef } from './runLinks.ts';

/**
 * One row of `GET /api/v1/runs` (the server's run view plus where it belongs), as the Home card reads
 * it. Every field is tolerant: a missing or malformed one falls back to a neutral value, so a newer
 * server never blanks the card.
 */
export const runItemSchema = z.object({
  runId: z.string(),
  jobId: z.string(),
  kind: z.string(),
  state: z.string(),
  percent: z.number().catch(0),
  stage: z.string().nullish().catch(null),
  error: z.string().nullish().catch(null),
  ended: z.boolean().catch(false),
  cancellable: z.boolean().catch(false),
  title: z.string().catch(''),
  jobName: z.string().nullish().catch(null),
  datasetId: z.string().nullish().catch(null),
  datasetName: z.string().nullish().catch(null),
  versionId: z.string().nullish().catch(null),
  versionName: z.string().nullish().catch(null),
  task: z.string().nullish().catch(null),
  score: z.number().nullish().catch(null),
  scoreName: z.string().nullish().catch(null),
  placement: placementSchema.nullish().catch(null),
  trainingRunId: z.string().nullish().catch(null),
  evaluationId: z.string().nullish().catch(null),
  exportId: z.string().nullish().catch(null),
  predictionId: z.string().nullish().catch(null),
  startedAt: z.string().nullish().catch(null),
  finishedAt: z.string().nullish().catch(null),
  queuedAt: z.string().nullish().catch(null),
  currentFrame: z.number().nullish().catch(null),
  totalFrames: z.number().nullish().catch(null),
  queuePosition: z.number().nullish().catch(null),
});

export type HomeRun = z.infer<typeof runItemSchema>;

/** The list as the server sent it, minus the entries it cannot describe. */
export function parseRunItems(raw: unknown): HomeRun[] {
  const items = Array.isArray(raw) ? raw : raw && typeof raw === 'object' && Array.isArray((raw as { items?: unknown }).items) ? (raw as { items: unknown[] }).items : [];
  return items.flatMap((item) => {
    const parsed = runItemSchema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
}

const endedAt = (run: HomeRun): number => {
  const at = Date.parse(run.finishedAt ?? run.queuedAt ?? '');
  return Number.isNaN(at) ? 0 : at;
};

/** The ended rows, newest first, the first eight: the Recent tab. The API sends active first, then newest. */
export function endedRuns(items: HomeRun[]): HomeRun[] {
  return items
    .filter((run) => run.ended)
    .sort((a, b) => endedAt(b) - endedAt(a))
    .slice(0, 8);
}

/** Starts with `['activity']`, so the live `activity.changed` event re-reads it too; no timer. */
export const recentRunsKey = ['activity', 'recent-runs'] as const;

/** The recent (ended) runs of the account: one call, `limit=12`, no status filter. */
export function recentRunsOptions(api: Api) {
  return queryOptions({
    queryKey: recentRunsKey,
    queryFn: async ({ signal }) => {
      const { data } = await api.GET('/api/v1/runs', { params: { query: { limit: 12 } }, signal });
      return endedRuns(parseRunItems(data));
    },
    refetchOnMount: 'always',
  });
}

/** The kinds the app can stop itself, with the endpoint of each (the same call the job's own page makes). */
export function useCancelRun() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (run: RunRef) => {
      if (run.kind === 'tracking') {
        return (await api.POST('/api/v1/jobs/{job_id}/tracking-runs/{run_id}/cancel', { params: { path: { job_id: run.jobId ?? '', run_id: run.runId ?? '' } } })).data;
      }
      if (run.kind === 'training') {
        return (await api.POST('/api/v1/training-runs/{run_id}/cancel', { params: { path: { run_id: run.runId ?? '' } } })).data;
      }
      if (run.kind === 'evaluation') {
        return (await api.POST('/api/v1/datasets/{dataset_id}/versions/{version_id}/evaluations/{evaluation_id}/cancel', {
          params: { path: { dataset_id: run.datasetId ?? '', version_id: run.versionId ?? '', evaluation_id: run.evaluationId ?? run.runId ?? '' } },
        })).data;
      }
      throw new Error(`A ${run.kind} run cannot be stopped from here.`);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['activity'] });
      void queryClient.invalidateQueries({ queryKey: ['runs'] });
    },
  });
}

/** Where a run runs, in words: the GPU's name when the placement names one (the machine in the title), else the machine's, else "Cloud GPU". */
export function runsOnText(placement: Placement | null | undefined): { text: string; title?: string } {
  if (placement?.deviceName) return { text: placement.deviceName, ...(placement.machineName ? { title: placement.machineName } : {}) };
  if (placement?.machineName) return { text: placement.machineName };
  if (!placement || placement.type === 'cloud') return { text: 'Cloud GPU' };
  return { text: placement.type };
}

/** The bold name of a run: a publish names its dataset and version and the job; the rest the job, else the dataset, else the title. */
export function runName(run: { kind: string; jobName?: string | null; datasetName?: string | null; versionName?: string | null; jobId?: string | null; title?: string | null }): string {
  const job = run.jobName ?? run.jobId ?? '';
  if (run.kind === 'publish') return `${[run.datasetName, run.versionName].filter(Boolean).join(' ')} · ${job}`;
  return run.jobName ?? run.datasetName ?? run.title ?? job;
}

/** The muted line under a run's name: what the kind is, with the dataset and version when the run carries them. */
export function runKindLine(run: { kind: string; datasetName?: string | null; versionName?: string | null }): string {
  const version = [run.datasetName, run.versionName].filter(Boolean).join(' ');
  if (run.kind === 'training') return version ? `Training on ${version}` : 'Training';
  if (run.kind === 'evaluation') return version ? `Evaluation on ${version}` : 'Evaluation';
  if (run.kind === 'export') return version ? `Export ${version}` : 'Export';
  return activityLabel(run.kind);
}