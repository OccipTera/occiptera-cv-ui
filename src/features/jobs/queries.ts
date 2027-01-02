import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import type { Api } from '@/shared/api/client.ts';

export interface JobFilters {
  /** `all`, or one of the API's step words (needs_video … published); the address calls it `status`. */
  status: string;
  search: string;
}

export const DEFAULT_FILTERS: JobFilters = { status: 'all', search: '' };
const PAGE_SIZE = 20;

/** Query keys per feature: one place, so invalidation cannot miss a spelling. */
export const jobKeys = {
  all: ['jobs'] as const,
  lists: () => [...jobKeys.all, 'list'] as const,
  list: (filters: JobFilters, limit: number) => [...jobKeys.lists(), filters, limit] as const,
  workspace: (jobId: string) => [...jobKeys.all, 'workspace', jobId] as const,
};

export function jobsListOptions(api: Api, filters: JobFilters, limit: number = PAGE_SIZE) {
  return infiniteQueryOptions({
    queryKey: jobKeys.list(filters, limit),
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam, signal }) => {
      const { data } = await api.GET('/api/v1/jobs', {
        params: {
          query: {
            limit,
            ...(filters.status !== 'all' ? { step: filters.status } : {}),
            ...(filters.search.trim() ? { search: filters.search.trim() } : {}),
            ...(pageParam ? { cursor: pageParam } : {}),
          },
        },
        signal,
      });
      return data!;
    },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

/** The job and everything the workspace shows, in one request. */
export function workspaceOptions(api: Api, jobId: string) {
  return queryOptions({
    queryKey: jobKeys.workspace(jobId),
    queryFn: async ({ signal }) => {
      const { data } = await api.GET('/api/v1/jobs/{job_id}', {
        params: {
          path: { job_id: jobId },
          query: { include: 'classes,objects,workflow,video,media,quality' },
        },
        signal,
      });
      return data!;
    },
  });
}
