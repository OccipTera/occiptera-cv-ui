import { useCallback, useEffect, useState } from 'react';
import { useApi } from '@/app/services.tsx';
import type { Api } from '@/shared/api/client.ts';
import { DatasetLinks } from './datasetLinks.ts';

const registry = new WeakMap<Api, DatasetLinks>();

/**
 * One link cache per API client. Images are loaded from short-lived signed links straight to
 * storage (an `<img>` cannot send a bearer token); requests made in the same moment go out as
 * one call, and a link is reused until shortly before it expires.
 */
export function datasetLinksFor(api: Api): DatasetLinks {
  let links = registry.get(api);
  if (!links) {
    links = new DatasetLinks(async (jobId, paths) => {
      const { data } = await api.POST('/api/v1/jobs/{job_id}/dataset-links', { params: { path: { job_id: jobId } }, body: { paths } });
      return ((data as { links?: Record<string, string | null> } | undefined)?.links ?? {}) as Record<string, string | null>;
    });
    registry.set(api, links);
  }
  return links;
}

/**
 * A signed link for a dataset file such as `previews/000012.jpg`. It is `null` while loading
 * or when the server will not sign that path. `refresh` asks for a new link (use it from the
 * image's `onError`, which fires when a link has expired).
 */
export function useDatasetImage(jobId: string, path: string | null): { url: string | null; refresh: () => void } {
  const api = useApi();
  // The link is kept with the file it belongs to, so a new file never shows the previous one's picture.
  const [state, setState] = useState<{ file: string; url: string | null }>({ file: '', url: null });
  const file = `${jobId}\u0000${path ?? ''}`;

  const load = useCallback(
    (fresh: boolean, isCurrent: () => boolean) => {
      if (!path) return;
      datasetLinksFor(api)
        .get(jobId, path, { fresh })
        .then((link) => isCurrent() && setState({ file, url: link }))
        .catch(() => isCurrent() && setState({ file, url: null }));
    },
    [api, jobId, path, file],
  );

  useEffect(() => {
    let current = true;
    load(false, () => current);
    return () => {
      current = false;
    };
  }, [load]);

  const refresh = useCallback(() => load(true, () => true), [load]);
  return { url: state.file === file ? state.url : null, refresh };
}
