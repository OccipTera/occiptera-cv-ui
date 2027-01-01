import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useApi } from '@/app/services.tsx';
import { machinesOptions } from '@/features/compute/queries.ts';
import { ACTIVE_STATUSES, parseLive } from '@/features/jobs/model.ts';
import { DEFAULT_FILTERS, jobsListOptions } from '@/features/jobs/queries.ts';
import { libraryDatasetsOptions, libraryModelsOptions } from '@/features/library/queries.ts';
import { modelScore } from '@/features/library/modelScore.ts';
import { jobDisplayName } from '@/shared/lib/format.ts';
import type { LatestOf } from './panelEntries.ts';

/** How many latest items each group lists. */
export const LATEST = 3;

/**
 * The latest jobs. It asks for the same first page as Home, so both read one request. The state at the right is only what the list
 * says for certain: the percent of work running now, Draft, Failed. Never a guess at the step reached.
 */
export function useLatestJobs(): LatestOf {
  const api = useApi();
  const first = useInfiniteQuery(jobsListOptions(api, DEFAULT_FILTERS, 8)).data?.pages[0];
  return {
    count: first?.total,
    items: (first?.items ?? []).slice(0, LATEST).map((card) => {
      const live = parseLive(card.live);
      const meta = ACTIVE_STATUSES.has(card.status) && live ? `${Math.round(live.percent)}%` : card.draft ? 'Draft' : card.status === 'FAILED' ? 'Failed' : undefined;
      return {
        key: card.jobId,
        label: jobDisplayName(card),
        ...(meta ? { meta } : {}),
        link: { to: '/jobs/$jobId', params: { jobId: card.jobId } },
      };
    }),
  };
}

export function useLatestDatasets(): LatestOf {
  const datasets = useQuery(libraryDatasetsOptions(useApi())).data;
  return {
    count: datasets?.length,
    items: (datasets ?? []).slice(0, LATEST).map((d) => ({
      key: d.datasetId,
      label: d.name,
      ...(d.newestVersion?.name ? { meta: d.newestVersion.name } : {}),
      link: { to: '/datasets/$datasetId', params: { datasetId: d.datasetId } },
    })),
  };
}

export function useLatestModels(): LatestOf {
  const models = useQuery(libraryModelsOptions(useApi())).data;
  return {
    count: models?.length,
    items: (models ?? []).slice(0, LATEST).map((m) => {
      const score = modelScore(m.finalMetrics as Record<string, unknown> | null | undefined);
      return {
        key: m.runId,
        label: m.modelId ?? m.runId,
        ...(score ? { meta: score.value.toFixed(2) } : {}),
        link: { to: '/models/$runId', params: { runId: m.runId } },
      };
    }),
  };
}

/** How many linked machines are online now; undefined until the list is in. */
export function useMachinesOnline(): number | undefined {
  const machines = useQuery(machinesOptions(useApi())).data;
  return machines ? machines.items.filter((m) => m.online).length : undefined;
}

function useNone(): LatestOf {
  return { count: undefined, items: [] };
}

/** The hook that reads a group's latest items, by the id of its entry in PANEL_ENTRIES. */
export const LATEST_HOOKS: Record<string, () => LatestOf> = { jobs: useLatestJobs, datasets: useLatestDatasets, models: useLatestModels };
export const latestHookFor = (id: string): (() => LatestOf) => LATEST_HOOKS[id] ?? useNone;
