import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { readNotifyPreference } from '@/features/activity/notifyPreference.ts';
import { toast } from '@/shared/ui/toast.ts';
import { deliveryFor, useNotificationChoices } from './choices.ts';
import type { Notification } from './queries.ts';
import { refreshForNotification } from './refresh.ts';

/**
 * What a new notification does besides sitting in the panel: one toast when the tab is in view and the panel is closed, a browser
 * notification when the tab is hidden and the person allowed it, and a refresh of the data it is about (a publish that ended means the
 * dataset lists and the job's versions are out of date). "New" means it arrived after the list first loaded: what was there already is not news.
 */
export function useNotificationEffects(items: readonly Notification[], ready: boolean, panelOpen: boolean): void {
  const queryClient = useQueryClient();
  const choices = useNotificationChoices();
  const choicesRef = useRef(choices);
  const known = useRef<Set<string> | null>(null);

  // Kept in a ref so a change of choices does not re-run the arrivals below; this runs first in each commit.
  useEffect(() => {
    choicesRef.current = choices;
  }, [choices]);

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
      refreshForNotification(queryClient, n.type, n.source);
      // The person's choices for this kind: a kind with the bell off shows nothing (an error always does), and no browser popup either.
      const delivery = deliveryFor(choicesRef.current, n.type, n.level);
      if (!delivery.bell) continue;
      if (document.hidden) {
        if (delivery.browser && readNotifyPreference()) {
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
