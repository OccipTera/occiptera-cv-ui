import { StatusBadge } from './StatusBadge.tsx';
import type { StatusKey } from './status.ts';
import { formatEta } from '@/shared/lib/format.ts';

/** The part of a run this component reads. A run from `useJobRuns` fits, and so does the joined tracking session. */
interface RunProgressRun {
  state: string;
  stage?: string | null | undefined;
  percent: number;
  etaSeconds?: number | null | undefined;
  queuePosition?: number | null | undefined;
  startedAt?: string | null | undefined;
  ended?: boolean | undefined;
  error?: string | null | undefined;
}

interface Props {
  run: RunProgressRun;
  /** `full` on the page that owns the run; `compact` on cards and lists. */
  variant?: 'full' | 'compact';
  /** What the run is, e.g. "Tracking". Shown in the full variant above the bar. */
  title?: string;
  /** When the time left may first be shown: after this percent or this many seconds of running. */
  now?: number;
  /** What a run that has not started says instead of "Queued", e.g. "Waiting for a GPU worker". */
  queuedLabel?: string;
  /** Words for stages this page reads differently, e.g. "Downloading the picture" on the try page. */
  stageLabels?: Record<string, string>;
}

const STAGES: Record<string, string> = {
  queued: 'Queued',
  starting: 'Starting',
  downloading: 'Downloading the video',
  staging: 'Preparing frames',
  extracting: 'Preparing frames',
  preparing: 'Preparing',
  tracking: 'Tracking',
  training: 'Training',
  quality: 'Checking quality',
  checking: 'Checking quality',
  publishing: 'Saving results',
  finalizing: 'Finishing',
  converting: 'Converting',
  verifying: 'Checking predictions',
  cutting: 'Preparing frames',
  predicting: 'Predicting',
  scoring: 'Scoring',
  uploading: 'Saving',
};

const ORDINALS = ['1st', '2nd', '3rd'];
const ordinal = (n: number) => ORDINALS[n - 1] ?? `${n}th`;

/** After this much running time, or this percent, a time left is steady enough to show. */
const ETA_AFTER_PERCENT = 10;
const ETA_AFTER_SECONDS = 30;

const ENDED_LABEL: Record<string, string> = { COMPLETED: 'Done', FAILED: 'Failed', CANCELLED: 'Stopped' };

/** The one sentence about where a run is: "Queued · 2nd in line", "Tracking · 34%", "Done". */
export function runStatusText(run: RunProgressRun, queuedLabel?: string, stageLabels?: Record<string, string>): string {
  const state = run.state.toUpperCase();
  const ended = run.ended ?? ['COMPLETED', 'FAILED', 'CANCELLED'].includes(state);
  if (ended) return ENDED_LABEL[state] ?? state.toLowerCase();
  if (state === 'CANCELLING') return 'Stopping…';
  if (state === 'RETRYING' || (state === 'QUEUED' && Boolean(run.error))) return 'Waiting to retry';
  const stage = (run.stage ?? '').toLowerCase();
  const percent = Math.round(Math.max(0, Math.min(99, run.percent)));
  const waiting = state === 'QUEUED' || stage === 'queued';
  if (waiting && queuedLabel) return queuedLabel;
  if (waiting) return run.queuePosition && run.queuePosition > 0 ? `Queued · ${ordinal(run.queuePosition)} in line` : 'Queued';
  const label = stageLabels?.[stage] ?? STAGES[stage] ?? (state === 'STARTING' ? 'Starting' : 'Working');
  return run.percent > 0 ? `${label} · ${percent}%` : `${label}…`;
}

/** The badge a run wears: what it is doing now, or how it ended. */
function badgeOf(state: string, ended: boolean, run: RunProgressRun): StatusKey {
  if (ended) return state === 'COMPLETED' ? 'ready' : state === 'FAILED' ? 'failed' : 'stopped';
  const waiting = state === 'QUEUED' || state === 'RETRYING' || (run.stage ?? '').toLowerCase() === 'queued';
  return waiting ? 'queued' : 'running';
}

/** The time left, only once it can be trusted. */
export function runTimeLeft(run: RunProgressRun, now: number = Date.now()): string | null {
  if (run.etaSeconds == null || run.ended) return null;
  const started = Date.parse(run.startedAt ?? '');
  const running = Number.isFinite(started) ? (now - started) / 1000 : 0;
  if (run.percent < ETA_AFTER_PERCENT && running < ETA_AFTER_SECONDS) return null;
  return formatEta(run.etaSeconds);
}

/**
 * The one way a background run is shown: stage, percent, time left and place in the queue, on one bar.
 * A run with nothing reported yet shows its stage with no number (never a spinner next to the bar).
 */
export function RunProgress({ run, variant = 'full', title, now, queuedLabel, stageLabels }: Props) {
  const state = run.state.toUpperCase();
  const ended = run.ended ?? ['COMPLETED', 'FAILED', 'CANCELLED'].includes(state);
  const failed = state === 'FAILED';
  const value = ended ? (state === 'COMPLETED' ? 100 : Math.max(0, Math.min(100, run.percent))) : Math.max(0, Math.min(99, run.percent));
  const status = runStatusText(run, queuedLabel, stageLabels);
  const left = runTimeLeft(run, now);
  const label = title ? `${title}: ${status}` : status;
  const modifiers = `${ended && state === 'COMPLETED' ? ' job-progress--done' : ''}${failed ? ' run-progress--failed' : ''}`;

  return (
    <div className={`job-progress run-progress run-progress--${variant}${modifiers}`}>
      {variant === 'full' ? (
        <div className="run-progress-head">
          {title ? <span className="run-progress-title">{title}</span> : null}
          <StatusBadge status={badgeOf(state, ended, run)} label={status} />
        </div>
      ) : null}
      <div
        className="job-progress-track"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(value)}
        aria-label={label}
      >
        <div className="job-progress-fill" style={{ width: `${value}%` }} />
      </div>
      {variant === 'compact' ? <span className="job-progress-label">{status}</span> : null}
      {left ? <span className="job-progress-label">{left}</span> : null}
    </div>
  );
}
