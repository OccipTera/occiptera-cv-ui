import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useServices } from '@/app/services.tsx';
import { jobKeys } from '@/features/jobs/queries.ts';
import { fetchBlob } from '@/shared/api/blob.ts';
import { isApiError } from '@/shared/api/problem.ts';
import { parseFrameTable, type FrameTable } from './frameTable.ts';

/** `exact`: by the frame table. `indexing`: there is no table yet. `approximate`: there will be none. */
export type FrameMode = 'exact' | 'indexing' | 'approximate';

interface Media {
  frameTableState?: string | null;
  frameTableUrl?: string | null;
}

/** The wait before trying again: doubled after each failure, up to `maxMs` (tests shorten both). */
export const frameTableRetry = { ms: 5000, maxMs: 60_000 };
/** After this many failures the player says the table could not be loaded. */
const FAILURES_BEFORE_SAYING = 3;

interface FrameTableResult {
  mode: FrameMode;
  table: FrameTable | null;
  /** The table has failed to load several times. Retries go on; drawing stays off. */
  failed: boolean;
  retrying: boolean;
  retry: () => void;
}

/**
 * The video's frame table, read through the API with the user's sign-in. A table that could not be fetched keeps the player
 * in `indexing` and is tried again: falling back to the average frame rate would put boxes on the wrong frame.
 */
export function useFrameTable(jobId: string, media: Media | null | undefined): FrameTableResult {
  const { config, auth, streamFetch } = useServices();
  const queryClient = useQueryClient();
  const state = media?.frameTableState;
  const url = state === 'ready' ? (media?.frameTableUrl ?? '') : '';

  const query = useQuery<FrameTable | null>({
    queryKey: ['frameTable', url],
    enabled: url !== '',
    staleTime: Infinity,
    retry: false,
    refetchInterval: (q) =>
      q.state.status === 'error' ? Math.min(frameTableRetry.maxMs, frameTableRetry.ms * 2 ** Math.max(0, q.state.errorUpdateCount - 1)) : false,
    queryFn: async ({ signal }) => {
      const blob = await fetchBlob(url, { baseUrl: config.apiBaseUrl, auth, signal, ...(streamFetch ? { fetch: streamFetch } : {}) });
      const text = await blob.text();
      try {
        return parseFrameTable(JSON.parse(text));
      } catch {
        return null; // a table this app cannot read is the same as none
      }
    },
  });

  // 404: the table the workspace spoke of is gone (the video changed). Read the workspace again.
  const missing = isApiError(query.error) && query.error.status === 404;
  useEffect(() => {
    if (missing) void queryClient.invalidateQueries({ queryKey: jobKeys.workspace(jobId) });
  }, [missing, query.errorUpdatedAt, queryClient, jobId]);

  const failed = url !== '' && query.data === undefined && query.errorUpdateCount >= FAILURES_BEFORE_SAYING;
  const rest = { failed, retrying: query.isFetching, retry: () => void query.refetch() };
  if (state === 'pending') return { mode: 'indexing', table: null, ...rest };
  if (state !== 'ready' || !url || query.data === null) return { mode: 'approximate', table: null, ...rest };
  return query.data ? { mode: 'exact', table: query.data, ...rest } : { mode: 'indexing', table: null, ...rest };
}
