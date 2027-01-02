import { useQueryClient } from '@tanstack/react-query';
import { useUpdatePreferences, type Preferences } from './preferences.ts';

/** The kinds of notification the API keeps a choice for (`NotificationKind` in the API's me.py). Re-annotation has none and is always told. */
export const NOTIFICATION_KINDS = ['tracking', 'quality', 'publish', 'training', 'evaluation', 'export', 'prediction', 'upload'] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export type NotificationColumn = 'bell' | 'browser';

export interface NotificationRow {
  id: string;
  title: string;
  hint: string;
  /** The kinds this row switches together. */
  kinds: NotificationKind[];
}

/**
 * What the table offers, in the mock's order and words. Linked Resources (a machine going offline), Billing and Product news are not
 * here: the API has no kind for them yet (#796, #807).
 */
export const NOTIFICATION_ROWS: NotificationRow[] = [
  { id: 'tracking', title: 'Tracking', hint: 'Finished or failed, and frames to review', kinds: ['tracking', 'quality'] },
  { id: 'training', title: 'Training', hint: 'Finished or failed', kinds: ['training'] },
  { id: 'evaluate', title: 'Evaluate and try', hint: 'Results ready or failed', kinds: ['evaluation', 'prediction'] },
  { id: 'files', title: 'Uploads and exports', hint: 'Ready or failed', kinds: ['upload', 'export', 'publish'] },
];

type Saved = NonNullable<Preferences['notifications']>;

/** Whether a kind is wanted in a column. Nothing saved means wanted, as the API and the bell do. */
export function wanted(saved: Saved | undefined, kind: NotificationKind, column: NotificationColumn): boolean {
  return saved?.[kind]?.[column] !== false;
}

/** The box of a row and a column: all on, all off, or the kinds of the row disagree. */
export function rowState(saved: Saved | undefined, row: NotificationRow, column: NotificationColumn): 'on' | 'off' | 'mixed' {
  const on = row.kinds.filter((kind) => wanted(saved, kind, column)).length;
  return on === row.kinds.length ? 'on' : on === 0 ? 'off' : 'mixed';
}

/** The whole map to send after one box is changed: every kind with both choices, so nothing depends on how the server merges. */
export function withChange(saved: Saved | undefined, row: NotificationRow, column: NotificationColumn, value: boolean): Saved {
  const next: Saved = {};
  for (const kind of NOTIFICATION_KINDS) {
    next[kind] = { bell: wanted(saved, kind, 'bell'), browser: wanted(saved, kind, 'browser') };
    if (row.kinds.includes(kind)) next[kind][column] = value;
  }
  return next;
}

/** Saves one box. The notification bell reads the same choices (its own query), so that is refreshed once the server has them. */
export function useSetNotificationChoice() {
  const save = useUpdatePreferences();
  const queryClient = useQueryClient();
  return (saved: Saved | undefined, row: NotificationRow, column: NotificationColumn, value: boolean) =>
    save.mutate(
      { notifications: withChange(saved, row, column, value) },
      { onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['preferences', 'notifications'] }) },
    );
}
