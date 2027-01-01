import { queryOptions, useQuery } from '@tanstack/react-query';
import { useApi } from '@/app/services.tsx';
import type { Api } from '@/shared/api/client.ts';

/** What a person chose for one kind of notification: the bell in the app, and the browser popup. Both are wanted until they say otherwise. */
export interface NotificationChoice {
  bell: boolean;
  browser: boolean;
}

export type NotificationChoices = Record<string, NotificationChoice>;

/**
 * The preference kind each notification area follows, as the API does it (`_AREA_TO_KIND` in its notification service). A type whose
 * area is not here (re-annotation is one) has no choice of its own and is always told.
 */
const AREA_TO_KIND: Record<string, string> = {
  tracking: 'tracking',
  quality: 'quality',
  publish: 'publish',
  training: 'training',
  'model-evaluation': 'evaluation',
  'model-prediction': 'prediction',
  'model-export': 'export',
  export: 'export',
  upload: 'upload',
};

/** The preference kind of a notification type (`publish.completed` is `publish`), or null when there is no choice for it. */
export function preferenceKind(type: string): string | null {
  return AREA_TO_KIND[type.split('.', 1)[0] ?? ''] ?? null;
}

/** The bell and the browser for a notification, from the saved choices. An error always comes through, as on the server. */
export function deliveryFor(choices: NotificationChoices, type: string, level: string): NotificationChoice {
  if (level === 'error') return { bell: true, browser: choices[preferenceKind(type) ?? '']?.browser !== false };
  const choice = choices[preferenceKind(type) ?? ''];
  return { bell: choice?.bell !== false, browser: choice?.browser !== false };
}

export const notificationChoicesKey = ['preferences', 'notifications'] as const;

/** The saved choices (`GET /me/preferences`, `notifications`); nothing saved, or a failed read, means everything is wanted. */
export function notificationChoicesOptions(api: Api) {
  return queryOptions({
    queryKey: notificationChoicesKey,
    staleTime: 5 * 60_000,
    queryFn: async ({ signal }): Promise<NotificationChoices> => {
      const { data } = await api.GET('/api/v1/me/preferences', { signal });
      const saved = data?.notifications;
      return saved && typeof saved === 'object' ? (saved as NotificationChoices) : {};
    },
  });
}

export function useNotificationChoices(): NotificationChoices {
  const api = useApi();
  return useQuery(notificationChoicesOptions(api)).data ?? {};
}
