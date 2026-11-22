import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { readNotifyPreference } from '@/features/activity/notifyPreference.ts';
import { jobKeys } from '@/features/jobs/queries.ts';
import { libraryKeys } from '@/features/library/queries.ts';
import { versionsKey } from '@/features/publish/versions.ts';
import { toast } from '@/shared/ui/toast.ts';
import type { Notification } from './queries.ts';

/**
 * What a new notification does besides sitting in the panel: one toast when the tab is in view and the panel is closed, a browser
 * notification when the tab is hidden and the person allowed it, and a refresh of the data it is about (a publish that ended means the
 * dataset lists and the job's versions are out of date). "New" means it arrived after the list first loaded: what was there already is not news.
 */
export function useNotificationEffects(items: readonly Notification[], ready: boolean, panelOpen: boolean): void {
  const queryClient = useQueryClient();
  const known = useRef<Set<string> | null>(null);

  useEffect(() => {
    if (!ready) return;
    const ids = new Set(items.map((n) => n.id));
    if (known.current === null) {
      known.current = ids;
      return;
    }
    const fresh = items.filter((n) => !known.current!.has(n.id));
    known.current = ids;
    for (const n of fresh) {
      if (n.type.startsWith('publish.')) {
        const jobId = n.source?.jobId;
        if (jobId) {
          void queryClient.invalidateQueries({ queryKey: versionsKey(jobId) });
          void queryClient.invalidateQueries({ queryKey: jobKeys.workspace(jobId) });
        }
        void queryClient.invalidateQueries({ queryKey: libraryKeys.datasets });
        void queryClient.invalidateQueries({ queryKey: ['datasets'] });
      }
      // A tool that ended (training, export) changes what the dataset's tool pages list.
      if ((n.type.startsWith('training.') || n.type.startsWith('export.')) && n.source?.datasetId) {
        void queryClient.invalidateQueries({ queryKey: ['datasets'] });
      }
      if (document.hidden) {
        if (readNotifyPreference()) {
          try {
            new Notification(n.title, { body: n.body || undefined });
          } catch {
            /* the browser refused; the panel still has it */
          }
        }
      } else if (!panelOpen) {
        toast[n.level === 'error' ? 'error' : n.level === 'success' ? 'success' : 'info'](n.title, `notification-${n.id}`);
      }
    }
  }, [items, ready, panelOpen, queryClient]);
}
