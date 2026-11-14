import { Link } from '@tanstack/react-router';
import { memo } from 'react';
import { jobDisplayName, relativeTime, formatEta } from '@/shared/lib/format.ts';
import { Badge } from '@/shared/ui/Badge.tsx';
import { ProgressBar } from '@/shared/ui/ProgressBar.tsx';
import { DeleteJobButton } from './DeleteJobButton.tsx';
import { ACTIVE_STATUSES, liveLabel, parseLive, statusInfo, TERMINAL_STATUSES, type JobCard as Card } from './model.ts';
import styles from './JobCard.module.css';

/**
 * One job in a list. It renders only from its card data, so when a realtime
 * update patches the list cache this card (and only this card) redraws with the
 * new progress. An unknown status shows neutrally rather than breaking the card.
 */
export const JobCard = memo(function JobCard({ card }: { card: Card }) {
  const name = jobDisplayName(card);
  const status = card.status.toUpperCase();
  const info = statusInfo(card.status, card.draft);
  const live = parseLive(card.live);
  const running = !card.draft && ACTIVE_STATUSES.has(status);
  const finishedLive = live?.status && TERMINAL_STATUSES.has(live.status.toUpperCase()) ? live.status.toUpperCase() : null;

  return (
    <article className={styles.card} aria-label={name}>
      <div className={styles.thumb}>
        {card.thumbnailUrl ? <img src={card.thumbnailUrl} alt="" loading="lazy" /> : <span aria-hidden="true">▶</span>}
      </div>
      <div className={styles.body}>
        <div className={styles.title}>
          <Link to="/jobs/$jobId/annotate" params={{ jobId: card.jobId }} className={styles.name}>
            {name}
          </Link>
          <Badge tone={finishedLive === 'FAILED' ? 'danger' : info.tone}>{finishedLive ? statusInfo(finishedLive).label : info.label}</Badge>
        </div>
        <div className={styles.meta}>
          <span>{card.objectsCount} object{card.objectsCount === 1 ? '' : 's'}</span>
          {card.lastAccessedAt ? <span>{relativeTime(card.lastAccessedAt)}</span> : null}
        </div>
        <div className={styles.actions}>
          <DeleteJobButton jobId={card.jobId} name={name} />
        </div>
        {running ? (
          <div className={styles.progress}>
            <ProgressBar
              percent={live?.percent ?? 0}
              label={live ? liveLabel(live) : 'Queued'}
              done={Boolean(finishedLive)}
            />
            {live?.etaSeconds != null ? <span className={styles.eta}>{formatEta(live.etaSeconds)}</span> : null}
          </div>
        ) : null}
      </div>
    </article>
  );
});
