import type { QueryClient } from '@tanstack/react-query';
import { jobKeys } from '@/features/jobs/queries.ts';
import { libraryKeys } from '@/features/library/queries.ts';
import { versionsKey } from '@/features/publish/versions.ts';

/**
 * The data a notification is about is out of date when it arrives: a publish that ended means the dataset lists and the job's versions
 * changed, a training or export that ended changes what the dataset's tool pages list. This runs for a notification that reaches the
 * bell and for one the person muted (`notification.muted`), so open pages stay right either way.
 */
export function refreshForNotification(queryClient: QueryClient, type: string, source: { jobId?: string | null; datasetId?: string | null } | null | undefined): void {
  if (type.startsWith('publish.')) {
    const jobId = source?.jobId;
    if (jobId) {
      void queryClient.invalidateQueries({ queryKey: versionsKey(jobId) });
      void queryClient.invalidateQueries({ queryKey: jobKeys.workspace(jobId) });
    }
    void queryClient.invalidateQueries({ queryKey: libraryKeys.datasets });
    void queryClient.invalidateQueries({ queryKey: ['datasets'] });
  }
  if ((type.startsWith('training.') || type.startsWith('export.')) && source?.datasetId) {
    void queryClient.invalidateQueries({ queryKey: ['datasets'] });
  }
}
