import { useRef, type MouseEvent, type WheelEvent } from 'react';
import { useDatasetImage } from '@/features/dataset/useDatasetImage.ts';
import { Badge, type Tone } from '@/shared/ui/Badge.tsx';
import { frameNumber, type Issue } from './issues.ts';
import styles from './FrameStrip.module.css';

const TONES: Record<string, Tone> = { pending: 'warn', accepted: 'success', reannotated: 'success', ignored: 'neutral', not_visible: 'neutral' };
const LABELS: Record<string, string> = {
  pending: 'To check',
  accepted: 'Accepted',
  reannotated: 'Re-anchored',
  ignored: 'Ignored',
  not_visible: 'Not visible',
};

interface Props {
  jobId: string;
  issues: Issue[];
  selected: readonly string[];
  onPick: (frameId: string, mode: 'single' | 'toggle' | 'range') => void;
}

/**
 * The flagged frames as a row of thumbnails. The mouse wheel scrolls the row sideways (the old
 * strip ignored it). Click picks a frame, Ctrl+click adds or removes one, Shift+click picks a range.
 */
export function FrameStrip({ jobId, issues, selected, onPick }: Props) {
  const row = useRef<HTMLUListElement>(null);

  function onWheel(event: WheelEvent) {
    if (!row.current || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
    row.current.scrollLeft += event.deltaY;
  }

  function onClick(event: MouseEvent, frameId: string) {
    onPick(frameId, event.shiftKey ? 'range' : event.ctrlKey || event.metaKey ? 'toggle' : 'single');
  }

  return (
    <ul ref={row} className={styles.row} aria-label="Flagged frames" onWheel={onWheel}>
      {issues.map((issue) => (
        <Thumb key={issue.frameId} jobId={jobId} issue={issue} selected={selected.includes(issue.frameId)} onClick={onClick} />
      ))}
    </ul>
  );
}

function Thumb({ jobId, issue, selected, onClick }: { jobId: string; issue: Issue; selected: boolean; onClick: (e: MouseEvent, id: string) => void }) {
  const { url, refresh } = useDatasetImage(jobId, `previews/${issue.frameId}.jpg`);
  return (
    <li className={selected ? styles.selected : undefined}>
      <button type="button" aria-pressed={selected} aria-label={`Frame ${frameNumber(issue.frameId)}`} onClick={(event) => onClick(event, issue.frameId)}>
        <span className={styles.image}>
          {url ? <img src={url} alt="" loading="lazy" onError={refresh} /> : <span aria-hidden="true">…</span>}
        </span>
        <span className={styles.caption}>
          <span>Frame {frameNumber(issue.frameId)}</span>
          <Badge tone={TONES[issue.status] ?? 'neutral'}>{LABELS[issue.status] ?? issue.status}</Badge>
        </span>
      </button>
    </li>
  );
}
