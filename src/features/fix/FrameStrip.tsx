import { useRef, type MouseEvent, type WheelEvent } from 'react';
import { useDatasetImage } from '@/features/dataset/useDatasetImage.ts';
import { frameNumber, type Issue } from './issues.ts';

interface Props {
  jobId: string;
  issues: Issue[];
  /** Every frame picked (Ctrl or Shift click picks several). */
  selected: readonly string[];
  /** The one frame being edited, when exactly one is picked. */
  active: string | null;
  onPick: (frameId: string, mode: 'single' | 'toggle' | 'range') => void;
}

const EyeOffIcon = () => (
  <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19M1 1l22 22" />
  </svg>
);

const FrameOffIcon = () => (
  <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="3" width="18" height="18" rx="2" />
    <path d="M3 3l18 18" />
  </svg>
);

/**
 * The flagged frames as a row of thumbnails, as in the first client: a badge with the number of findings, an
 * icon for frames that were ignored or marked not visible, and a check once looked at. The mouse wheel
 * scrolls the row sideways. Click picks a frame, Ctrl+click adds or removes one, Shift+click picks a range.
 */
export function FrameStrip({ jobId, issues, selected, active, onPick }: Props) {
  const row = useRef<HTMLDivElement>(null);

  function onWheel(event: WheelEvent) {
    if (!row.current || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
    row.current.scrollLeft += event.deltaY;
  }

  function onClick(event: MouseEvent, frameId: string) {
    onPick(frameId, event.shiftKey ? 'range' : event.ctrlKey || event.metaKey ? 'toggle' : 'single');
  }

  return (
    <div ref={row} className="issue-strip" role="group" aria-label="Flagged frames" onWheel={onWheel}>
      {issues.map((issue) => (
        <Thumb key={issue.frameId} jobId={jobId} issue={issue} selected={selected.includes(issue.frameId)} active={active === issue.frameId} onClick={onClick} />
      ))}
      {issues.length === 0 ? <div className="empty-hint">No flagged frames.</div> : null}
    </div>
  );
}

const STATUS_LABELS: Record<string, string> = {
  ignored: 'ignored',
  not_visible: 'not visible',
  accepted: 'accepted',
  reannotated: 're-annotated',
};

function Thumb({ jobId, issue, selected, active, onClick }: { jobId: string; issue: Issue; selected: boolean; active: boolean; onClick: (e: MouseEvent, id: string) => void }) {
  const { url, refresh } = useDatasetImage(jobId, `previews/${issue.frameId}.jpg`);
  const count = issue.errors.length + issue.warnings.length;
  const reviewed = issue.status !== 'pending';
  const number = frameNumber(issue.frameId);
  const statusLabel = STATUS_LABELS[issue.status];
  const name = statusLabel ? `Frame ${number}, ${statusLabel}` : `Frame ${number}`;
  return (
    <button
      type="button"
      className={`issue-thumb${reviewed ? ' reviewed' : ''}${selected && !active ? ' selected' : ''}${active ? ' active' : ''}`}
      aria-pressed={selected}
      aria-label={name}
      title={`${issue.fileName} — ${count} issue${count === 1 ? '' : 's'}`}
      onClick={(event) => onClick(event, issue.frameId)}
    >
      <span className="issue-thumb-media">{url ? <img className="issue-thumb-img" src={url} alt="" loading="lazy" decoding="async" onError={refresh} /> : null}</span>
      <span className="issue-thumb-name">{issue.fileName}</span>
      <span className="issue-thumb-count">{count}</span>
      {issue.status === 'ignored' ? (
        <span className="issue-thumb-status issue-thumb-status-ignored" title="Frame ignored — removed from the dataset">
          <FrameOffIcon />
        </span>
      ) : issue.status === 'not_visible' ? (
        <span className="issue-thumb-status issue-thumb-status-notvisible" title="Object marked not visible on this frame">
          <EyeOffIcon />
        </span>
      ) : reviewed ? (
        <span className="issue-thumb-check" title="Reviewed">
          ✓
        </span>
      ) : null}
    </button>
  );
}
