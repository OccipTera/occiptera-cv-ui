import { Link } from '@tanstack/react-router';
import { CircleAlert, Upload } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CreateJobDialog } from '@/features/jobs/CreateJobDialog.tsx';
import { Button } from '@/shared/ui/Button.tsx';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog.tsx';
import { ProgressBar } from '@/shared/ui/ProgressBar.tsx';
import { timeLeftText } from './ContinueUpload.tsx';
import type { UploadEntry } from './uploadManager.ts';
import { isFileRefusal, sizeText } from './useVideoUpload.ts';
import { useUploadManager, useUploads } from './UploadManagerProvider.tsx';
import './UploadsIndicator.css';

const PANEL_NOTE = 'Keep this tab open until uploads finish. You can use the rest of the app meanwhile.';

/** The pill's look: a percent while sending, "Checking" while every running upload is being checked, "Upload failed" when one failed, "Ready" when only finished ones remain. */
type PillKind = 'uploading' | 'checking' | 'attention' | 'ready';

function pillState(entries: readonly UploadEntry[]): { kind: PillKind; percent: number } {
  if (entries.some((entry) => entry.phase === 'error')) return { kind: 'attention', percent: 100 };
  const running = entries.filter((entry) => entry.phase === 'starting' || entry.phase === 'uploading' || entry.phase === 'verifying');
  if (running.length === 0) return { kind: 'ready', percent: 100 };
  if (running.every((entry) => entry.phase === 'verifying')) return { kind: 'checking', percent: 0 };
  const sent = running.reduce((sum, entry) => sum + entry.sent, 0);
  const total = running.reduce((sum, entry) => sum + entry.total, 0);
  return { kind: 'uploading', percent: total > 0 ? Math.min(99, Math.round((sent / total) * 100)) : 0 };
}

/** The pill's 22 px ring: a track, an arc (a quarter of it, spinning, while the check has no known end), the upload arrow inside. */
function Ring({ percent, failed }: { percent: number | null; failed: boolean }) {
  const circumference = 56.55;
  const arc = percent === null ? circumference * 0.28 : (circumference * percent) / 100;
  return (
    <span className={`upl-ring${percent === null ? ' is-spinning' : ''}${failed ? ' is-failed' : ''}`}>
      <svg className="upl-ring-svg" viewBox="0 0 22 22" aria-hidden="true">
        <circle className="upl-ring-track" cx="11" cy="11" r="9" />
        <circle className="upl-ring-arc" cx="11" cy="11" r="9" strokeDasharray={`${arc.toFixed(2)} ${circumference}`} transform="rotate(-90 11 11)" />
      </svg>
      <Upload className="upl-ring-icon" aria-hidden="true" />
      {failed ? <span className="upl-dot" role="img" aria-label="An upload failed" /> : null}
    </span>
  );
}

interface RowActions {
  onCancel: (jobId: string) => void;
  onOpenAnnotate: (jobId: string) => void;
  onDismiss: (jobId: string) => void;
  onRetry: (jobId: string) => void;
  onRestart: (entry: UploadEntry) => void;
}

/** One upload in the panel: the job and the file, its progress, and the actions its phase allows. */
function Row({ entry, onCancel, onOpenAnnotate, onDismiss, onRetry, onRestart }: { entry: UploadEntry } & RowActions) {
  const refused = entry.phase === 'error' && (entry.refusedAndRemoved === true || isFileRefusal(entry.code));
  const note =
    entry.phase === 'error'
      ? entry.refusedAndRemoved
        ? 'The empty job was removed.'
        : isFileRefusal(entry.code) && entry.mayHoldVideo
          ? 'The job was kept because the video may already be stored.'
          : 'The job is kept as a draft.'
      : null;
  let body: ReactNode = null;
  let actions: ReactNode = null;
  if (entry.phase === 'starting' || entry.phase === 'uploading') {
    body = (
      <ProgressBar
        percent={(entry.sent / Math.max(1, entry.total)) * 100}
        label={`Uploading ${sizeText(entry.sent)} of ${sizeText(entry.total)}`}
        {...(entry.secondsLeft !== undefined ? { detail: timeLeftText(entry.secondsLeft) } : {})}
      />
    );
    actions = (
      <Button variant="ghost" size="sm" onClick={() => onCancel(entry.jobId)}>
        Cancel upload
      </Button>
    );
  } else if (entry.phase === 'verifying') {
    body = <ProgressBar percent={0} indeterminate label="Checking the video…" />;
  } else if (entry.phase === 'done') {
    body = <ProgressBar percent={100} done label="Video ready" />;
    actions = (
      <>
        <Button variant="ghost" size="sm" onClick={() => onDismiss(entry.jobId)}>
          Dismiss
        </Button>
        <Link to="/jobs/$jobId/annotate" params={{ jobId: entry.jobId }} className="btn btn-primary btn-sm" onClick={() => onOpenAnnotate(entry.jobId)}>
          Open in Annotate
        </Link>
      </>
    );
  } else {
    body = (
      <>
        {refused ? null : (
          <div className="run-progress--failed">
            <ProgressBar percent={(entry.sent / Math.max(1, entry.total)) * 100} label={`Stopped at ${sizeText(entry.sent)} of ${sizeText(entry.total)}`} />
          </div>
        )}
        <p className="upl-error" role="alert">
          <CircleAlert aria-hidden="true" />
          <span>{entry.message}</span>
        </p>
        {note ? <p className="upl-note">{note}</p> : null}
      </>
    );
    actions = (
      <>
        <Button variant="ghost" size="sm" onClick={() => onDismiss(entry.jobId)}>
          Dismiss
        </Button>
        {refused ? (
          <Button variant="primary" size="sm" onClick={() => onRestart(entry)}>
            Start again
          </Button>
        ) : (
          <Button variant="primary" size="sm" onClick={() => onRetry(entry.jobId)}>
            Try again
          </Button>
        )}
      </>
    );
  }
  return (
    <li className="upl-row" data-kind={refused ? 'refused' : entry.phase === 'error' ? 'failed' : entry.phase === 'done' ? 'ready' : entry.phase === 'verifying' ? 'checking' : 'uploading'}>
      <div className="upl-head">
        <span className="upl-name">{entry.jobName}</span>
        <span className="upl-meta">
          <span className="upl-file" title={entry.file.name}>
            {entry.file.name}
          </span>{' '}
          · {sizeText(entry.total)}
        </span>
      </div>
      {body}
      {actions ? <div className="upl-actions">{actions}</div> : null}
    </li>
  );
}

