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

const RETRY_MS = 5000;

/**
 * The video's frame table, read through the API with the user's sign-in. A table that could not be fetched keeps the player
 * in `indexing` and is tried again: falling back to the average frame rate would put boxes on the wrong frame.
 */
export function useFrameTable(jobId: string, media: Media | null | undefined): { mode: FrameMode; table: FrameTable | null } {
  const { config, auth, streamFetch } = useServices();
  const queryClient = useQueryClient();
  const state = media?.frameTableState;
  const url = state === 'ready' ? (media?.frameTableUrl ?? '') : '';

  const query = useQuery<FrameTable | null>({
    queryKey: ['frameTable', url],
    enabled: url !== '',
    staleTime: Infinity,
    refetchInterval: (q) => (q.state.status === 'error' ? RETRY_MS : false),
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

  if (state === 'pending') return { mode: 'indexing', table: null };
  if (state !== 'ready' || !url || query.data === null) return { mode: 'approximate', table: null };
  return query.data ? { mode: 'exact', table: query.data } : { mode: 'indexing', table: null };
}
