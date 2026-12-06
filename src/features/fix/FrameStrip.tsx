import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState, type MouseEvent, type WheelEvent } from 'react';
import { useApi } from '@/app/services.tsx';
import { BLANK, useThumbnail } from '@/features/review/pictureCache.ts';
import { reviewFixFrameOptions } from '@/features/review/queries.ts';
import { frameNumber, type Issue } from './issues.ts';

interface Props {
  jobId: string;
  issues: Issue[];
  /** Every frame picked (Ctrl or Shift click picks several). */
  selected: readonly string[];
  /** The one frame being edited, when exactly one is picked. */
  active: string | null;
  onPick: (frameId: string, mode: 'single' | 'toggle' | 'range') => void;
  /** More frames exist beyond the ones shown. */
  hasMore?: boolean;
  /** The next page is on its way. */
  loadingMore?: boolean;
  /** The end of the strip came into view (or the scroll reached it): bring the next page in. */
  onEnd?: () => void;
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
export function FrameStrip({ jobId, issues, selected, active, onPick, hasMore, loadingMore, onEnd }: Props) {
  const row = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);

  // The next page comes in on its own when the end of the strip is reached.
  useEffect(() => {
    const strip = row.current;
    if (!strip || !hasMore || loadingMore || !onEnd) return;
    const nearEnd = () => {
      if (strip.scrollHeight > strip.clientHeight) return strip.scrollHeight - strip.scrollTop - strip.clientHeight < 200;
      return strip.scrollWidth - strip.scrollLeft - strip.clientWidth < 200;
    };
    if (typeof IntersectionObserver === 'undefined') {
      const onScroll = () => {
        if (nearEnd()) onEnd();
      };
      strip.addEventListener('scroll', onScroll);
      return () => strip.removeEventListener('scroll', onScroll);
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) onEnd();
      },
      { root: strip },
    );
    if (end.current) observer.observe(end.current);
    return () => observer.disconnect();
  }, [hasMore, loadingMore, onEnd]);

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
      {hasMore ? (loadingMore ? (
        <div className="issue-strip-loading" role="status">
          Loading more frames…
        </div>
      ) : (
        <div ref={end} className="issue-strip-end" aria-hidden="true" />
      )) : null}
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
  const count = issue.errors.length + issue.warnings.length;
  const reviewed = issue.status !== 'pending';
  const number = frameNumber(issue.frameId);
  const statusLabel = STATUS_LABELS[issue.status];
  const name = statusLabel ? `Frame ${number}, ${statusLabel}` : `Frame ${number}`;
  // A small copy of the frame's picture (the versioned link the editor uses too), made only while the thumbnail is near
  // the viewport: the ref is watched by an effect (never read during render), and the blank pixel keeps the layout.
  const ref = useRef<HTMLImageElement>(null);
  const [near, setNear] = useState(typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const element = ref.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      (entries) => {
        // The last entry is where the thumbnail is now.
        const latest = entries.at(-1);
        if (latest) setNear(latest.isIntersecting);
      },
      { rootMargin: '300px' },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const api = useApi();
  const data = useQuery({ ...reviewFixFrameOptions(api, jobId, number), enabled: near });
  const source = data.data?.imageUrl || undefined;
  const picture = useThumbnail(near ? source : null);
  return (
    <button
      type="button"
      className={`issue-thumb${reviewed ? ' reviewed' : ''}${selected && !active ? ' selected' : ''}${active ? ' active' : ''}`}
      aria-pressed={selected}
      aria-label={name}
      title={`${issue.fileName} — ${count} issue${count === 1 ? '' : 's'}`}
      onClick={(event) => onClick(event, issue.frameId)}
    >
      <span className="issue-thumb-media"><img ref={ref} className="issue-thumb-img" src={picture ?? BLANK} data-source={source} alt="" decoding="async" /></span>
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
