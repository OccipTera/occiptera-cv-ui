import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Activity, BrainCircuit, CircleAlert, CircleCheck, Download, ExternalLink, Gauge, Play, Route, ScanSearch, Square, Upload, type LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Api } from '@/shared/api/client.ts';
import type { components } from '@/shared/api/schema';
import { activityCenterOptions, type ActivityEntry } from '@/features/activity/queries.ts';
import { activityLabel } from './activity.ts';
import { formatDuration, relativeTime } from '@/shared/lib/format.ts';
import { Button } from '@/shared/ui/Button.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { Tooltip } from '@/shared/ui/Tooltip.tsx';
import '@/shared/ui/Table.css';
import { runLink } from './runLinks.ts';
import { recentRunsOptions, runKindLine, runName, runsOnText, useCancelRun, type HomeRun } from './homeRuns.ts';

/** The icon square of each kind of run. An unknown kind gets the plain activity icon. */
const KIND_ICONS: Record<string, LucideIcon> = {
  tracking: ScanSearch,
  training: BrainCircuit,
  quality: Gauge,
  reanchor: Route,
  export: Download,
  'model-export': Download,
  evaluation: Gauge,
  prediction: Play,
  publish: Upload,
};

/** The kinds whose result is a ready dataset or model: "Ready", the rest "Result ready". */
const READY_KINDS = new Set(['tracking', 'quality', 'reanchor', 'export', 'model-export']);

/** The kinds the app can stop itself, with the endpoint of each (homeRuns.ts makes the call). */
const STOPPABLE = new Set(['tracking', 'training', 'evaluation']);

/** A query that failed: a short line and a Retry, the same shape Continue working uses. */
export function QueryFailed({ text, onRetry }: { text: string; onRetry: () => void }) {
  return (
    <div role="alert" className="home-empty">
      <p>{text}</p>
      <Button onClick={onRetry}>Retry</Button>
    </div>
  );
}

/** The name cell of a run row: the kind's icon square, the bold name, the muted kind line; the whole cell is the link to the run. */
export function RunNameCell({ run }: { run: HomeRun | ActivityEntry }) {
  const target = runLink(run);
  const Icon = KIND_ICONS[run.kind] ?? Activity;
  return (
    <Link to={target.to} params={target.params} search={target.search} className="home-run-link">
      <span className="home-kind-icon">
        <Icon aria-hidden="true" />
      </span>
      <span className="home-run-name">
        <span className="home-run-strong">{runName(run)}</span>
        <span className="home-row-sub">{runKindLine(run)}</span>
      </span>
    </Link>
  );
}

/** The Open button of a row: its accessible name says the kind, its tooltip is the one word. */
function OpenButton({ run }: { run: HomeRun | ActivityEntry }) {
  const target = runLink(run);
  return (
    <Tooltip content="Open">
      <Link to={target.to} params={target.params} search={target.search} className="icon-btn icon-btn-sm" aria-label={`Open ${activityLabel(run.kind)}`}>
        <ExternalLink />
      </Link>
    </Tooltip>
  );
}

/** The progress of a running row: what it has done in words, the percent, and the bar. A queued run says it is waiting. */
function ProgressCell({ entry }: { entry: ActivityEntry }) {
  if (entry.state?.toUpperCase() === 'QUEUED') {
    const ahead = entry.queuePosition != null && entry.queuePosition > 1;
    return <span className="muted">{ahead ? `Waiting, ${entry.queuePosition} ahead` : 'Waiting, next in line'}</span>;
  }
  let label = '';
  if (entry.kind === 'tracking' && entry.currentFrame != null && entry.totalFrames != null) label = `${entry.currentFrame} of ${entry.totalFrames} frames`;
  if (entry.kind === 'training' && entry.epoch != null && entry.totalEpochs != null) label = `Epoch ${entry.epoch} of ${entry.totalEpochs}`;
  const percent = Math.min(100, Math.max(0, Math.round(entry.percent)));
  return (
    <span className="home-progress">
      <span className="home-progress-line">
        <span className="home-ellipsis">{label}</span>
        <strong>{percent}%</strong>
      </span>
      <span className="home-bar-track" aria-hidden="true">
        <i style={{ width: `${percent}%` }} />
      </span>
    </span>
  );
}

/** How long a running row has been going, ticking from the client's clock; "–" when the start is unknown. */
function elapsedText(entry: ActivityEntry, now: number): string {
  if (!entry.startedAt) return '–';
  const at = Date.parse(entry.startedAt);
  if (Number.isNaN(at)) return '–';
  return formatDuration((now - at) / 1000);
}

/** The result of a finished row: text and an icon, never colour alone. */
function ResultCell({ run }: { run: HomeRun }) {
  const state = run.state.toUpperCase();
  if (state === 'COMPLETED') {
    const score = run.score != null && run.scoreName ? ` · ${run.scoreName} ${run.score.toFixed(2)}` : '';
    return (
      <span className="home-result ok">
        <CircleCheck aria-hidden="true" />
        {READY_KINDS.has(run.kind) ? 'Ready' : 'Result ready'}
        {score}
      </span>
    );
  }
  if (state === 'FAILED') {
    return (
      <span className="home-result bad" title={run.error ?? undefined}>
        <CircleAlert aria-hidden="true" />
        Failed{run.error ? `: ${run.error}` : ''}
      </span>
    );
  }
  return <span className="home-result">Stopped</span>;
}

