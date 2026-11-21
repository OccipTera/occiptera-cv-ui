import { useParams } from '@tanstack/react-router';
import { Bell, CircleAlert, CircleCheck, Info, TriangleAlert, X, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useActivityEffects } from '@/features/activity/useActivityEffects.ts';
import { relativeTime } from '@/shared/lib/format.ts';
import { Button } from '@/shared/ui/Button.tsx';
import { IconButton } from '@/shared/ui/IconButton.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { useNotificationEffects } from './useNotificationEffects.ts';
import { useNotifications, type Notification } from './queries.ts';
import { KindIcon, openLink } from './registry.tsx';
import './NotificationCenter.css';

const LEVEL_ICON: Record<string, LucideIcon> = { success: CircleCheck, info: Info, warning: TriangleAlert, error: CircleAlert };

/** Today's notifications and the earlier ones, in the order they come (newest first). */
export function groupByDay(items: readonly Notification[], now: Date = new Date()): { today: Notification[]; earlier: Notification[] } {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const today: Notification[] = [];
  const earlier: Notification[] = [];
  for (const item of items) (Date.parse(item.createdAt) >= start ? today : earlier).push(item);
  return { today, earlier };
}

function Row({ notification, onRead, onRemove, onNavigate }: { notification: Notification; onRead: () => void; onRemove: () => void; onNavigate: () => void }) {
  const Level = LEVEL_ICON[notification.level] ?? Info;
  const unread = !notification.readAt;
  const content = (
    <>
      <span className={`notification-icon level-${notification.level}`} aria-hidden="true">
        <KindIcon type={notification.type} />
      </span>
      <span className="notification-text">
        <span className="notification-title">{notification.title}</span>
        {notification.body ? <span className="notification-body">{notification.body}</span> : null}
        <span className="notification-time">
          <Level aria-hidden="true" /> {relativeTime(notification.createdAt)}
        </span>
      </span>
    </>
  );
  const link = openLink(
    notification,
    content,
    () => {
      onRead();
      onNavigate();
    },
  );
  return (
    <li className={`notification-row${unread ? ' unread' : ''}`} data-type={notification.type}>
      {link ?? (
        <button type="button" className="notification-main" onClick={onRead} aria-label={`${notification.title}${unread ? ' (unread)' : ''}`}>
          {content}
        </button>
      )}
      {unread ? <span className="notification-dot" role="img" aria-label="Unread" /> : null}
      <IconButton label="Dismiss" size="sm" onClick={onRemove}>
        <X />
      </IconButton>
    </li>
  );
}

/**
 * The notification panel: a bell in the top bar with the number of unread ones, and under it what happened, newest first. It is not a
 * progress list: running work lives where the work is. New ones arrive on the live stream; the person marks them read or clears them.
 */
export function NotificationCenter() {
  const { jobId } = useParams({ strict: false }) as { jobId?: string };
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const list = useNotifications();

  useActivityEffects(jobId ?? null);
  useNotificationEffects(list.items, !list.loading, open);

  useEffect(() => {
    if (!open) return undefined;
    const close = (event: MouseEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  const groups = groupByDay(list.items);
  const section = (title: string, items: Notification[]) =>
    items.length === 0 ? null : (
      <section aria-label={title}>
        <h3 className="notification-group">{title}</h3>
        <ul className="notification-list">
          {items.map((n) => (
            <Row key={n.id} notification={n} onRead={() => !n.readAt && list.markRead([n.id])} onRemove={() => list.remove(n.id)} onNavigate={() => setOpen(false)} />
          ))}
        </ul>
      </section>
    );

  return (
    <div className="notification-center" ref={root}>
      <button type="button" className="topbar-pill notification-trigger" aria-label="Notifications" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        <Bell aria-hidden="true" />
        <span>Notifications</span>
        {list.unreadCount > 0 ? <span className="notification-count" aria-hidden="true">{list.unreadCount > 99 ? '99+' : list.unreadCount}</span> : null}
        {list.unreadCount > 0 ? <span className="visually-hidden">{list.unreadCount} unread</span> : null}
      </button>
      {open ? (
        <div className="notification-panel" role="region" aria-label="Your notifications">
          <div className="notification-head">
            <h2>Notifications</h2>
            <span className="notification-actions">
              <Button size="xs" variant="ghost" disabled={list.unreadCount === 0} onClick={list.markAllRead}>
                Mark all as read
              </Button>
              <Button size="xs" variant="ghost" disabled={list.items.length === 0} onClick={list.clearAll}>
                Clear all
              </Button>
            </span>
          </div>
          {list.loading ? (
            <Skeleton shape="lines" count={3} label="Loading notifications" />
          ) : list.items.length === 0 ? (
            <p className="empty-hint">You are all caught up.</p>
          ) : (
            <div className="notification-body">
              {section('Today', groups.today)}
              {section('Earlier', groups.earlier)}
              {list.hasMore ? (
                <Button size="sm" busy={list.loadingMore} onClick={list.loadMore}>
                  Load more
                </Button>
              ) : null}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
