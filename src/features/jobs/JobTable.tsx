import { Link } from '@tanstack/react-router';
import { jobDisplayName, relativeTime } from '@/shared/lib/format.ts';
import { StatusBadge } from '@/shared/ui/StatusBadge.tsx';
import { cardStatus } from './JobCard.tsx';
import { JobMenu } from './JobMenu.tsx';
import { shownPercent, type JobCard as Card } from './model.ts';
import './JobCard.css';

/** The jobs as a table: name (a link to the job, with its id as small print), status, objects, when it was last worked on, and the menu. */
export function JobTable({ cards }: { cards: Card[] }) {
  return (
    <div className="library-table-wrap">
      <table className="library-table">
        <thead>
          <tr>
            <th scope="col">Name</th>
            <th scope="col">Status</th>
            <th scope="col">Objects</th>
            <th scope="col">Updated</th>
            <th scope="col">
              <span className="visually-hidden">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {cards.map((card) => {
            const name = jobDisplayName(card);
            const { live, running, status } = cardStatus(card);
            const when = card.lastAccessedAt ?? card.createdAt;
            return (
              <tr key={card.jobId}>
                <th scope="row">
                  <Link to="/jobs/$jobId" params={{ jobId: card.jobId }}>
                    {name}
                  </Link>{' '}
                  <span className="muted jt-id">#{card.jobId}</span>
                </th>
                <td>
                  <StatusBadge status={status.key} label={status.label} />
                  {running ? (
                    <div className="jc-bar jt-bar" role="progressbar" aria-label={`${name} progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(shownPercent(live?.percent ?? 0, false))}>
                      <i style={{ width: `${shownPercent(live?.percent ?? 0, false)}%` }} />
                    </div>
                  ) : null}
                </td>
                <td className="jt-num">{card.objectsCount}</td>
                <td title={when ?? undefined}>{when ? relativeTime(when) : '—'}</td>
                <td className="library-actions">
                  <JobMenu jobId={card.jobId} name={name} hasVideo={Boolean(card.videoFile)} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
