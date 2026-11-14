import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { jobDisplayName } from '@/shared/lib/format.ts';
import { ProgressBar } from '@/shared/ui/ProgressBar.tsx';
import { ACTIVE_STATUSES, liveLabel, parseLive, type JobCard } from './model.ts';
import { jobsListOptions } from './queries.ts';
import styles from './JobsTray.module.css';

const TRAY_LIMIT = 10;

/**
 * The jobs working in the background, from any page: a small count in the top bar that opens a
 * list with each job's progress and a link back to it. It reads the jobs that are in progress and
 * is kept current by the same live stream as the job cards, so it needs no timer of its own.
 */
export function JobsTray() {
  const api = useApi();
  const [open, setOpen] = useState(false);
  // The same kind of list as the pages show, so the live stream patches it like any other.
  const running = useInfiniteQuery(jobsListOptions(api, { status: 'progress', search: '' }, TRAY_LIMIT));
  // Cards the stream has since finished drop out at once, without waiting for a refetch.
  const jobs = (running.data?.pages.flatMap((page) => page.items) ?? []).filter((card: JobCard) => ACTIVE_STATUSES.has(card.status.toUpperCase()) && !card.draft);

  if (jobs.length === 0) return null;
  return (
    <div className={styles.tray}>
      <button type="button" className={styles.trigger} aria-haspopup="true" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span className={styles.dot} aria-hidden="true" />
        {jobs.length} running
      </button>
      {open ? (
        <ul className={styles.list} aria-label="Jobs running now">
          {jobs.map((card: JobCard) => {
            const live = parseLive(card.live);
            return (
              <li key={card.jobId}>
                <Link to="/jobs/$jobId/annotate" params={{ jobId: card.jobId }} onClick={() => setOpen(false)}>
                  {jobDisplayName(card)}
                </Link>
                <ProgressBar percent={live?.percent ?? 0} label={live ? liveLabel(live) : 'Queued'} />
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
