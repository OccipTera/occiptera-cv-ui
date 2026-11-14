import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { Button } from '@/shared/ui/Button.tsx';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog.tsx';
import { toast } from '@/shared/ui/toast.ts';
import { jobKeys } from './queries.ts';

/** Delete a job and everything stored for it (video, dataset, runs, logs) after an in-app confirmation. */
export function DeleteJobButton({ jobId, name }: { jobId: string; name: string }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState(false);
  const remove = useMutation({
    mutationFn: async () => (await api.DELETE('/api/v1/jobs/{job_id}', { params: { path: { job_id: jobId } } })).data,
    onSuccess: (result) => {
      setAsking(false);
      void queryClient.invalidateQueries({ queryKey: jobKeys.lists() });
      queryClient.removeQueries({ queryKey: jobKeys.workspace(jobId) });
      const leftovers = result?.orphanedArtifacts?.length ?? 0;
      toast.success(leftovers ? `Deleted ${name}; ${leftovers} stored item(s) need a manual clean-up.` : `Deleted ${name}.`);
    },
    // A failure (for example "the job is running") is already shown as a toast by the query client.
    onError: () => setAsking(false),
  });

  return (
    <>
      <Button variant="ghost" aria-label={`Delete ${name}`} onClick={() => setAsking(true)}>
        Delete
      </Button>
      {asking ? (
        <ConfirmDialog
          title="Delete this job?"
          confirmLabel="Delete job"
          danger
          busy={remove.isPending}
          onConfirm={() => remove.mutate()}
          onCancel={() => setAsking(false)}
        >
          <p>
            <strong>{name}</strong> and its video, annotations, tracking results and trained models will be removed. This cannot be undone.
          </p>
        </ConfirmDialog>
      ) : null}
    </>
  );
}
