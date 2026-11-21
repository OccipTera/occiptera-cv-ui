import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog.tsx';
import { toast } from '@/shared/ui/toast.ts';
import { libraryKeys } from '@/features/library/queries.ts';
import { versionsOptions } from '@/features/publish/versions.ts';
import { jobKeys } from './queries.ts';

/**
 * Delete a job, after asking. What was published from it (its datasets, and the models trained on them) stays by default, with a copy
 * of the video so it keeps working; a checkbox deletes that too.
 */
export function DeleteJobDialog({ jobId, name, onClose, onDeleted }: { jobId: string; name: string; onClose: () => void; onDeleted?: () => void }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const [alsoPublished, setAlsoPublished] = useState(false);
  // Looked up while the dialog is open: whether anything was published from this job.
  const published = useQuery({ ...versionsOptions(api, jobId), retry: false });
  const hasPublished = (published.data?.items.length ?? 0) > 0;
  const datasetName = published.data?.items.find((v) => v.datasetName)?.datasetName ?? null;
  const remove = useMutation({
    mutationFn: async () => (await api.DELETE('/api/v1/jobs/{job_id}', { params: { path: { job_id: jobId }, query: { keepPublished: !(hasPublished && alsoPublished) } } })).data,
    onSuccess: (result) => {
      onClose();
      void queryClient.invalidateQueries({ queryKey: jobKeys.lists() });
      void queryClient.invalidateQueries({ queryKey: libraryKeys.datasets });
      void queryClient.invalidateQueries({ queryKey: libraryKeys.models });
      queryClient.removeQueries({ queryKey: jobKeys.workspace(jobId) });
      const leftovers = result?.orphanedArtifacts?.length ?? 0;
      toast.success(leftovers ? `Deleted ${name}; ${leftovers} stored item(s) need a manual clean-up.` : `Deleted ${name}.`);
      onDeleted?.();
    },
    // A failure (for example "the job is running") is already shown as a toast by the query client.
    onError: () => onClose(),
  });

  return (
    <ConfirmDialog title="Delete job" confirmLabel="Delete job" danger busy={remove.isPending} onConfirm={() => remove.mutate()} onCancel={onClose}>
      <p>
        Permanently delete <strong>{name}</strong>? This removes the job, its uploaded video and its working data. This cannot be undone.
      </p>
      {hasPublished ? (
        <>
          <p className="muted">
            {datasetName ? `The dataset ${datasetName}` : 'Its published datasets'} and the models trained on {datasetName ? 'it' : 'them'} stay on the Datasets and Models
            pages. A copy of the video is kept so they keep working.
          </p>
          <label>
            <input type="checkbox" checked={alsoPublished} onChange={(event) => setAlsoPublished(event.target.checked)} /> Also delete its published datasets and models
          </label>
        </>
      ) : null}
    </ConfirmDialog>
  );
}