/**
 * The uploads pill and panel in the top bar, left of the bell: a progress ring with the percent while
 * sending, "Checking" while the server checks, "Upload failed" when one failed, and under it one row per
 * upload with its actions. It is mounted in the Topbar, so the panel keeps its open state across pages.
 */
export function UploadsIndicator() {
  const entries = useUploads();
  const manager = useUploadManager();
  const [open, setOpen] = useState(false);
  const [confirmJob, setConfirmJob] = useState<string | null>(null);
  const [restart, setRestart] = useState<UploadEntry | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  // The panel shows only while there is something to show. When the entries change, the stored state that
  // no longer matches is cleared during render (React's way of adjusting state when a value changes, so
  // the lint rule against setState in an effect is kept): the panel closes with the last entry, and a stop
  // dialog for an upload that is no longer running (finished, failed or dismissed) closes itself.
  const panelOpen = open && entries.length > 0;
  const [seenEntries, setSeenEntries] = useState(entries);
  if (seenEntries !== entries) {
    setSeenEntries(entries);
    if (entries.length === 0) setOpen(false);
    if (confirmJob !== null) {
      const entry = entries.find((candidate) => candidate.jobId === confirmJob);
      if (!entry || (entry.phase !== 'starting' && entry.phase !== 'uploading')) setConfirmJob(null);
    }
  }

  useEffect(() => {
    if (!panelOpen) return undefined;
    // A dialog opened from a row (portalled to the body) is not "outside": answering it must not close the panel.
    const inDialog = (event: Event) => event.target instanceof Element && event.target.closest('.modal-root') !== null;
    const close = (event: MouseEvent) => {
      if (!inDialog(event) && root.current && !root.current.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (!inDialog(event) && event.key === 'Escape') {
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', escape);
    };
  }, [panelOpen]);

  // Nothing to show with no entries — unless a dialog opened from the last one is still on screen.
  if (entries.length === 0 && confirmJob === null && restart === null) return null;
  const { kind, percent } = pillState(entries);
  const label = kind === 'uploading' ? `${percent}%` : kind === 'checking' ? 'Checking' : kind === 'attention' ? 'Upload failed' : 'Ready';
  const aria =
    kind === 'uploading' ? `Uploads: ${percent}% sent` : kind === 'checking' ? 'Uploads: checking the video' : kind === 'attention' ? 'Uploads: one failed' : 'Uploads: ready';

  return (
    <>
      {entries.length > 0 ? (
        <div className="uploads-center" ref={root}>
          <button
            type="button"
            className="topbar-pill uploads-trigger"
            ref={trigger}
            aria-label={aria}
            aria-haspopup="true"
            aria-expanded={panelOpen}
            onClick={() => setOpen((value) => !value)}
          >
            <Ring percent={kind === 'uploading' ? percent : kind === 'checking' ? null : 100} failed={kind === 'attention'} />
            <span className="upl-label">{label}</span>
          </button>
          {panelOpen ? (
            <div className="uploads-panel" role="region" aria-label="Your uploads">
              <div className="uploads-head">
                <h2>Uploads</h2>
              </div>
              <ul className="uploads-list">
                {[...entries]
                  .reverse()
                  .map((entry) => (
                    <Row
                      key={entry.jobId}
                      entry={entry}
                      onCancel={(jobId) => setConfirmJob(jobId)}
                      onOpenAnnotate={(jobId) => {
                        setOpen(false);
                        manager.dismiss(jobId);
                      }}
                      onDismiss={(jobId) => manager.dismiss(jobId)}
                      onRetry={(jobId) => {
                        void manager.retry(jobId);
                      }}
                      onRestart={(refusedEntry) => {
                        // The refused entry is gone the moment the person asks to start again: the dialog makes the new job.
                        manager.dismiss(refusedEntry.jobId);
                        setRestart(refusedEntry);
                      }}
                    />
                  ))}
              </ul>
              <p className="uploads-foot">{PANEL_NOTE}</p>
            </div>
          ) : null}
        </div>
      ) : null}
      {confirmJob !== null ? (
        <ConfirmDialog
          title="Stop this upload?"
          cancelLabel="Keep uploading"
          confirmLabel="Stop upload"
          danger
          onConfirm={() => {
            manager.cancel(confirmJob);
            setConfirmJob(null);
          }}
          onCancel={() => setConfirmJob(null)}
        >
          <p>The job stays in your jobs list as a draft; open it to add the video.</p>
        </ConfirmDialog>
      ) : null}
      {restart !== null ? <CreateJobDialog onClose={() => setRestart(null)} initialName={restart.jobName} initialLabels={restart.labels} /> : null}
    </>
  );
}