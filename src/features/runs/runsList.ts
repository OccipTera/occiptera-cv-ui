import { infiniteQueryOptions } from '@tanstack/react-query';
import type { Api } from '@/shared/api/client.ts';
import { parseRunItems, type HomeRun } from '@/features/jobs/homeRuns.ts';

/** The eight kinds of run the API lists, in the order the kind filter shows them. */
export const RUN_KINDS = ['tracking', 'reanchor', 'training', 'quality', 'export', 'model-export', 'evaluation', 'prediction'] as const;

/** The status filter the address carries, and the API word each one maps to. */
export const RUN_STATUSES = { running: 'active', finished: 'completed', failed: 'failed', stopped: 'cancelled' } as const;
export type RunStatusFilter = keyof typeof RUN_STATUSES;

/** The filters as the address carries them: `kind` is a comma-joined list, `dataset` and `status` single words. */
export interface RunsSearch {
  kind: string;
  dataset: string;
  status: string;
}

/** The filters the table reads: the kinds as a list. */
export interface RunsFilters {
  kind: string[];
  dataset: string;
  status: RunStatusFilter | '';
}

export const EMPTY_FILTERS: RunsFilters = { kind: [], dataset: '', status: '' };

/** The filters a search record carries, validated: unknown kinds and statuses are dropped. */
export function parseRunsSearch(search: Record<string, unknown>): RunsSearch {
  const raw = Array.isArray(search.kind) ? search.kind : search.kind === undefined ? [] : [search.kind];
  const kind = [...new Set(raw.flatMap((k) => (typeof k === 'string' ? k.split(',') : [])).filter((k) => (RUN_KINDS as readonly string[]).includes(k)))];
  const dataset = typeof search.dataset === 'string' ? search.dataset : '';
  const status = typeof search.status === 'string' && search.status in RUN_STATUSES ? search.status : '';
  return { kind: kind.join(','), dataset, status };
}

/** The address's filters as the table's: the comma-joined kinds as a list. */
export function toFilters(search: RunsSearch): RunsFilters {
  return { kind: search.kind === '' ? [] : search.kind.split(','), dataset: search.dataset, status: search.status as RunStatusFilter | '' };
}

/** Whether any filter is set: the empty state says which of the two it is. */
export function filtersActive(filters: RunsFilters): boolean {
  return filters.kind.length > 0 || filters.dataset !== '' || filters.status !== '';
}

/** Starts with `['activity', 'runs']`, so the live `activity.changed` event re-reads it too; no timer. */
export function runsListKey(filters: RunsFilters): readonly unknown[] {
  return ['activity', 'runs', filters.kind.join(','), filters.dataset, filters.status];
}

/** One page of the list: the rows as the Home card reads them, and the cursor of the next page. */
export interface RunsPageData {
  items: HomeRun[];
  nextCursor: string | null;
}

/** The runs list, 30 a page with cursor paging; the filters go to the API as its words. */
export function runsListOptions(api: Api, filters: RunsFilters) {
  return infiniteQueryOptions({
    queryKey: runsListKey(filters),
    queryFn: async ({ pageParam, signal }): Promise<RunsPageData> => {
      const { data } = await api.GET('/api/v1/runs', {
        params: {
          query: {
            kind: filters.kind.length > 0 ? filters.kind : undefined,
            status: filters.status === '' ? undefined : RUN_STATUSES[filters.status],
            datasetId: filters.dataset === '' ? undefined : filters.dataset,
            limit: 30,
            cursor: pageParam ?? undefined,
          },
        },
        signal,
      });
      const list = data as { items?: unknown; nextCursor?: string | null } | undefined;
      return { items: parseRunItems(list), nextCursor: list?.nextCursor ?? null };
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last: RunsPageData) => last.nextCursor ?? undefined,
  });
}