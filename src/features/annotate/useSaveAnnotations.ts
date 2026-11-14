import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { workspaceOptions, jobKeys } from '@/features/jobs/queries.ts';
import { isApiError } from '@/shared/api/problem.ts';
import { useEditorApi } from './EditorProvider.tsx';
import { parseClasses, parseObjects, toServerObjects } from './editorModel.ts';

/** How long after the last edit the work is saved by itself. */
export const AUTOSAVE_MS = 2500;

type WorkspaceData = { annotationsEtag?: string | null } & Record<string, unknown>;

/**
 * Save the job's annotations (plan 11 sections 3.4 and 3.6).
 *
 * `PUT /annotations` needs the `ETag` of the version the edits are based on (`If-Match`). If someone
 * else changed the annotations meanwhile the server answers 412 and `conflict` turns true; the
 * person then chooses to reload theirs away or to overwrite (`resolve`). Edits made while a save
 * is in flight stay unsaved: only what was sent is marked saved.
 */
export function useSaveAnnotations(jobId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  const store = useEditorApi();
  const [conflict, setConflict] = useState(false);
  const path = { job_id: jobId };

  const mutation = useMutation({
    mutationFn: async (options: { overwrite?: boolean } = {}) => {
      const { objects, classes } = store.getState();
      const cached = queryClient.getQueryData<WorkspaceData>(workspaceOptions(api, jobId).queryKey);
      let etag = cached?.annotationsEtag ?? null;
      if (options.overwrite || !etag) {
        const current = await api.GET('/api/v1/jobs/{job_id}/annotations', { params: { path } });
        etag = current.response.headers.get('etag');
      }
      const { response } = await api.PUT('/api/v1/jobs/{job_id}/annotations', {
        params: { path },
        headers: { 'If-Match': etag ?? '' },
        body: {
          classes: classes.map((c) => ({ id: c.id, name: c.name, color: c.color })),
          objects: toServerObjects(objects, classes),
        },
      });
      return { etag: response.headers.get('etag'), objects, classes };
    },
    onSuccess: ({ etag, objects, classes }) => {
      store.getState().markSaved(objects, classes);
      setConflict(false);
      queryClient.setQueryData<WorkspaceData>(workspaceOptions(api, jobId).queryKey, (data) =>
        data ? { ...data, annotationsEtag: etag } : data,
      );
      // Saving changes the job's workflow (tracking may now be out of date) and its card.
      void queryClient.invalidateQueries({ queryKey: jobKeys.workspace(jobId) });
    },
    onError: (error) => {
      if (isApiError(error) && error.status === 412) setConflict(true);
    },
  });

  /** Throw away the local edits and take the server's version. */
  const reload = useCallback(async () => {
    const fresh = await queryClient.fetchQuery({ ...workspaceOptions(api, jobId), staleTime: 0 });
    store.getState().load(parseObjects(fresh.objects), parseClasses(fresh.classes));
    setConflict(false);
  }, [api, jobId, queryClient, store]);

  return {
    save: mutation.mutateAsync,
    saving: mutation.isPending,
    conflict,
    /** Keep my edits and overwrite what is on the server. */
    overwrite: () => mutation.mutateAsync({ overwrite: true }),
    reload,
    dismissConflict: () => setConflict(false),
  };
}

/** Save by itself shortly after the last change, unless a save is running or the version conflicts. */
export function useAutosave(save: () => Promise<unknown>, busy: boolean, conflict: boolean, delayMs: number = AUTOSAVE_MS): void {
  const store = useEditorApi();
  const latest = useRef({ save, busy, conflict });
  useEffect(() => {
    latest.current = { save, busy, conflict };
  });

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      clearTimeout(timer);
      if (!store.getState().isDirty()) return;
      timer = setTimeout(() => {
        const { save: run, busy: running, conflict: conflicting } = latest.current;
        if (running || conflicting || !store.getState().isDirty()) return;
        void run().catch(() => undefined); // a failure is shown by the query client; the next edit retries
      }, delayMs);
    };
    const unsubscribe = store.subscribe(schedule);
    return () => {
      unsubscribe();
      clearTimeout(timer);
    };
  }, [store, delayMs]);
}
