import { Link, useNavigate } from '@tanstack/react-router';
import { Clapperboard } from 'lucide-react';
import { jobDisplayName, relativeTime } from '@/shared/lib/format.ts';
import { AuthedImage } from '@/shared/ui/AuthedImage.tsx';
import { StatusBadge } from '@/shared/ui/StatusBadge.tsx';
import '@/shared/ui/Table.css';
import { cardStatus } from './JobCard.tsx';
import { JobMenu } from './JobMenu.tsx';
import { shownPercent, type JobCard as Card } from './model.ts';
import './JobCard.css';

/** The jobs as a table: the video's frame, the name and id, one status (with progress while running), objects, dates, and the menu. */
export function JobTable({ cards }: { cards: Card[] }) {
  const navigate = useNavigate();
  return (
    <div className="box">
      <div className="dt-wrap">
        <table className="dt">
          <thead>
            <tr>
              <th>Job</th>
              <th>Status</th>
              <th className="num">Objects</th>
              <th className="num">Created</th>
              <th className="num">Last opened</th>
              <th className="actions">
                <span className="visually-hidden">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {cards.map((card) => {
              const name = jobDisplayName(card);
              const { live, running, status } = cardStatus(card);
              return (
                <tr key={card.jobId} className="clickable" onClick={() => void navigate({ to: '/jobs/$jobId', params: { jobId: card.jobId } })}>
                  <td>
                    <div className="dt-name">
                      {card.thumbnailUrl ? (
                        <AuthedImage className="dt-thumb" src={card.thumbnailUrl} alt="" onFail={() => undefined} />
                      ) : (
                        <span className="dt-thumb">
                          <Clapperboard aria-hidden="true" />
                        </span>
                      )}
                      <span>
                        <Link to="/jobs/$jobId" params={{ jobId: card.jobId }} onClick={(event) => event.stopPropagation()}>
                          {name}
                        </Link>
                        <span className="mono">#{card.jobId}</span>
                      </span>
                    </div>
                  </td>
                  <td>
                    <div className="jt-status">
                      <StatusBadge status={status.key} label={status.label} />
                      {running ? (
                        <div className="jc-bar jt-bar" role="progressbar" aria-label={`${name} progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(shownPercent(live?.percent ?? 0, false))}>
                          <i style={{ width: `${shownPercent(live?.percent ?? 0, false)}%` }} />
                        </div>
                      ) : null}
                    </div>
                  </td>
                  <td className="num">{card.objectsCount}</td>
                  <td className="num muted">{card.createdAt ? relativeTime(card.createdAt) : '—'}</td>
                  <td className="num muted">{card.lastAccessedAt ? relativeTime(card.lastAccessedAt) : '—'}</td>
                  <td className="actions" onClick={(event) => event.stopPropagation()}>
                    <JobMenu jobId={card.jobId} name={name} hasVideo={Boolean(card.videoFile)} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
