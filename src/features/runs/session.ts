import { checkIsStarting, isActiveRun, type JobRun } from './jobRuns.ts';

/** The share of the one bar that tracking itself fills; the quality check that follows fills the rest, up to 99. */
const TRACKING_SHARE = 90;

const newestOf = (runs: readonly JobRun[], kind: string): JobRun | undefined =>
  runs.filter((r) => r.kind === kind).sort((a, b) => b.runId.localeCompare(a.runId))[0]; // run ids sort by creation time

/**
 * What one tracking pass looks like to the person: tracking and the quality check that follows it are one piece of
 * work, so they get one bar that runs queued, tracking, checking quality, done (design contract section 7).
 *
 * The server keeps two run records (tracking, then quality); this joins them for display. While tracking runs the bar
 * fills to 90%, the check fills the rest, and it reaches 100 only when both are over. Returns `null` when the job has
 * never been tracked. The result has the shape of a run, so `RunProgress` takes it as it is.
 */
export function trackingSession(runs: readonly JobRun[], now: number = Date.now()): JobRun | null {
  const tracking = newestOf(runs, 'tracking');
  if (!tracking) return null;
  const check = newestOf(runs, 'quality');
  const checkFollows = check !== undefined && check.runId.localeCompare(tracking.runId) > 0;
  const trackingDone = tracking.state.toUpperCase() === 'COMPLETED';

  if (isActiveRun(tracking)) {
    return { ...tracking, percent: (Math.min(100, tracking.percent) * TRACKING_SHARE) / 100 };
  }
  if (trackingDone && ((checkFollows && isActiveRun(check)) || (!checkFollows && checkIsStarting(runs, now)))) {
    const inCheck = checkFollows && check ? Math.min(100, check.percent) : 0;
    return {
      ...tracking,
      state: 'RUNNING',
      stage: 'quality',
      percent: TRACKING_SHARE + (inCheck * (99 - TRACKING_SHARE)) / 100,
      etaSeconds: null,
      queuePosition: null,
      ended: false,
      cancellable: false,
    };
  }
  return { ...tracking, percent: trackingDone ? 100 : tracking.percent };
}