/**
 * The Runs card of Home: the running work in a table (Run, Progress, Elapsed, Runs on, Open and Stop),
 * and the recent finished runs in another (Run, Result, Finished, Runs on, Open). With nothing running the
 * card opens on Recent; after that only a click moves it.
 */
export function RunsCard({ api }: { api: Api }) {
  const activity = useQuery(activityCenterOptions(api));
  const recent = useQuery(recentRunsOptions(api));
  // The body remounts once, when the first answer lands: its lazy state then locks the tab the card opens
  // on, so a run starting later does not move it.
  return <RunsBody key={activity.isPending ? 'pending' : 'settled'} activity={activity} recent={recent} />;
}

function RunsBody({ activity, recent }: { activity: UseQueryResult<components['schemas']['ActivityList']>; recent: UseQueryResult<HomeRun[]> }) {
  const cancel = useCancelRun();
  const running = activity.data?.items ?? [];
  // The tab the card opens on, locked when this body mounts (once the first answer has landed); only a click moves it after.
  const [tab, setTab] = useState<'running' | 'recent'>(() => (running.length > 0 ? 'running' : 'recent'));

  // The elapsed clock ticks on the client only while something is running.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (running.length === 0) return undefined;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [running.length]);

  const rows = recent.data ?? [];
  return (
    <section className="box" aria-label="Runs">
      <div className="box-head">
        <h2 className="box-title">Runs</h2>
        <span className="home-tabs">
          <button type="button" className="home-tab" aria-pressed={tab === 'running'} onClick={() => setTab('running')}>
            Running {running.length}
          </button>
          <button type="button" className="home-tab" aria-pressed={tab === 'recent'} onClick={() => setTab('recent')}>
            Recent
          </button>
          <Link to="/runs" className="box-link">
            All runs
          </Link>
        </span>
      </div>
      {tab === 'running' ? (
        activity.isPending ? (
          <Skeleton shape="lines" count={3} label="Loading the running runs" />
        ) : activity.isError ? (
          <QueryFailed text="Running work could not be loaded." onRetry={() => void activity.refetch()} />
        ) : running.length === 0 ? (
          <p className="box-empty">Nothing is running. Start tracking from a job, or train a model from a dataset.</p>
        ) : (
          <div className="home-scr">
            <table className="dt home-run-table">
              <thead>
                <tr>
                  <th scope="col">Run</th>
                  <th scope="col">Progress</th>
                  <th scope="col">Elapsed</th>
                  <th scope="col">Runs on</th>
                  <th scope="col" className="home-actions-col" />
                </tr>
              </thead>
              <tbody>
                {running.map((entry) => {
                  const where = runsOnText(entry.placement);
                  const stoppable = entry.cancellable && STOPPABLE.has(entry.kind);
                  const busy = cancel.isPending && cancel.variables?.runId === entry.runId;
                  return (
                    <tr key={`${entry.kind}:${entry.runId}`}>
                      <th scope="row">
                        <RunNameCell run={entry} />
                      </th>
                      <td>
                        <ProgressCell entry={entry} />
                      </td>
                      <td className="num">{entry.state?.toUpperCase() === 'QUEUED' ? '–' : elapsedText(entry, now)}</td>
                      <td>
                        <span className="home-ellipsis" title={where.title}>
                          {where.text}
                        </span>
                      </td>
                      <td className="home-actions-col">
                        <span className="home-actions">
                          <OpenButton run={entry} />
                          {stoppable ? (
                            <Tooltip content="Stop">
                              <button type="button" className="icon-btn icon-btn-sm icon-btn-danger" aria-label={`Stop ${activityLabel(entry.kind)}`} disabled={busy} onClick={() => cancel.mutate(entry)}>
                                <Square />
                              </button>
                            </Tooltip>
                          ) : null}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )
      ) : recent.isPending ? (
        <Skeleton shape="lines" count={3} label="Loading the recent runs" />
      ) : recent.isError ? (
        <QueryFailed text="Recent runs could not be loaded." onRetry={() => void recent.refetch()} />
      ) : rows.length === 0 ? (
        <p className="box-empty">No finished runs yet.</p>
      ) : (
        <div className="home-scr">
          <table className="dt home-run-table">
            <thead>
              <tr>
                <th scope="col">Run</th>
                <th scope="col">Result</th>
                <th scope="col">Finished</th>
                <th scope="col">Runs on</th>
                <th scope="col" className="home-actions-col" />
              </tr>
            </thead>
            <tbody>
              {rows.map((run) => {
                const where = runsOnText(run.placement);
                return (
                  <tr key={run.runId}>
                    <th scope="row">
                      <RunNameCell run={run} />
                    </th>
                    <td>
                      <ResultCell run={run} />
                    </td>
                    <td className="num">{relativeTime(run.finishedAt)}</td>
                    <td>
                      <span className="home-ellipsis" title={where.title}>
                        {where.text}
                      </span>
                    </td>
                    <td className="home-actions-col">
                      <OpenButton run={run} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
