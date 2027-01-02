import { Link, useNavigate } from '@tanstack/react-router';
import { Clapperboard } from 'lucide-react';
import { useUpload } from '@/features/uploads/UploadManagerProvider.tsx';
import { jobDisplayName, relativeTime } from '@/shared/lib/format.ts';
import { AuthedImage } from '@/shared/ui/AuthedImage.tsx';
import { Button } from '@/shared/ui/Button.tsx';
import '@/shared/ui/Table.css';
import { JobMenu } from './JobMenu.tsx';
import { JobStatusLine } from './JobStatusLine.tsx';
import { barSegments, createdLabel, type JobCard as Card, statusLine } from './model.ts';
import { type NextTarget, nextStepFor } from './steps.ts';
import './JobCard.css';
import './JobsPage.css';

/** One row of the table: the picture, the name and id, the state with its three bars, the objects, the dataset, the created date and the next step. */
function JobRow({ card, onOpen }: { card: Card; onOpen: () => void }) {
  const upload = useUpload(card.jobId);
  const name = jobDisplayName(card);
  const line = statusLine(card, upload);
  const next = nextStepFor(card, upload !== undefined);
  const published = card.published;
  return (
    <tr className="clickable" onClick={onOpen}>
      <th scope="row">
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
      </th>
      <td>
        <JobStatusLine line={line} segments={barSegments(card)} />
      </td>
      <td className="num">{card.objectsCount || '–'}</td>
      <td>
        {published ? (
          <span className="jobs-dataset">
            <Link to="/datasets/$datasetId" params={{ datasetId: published.datasetId }} search={{ version: published.versionId }} onClick={(event) => event.stopPropagation()}>
              {published.datasetName}
            </Link>
            <span className="jobs-dataset-sub">
              {published.versionName ?? `v${published.versionNumber}`}
              {published.changedSince ? ', changed since' : ''}
            </span>
          </span>
        ) : (
          <span className="jobs-dataset-sub">None yet</span>
        )}
      </td>
      <td className="num jobs-created" title={card.lastAccessedAt ? `Last opened ${relativeTime(card.lastAccessedAt)}` : undefined}>
        {createdLabel(card.createdAt)}
      </td>
      <td onClick={(event) => event.stopPropagation()}>
        <span className="jobs-next">
          {next ? <NextButton target={next} name={name} /> : null}
          <JobMenu jobId={card.jobId} name={name} hasVideo={Boolean(card.videoFile)} />
        </span>
      </td>
    </tr>
  );
}

/** The next-step button of a row: it names the step and opens where that step lives. */
function NextButton({ target, name }: { target: NextTarget; name: string }) {
  const navigate = useNavigate();
  return (
    <Button aria-label={`${target.label}, ${name}`} onClick={() => void navigate({ to: target.to, params: target.params, search: target.search })}>
      {target.label}
    </Button>
  );
}

/** The jobs as a table: the video's frame, the name and id, the state, the objects, the dataset, the created date, and the next step. */
export function JobTable({ cards }: { cards: Card[] }) {
  const navigate = useNavigate();
  return (
    <div className="box">
      <div className="dt-wrap">
        <table className="dt jl">
          <thead>
            <tr>
              <th>Job</th>
              <th>Progress</th>
              <th className="num">Objects</th>
              <th>Dataset</th>
              <th>Created</th>
              <th>Next step</th>
            </tr>
          </thead>
          <tbody>
            {cards.map((card) => (
              <JobRow key={card.jobId} card={card} onOpen={() => void navigate({ to: '/jobs/$jobId', params: { jobId: card.jobId } })} />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
