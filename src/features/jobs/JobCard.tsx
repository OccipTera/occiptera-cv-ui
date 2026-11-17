import { useNavigate } from '@tanstack/react-router';
import { memo, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { jobDisplayName, relativeTime, formatEta } from '@/shared/lib/format.ts';
import { AuthedImage } from '@/shared/ui/AuthedImage.tsx';
import { Button } from '@/shared/ui/Button.tsx';
import { ExportDatasetButton } from '@/features/dataset/ExportDatasetModal.tsx';
import { DeleteJobButton } from './DeleteJobButton.tsx';
import { activityText, parseActivities } from './activity.ts';
import { ACTIVE_STATUSES, liveLabel, shownPercent, parseLive, statusInfo, TERMINAL_STATUSES, type JobCard as Card } from './model.ts';

/** "Nov 14, 2026", or "Date unknown". */
function formatJobDate(createdAt?: string | null): string {
  if (!createdAt) return 'Date unknown';
  const date = new Date(createdAt);
  if (Number.isNaN(date.getTime())) return 'Date unknown';
  return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

/** The name shown for a job: "Job#1002" for numeric ids. */
const jobTitle = (card: Pick<Card, 'jobId'>): string => (/^\d+$/.test(card.jobId) ? `Job#${card.jobId}` : card.jobId);

const VARIANT = { success: 'completed', info: 'progress', danger: 'failed', warn: 'cancelled', neutral: 'draft' } as const;

/**
 * One job in a list, as in the first client: a thumbnail, `Job#<id>` with its status, the video's file
 * name, "N objects · date", and Open / Export / Delete. The whole card opens the job. It renders only
 * from its card data, so when a live update patches the list, this card (and only this card) redraws.
 */
export const JobCard = memo(function JobCard({ card }: { card: Card }) {
  const navigate = useNavigate();
  const name = jobDisplayName(card);
  const status = card.status.toUpperCase();
  const info = statusInfo(card.status, false);
  const live = parseLive(card.live);
  const running = !card.draft && ACTIVE_STATUSES.has(status);
  const finishedLive = live?.status && TERMINAL_STATUSES.has(live.status.toUpperCase()) ? live.status.toUpperCase() : null;
  const [thumbFailed, setThumbFailed] = useState(false);
  // Work running on the job besides what the progress bar above already shows (tracking is that bar while the job tracks).
  const background = parseActivities(card.activity).filter((entry) => !(running && entry.kind === 'tracking'));
  const badge = finishedLive === 'FAILED' ? 'danger' : info.tone;

  const open = () => void navigate({ to: '/jobs/$jobId', params: { jobId: card.jobId } });
  const stop = (handler: () => void) => (event: MouseEvent) => {
    event.stopPropagation();
    handler();
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      open();
    }
  };

  return (
    <article className="job-card job-card--tile" aria-label={name} tabIndex={0} title="Open this job" onClick={open} onKeyDown={onKey}>
      {card.thumbnailUrl && !thumbFailed ? (
        <AuthedImage className="job-card-thumb" src={card.thumbnailUrl} alt={`${card.videoFile ?? name} preview`} onFail={() => setThumbFailed(true)} />
      ) : (
        <div className="job-card-thumb job-card-thumb--empty">No video</div>
      )}
      <div className="job-card-body">
        <div className="job-card-title-row">
          <span className="job-card-title">{jobTitle(card)}</span>
          <span className={`job-badge job-badge--${VARIANT[badge]}`}>
            {finishedLive ? statusInfo(finishedLive).label : running ? 'In Progress' : info.label}
          </span>
          {card.draft ? <span className="job-badge job-badge--draft">Draft</span> : null}
        </div>
        <div className="job-card-video-name">{card.videoFile ?? 'No video yet'}</div>
        <div className="job-card-meta">
          {card.objectsCount} object{card.objectsCount === 1 ? '' : 's'} · {formatJobDate(card.createdAt)}
          {card.lastAccessedAt ? <span className="visually-hidden"> opened {relativeTime(card.lastAccessedAt)}</span> : null}
        </div>
        {running ? (
          <div
            className={`job-progress${finishedLive ? ' job-progress--done' : ''}`}
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(shownPercent(live?.percent ?? 0, false))}
            aria-label={live ? liveLabel(live) : 'Queued'}
          >
            <div className="job-progress-track">
              <div className="job-progress-fill" style={{ width: `${shownPercent(live?.percent ?? 0, Boolean(finishedLive))}%` }} />
            </div>
            <span className="job-progress-label">{finishedLive ? statusInfo(finishedLive).label : live ? liveLabel(live) : 'Queued'}</span>
            {live?.etaSeconds != null ? <span className="job-progress-label">{formatEta(live.etaSeconds)}</span> : null}
          </div>
        ) : null}
        {background.length > 0 ? (
          <ul className="job-activity" aria-label="Running in the background">
            {background.map((entry) => (
              <li key={entry.kind} className="job-activity-item">
                <span className="job-activity-dot" aria-hidden="true" />
                {activityText(entry)}
              </li>
            ))}
          </ul>
        ) : null}
        <div className="job-card-actions">
          <Button variant="primary" size="sm" className="job-card-open" onClick={stop(open)}>
            Open
          </Button>
          {card.videoFile ? <ExportDatasetButton jobId={card.jobId} name={name} onClick={(event) => event.stopPropagation()} /> : null}
          <DeleteJobButton jobId={card.jobId} name={name} />
        </div>
      </div>
    </article>
  );
});
