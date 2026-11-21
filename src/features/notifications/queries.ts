import { infiniteQueryOptions, useInfiniteQuery, useMutation, useQueryClient, type InfiniteData, type QueryClient } from '@tanstack/react-query';
import { useApi } from '@/app/services.tsx';
import type { Api } from '@/shared/api/client.ts';
import type { components } from '@/shared/api/schema';

export type Notification = components['schemas']['Notification'];
type NotificationList = components['schemas']['NotificationList'];
type Cache = InfiniteData<NotificationList, string | undefined>;

export const notificationsKey = ['notifications'] as const;
const PAGE = 30;

/** The person's notifications, newest first, a page at a time. The live stream patches this cache; nothing re-reads it on a timer. */
export function notificationsOptions(api: Api) {
  return infiniteQueryOptions({
    queryKey: notificationsKey,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam, signal }) =>
      (await api.GET('/api/v1/me/notifications', { params: { query: { limit: PAGE, ...(pageParam ? { before: pageParam } : {}) } }, signal })).data!,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchOnWindowFocus: false,
  });
}

// -- the cache, patched by the live stream and by the person's own clicks -----------------------------------------------

/** A notification arrived on the stream: it goes first, and counts as unread. Known ids are ignored (a resume can repeat one). */
export function receiveNotification(queryClient: QueryClient, notification: Notification): void {
  queryClient.setQueryData<Cache>(notificationsKey, (data) => {
    if (!data) return data; // not loaded yet: the first read will include it
    if (data.pages.some((page) => page.items.some((n) => n.id === notification.id))) return data;
    const [first, ...rest] = data.pages;
    if (!first) return data;
    return { ...data, pages: [{ ...first, items: [notification, ...first.items], unreadCount: first.unreadCount + (notification.readAt ? 0 : 1) }, ...rest] };
  });
}

function mapAll(data: Cache | undefined, change: (n: Notification) => Notification | null, unreadAfter: (all: Notification[]) => number): Cache | undefined {
  if (!data) return data;
  const pages = data.pages.map((page) => ({ ...page, items: page.items.flatMap((n) => change(n) ?? []) }));
  const unread = unreadAfter(pages.flatMap((p) => p.items));
  return { ...data, pages: pages.map((p, i) => (i === 0 ? { ...p, unreadCount: unread } : p)) };
}

/** Everything the panel needs: the list, the unread count, and what the person can do to it. */
export function useNotifications() {
  const api = useApi();
  const queryClient = useQueryClient();
  const query = useInfiniteQuery(notificationsOptions(api));
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
  const unreadCount = query.data?.pages[0]?.unreadCount ?? 0;

  const read = useMutation({
    mutationFn: async (body: { ids?: string[]; all?: boolean }) => (await api.POST('/api/v1/me/notifications/read', { body: { ids: body.ids ?? [], all: body.all ?? false } })).data!,
    onMutate: async (body) => {
      queryClient.setQueryData<Cache>(notificationsKey, (data) =>
        mapAll(data, (n) => (!n.readAt && (body.all || body.ids?.includes(n.id)) ? { ...n, readAt: new Date().toISOString() } : n), (all) => all.filter((n) => !n.readAt).length),
      );
    },
    onError: () => void queryClient.invalidateQueries({ queryKey: notificationsKey }),
  });
  const remove = useMutation({
    mutationFn: async (id: string) => void (await api.DELETE('/api/v1/me/notifications/{notification_id}', { params: { path: { notification_id: id } } })),
    onMutate: async (id) => {
      queryClient.setQueryData<Cache>(notificationsKey, (data) => mapAll(data, (n) => (n.id === id ? null : n), (all) => all.filter((n) => !n.readAt).length));
    },
    onError: () => void queryClient.invalidateQueries({ queryKey: notificationsKey }),
  });
  const clear = useMutation({
    mutationFn: async () => void (await api.DELETE('/api/v1/me/notifications')),
    onMutate: async () => {
      queryClient.setQueryData<Cache>(notificationsKey, (data) => mapAll(data, () => null, () => 0));
    },
    onError: () => void queryClient.invalidateQueries({ queryKey: notificationsKey }),
  });

  return {
    items,
    unreadCount,
    loading: query.isPending,
    hasMore: Boolean(query.hasNextPage),
    loadingMore: query.isFetchingNextPage,
    loadMore: () => void query.fetchNextPage(),
    markRead: (ids: string[]) => read.mutate({ ids }),
    markAllRead: () => read.mutate({ all: true }),
    remove: (id: string) => remove.mutate(id),
    clearAll: () => clear.mutate(),
  };
}
