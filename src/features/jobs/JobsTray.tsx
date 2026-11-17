import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { ProgressBar } from '@/shared/ui/ProgressBar.tsx';
import { activityLabel, activityOptions, activityText } from './activity.ts';
import { shownPercent } from './model.ts';
import styles from './JobsTray.module.css';

/** "Job#1002" for numeric ids, the id itself otherwise. */
const jobTitle = (jobId: string): string => (/^\d+$/.test(jobId) ? `Job#${jobId}` : jobId);

/**
 * The work running in the background, from any page: a small count in the top bar that opens a list with each piece
 * of work (tracking, training, the quality check, ...), its job and its progress, and a link back to the job. It reads
 * the server's list of what is running and is kept current by the same live stream as the job cards.
 */
export function JobsTray() {
  const api = useApi();
  const [open, setOpen] = useState(false);
  const activity = useQuery(activityOptions(api));
  const items = activity.data ?? [];

  if (items.length === 0) return null;
  return (
    <div className={styles.tray}>
      <button type="button" className={styles.trigger} aria-haspopup="true" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span className={styles.dot} aria-hidden="true" />
        {items.length} running
      </button>
      {open ? (
        <ul className={styles.list} aria-label="Running in the background">
          {items.map((item) => (
            <li key={`${item.jobId}:${item.kind}`}>
              <Link to="/jobs/$jobId" params={{ jobId: item.jobId }} onClick={() => setOpen(false)}>
                {jobTitle(item.jobId)} · {activityLabel(item.kind)}
              </Link>
              <ProgressBar percent={shownPercent(item.percent, false)} label={activityText(item)} />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
