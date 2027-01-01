import { useInfiniteQuery, useMutation } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { CircleAlert, CircleCheck, Download, ExternalLink, RotateCw, Square } from 'lucide-react';
import { useApi } from '@/app/services.tsx';
import { activityLabel } from '@/features/jobs/activity.ts';
import { QueryFailed, RunNameCell } from '@/features/jobs/RunsCard.tsx';
import { runsOnText, useCancelRun, type HomeRun } from '@/features/jobs/homeRuns.ts';
import { runAgainLink, runLink } from '@/features/jobs/runLinks.ts';
import { openLink } from '@/features/published/queries.ts';
import { relativeTime } from '@/shared/lib/format.ts';
import { Button } from '@/shared/ui/Button.tsx';
import { EmptyState } from '@/shared/ui/EmptyState.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { Tooltip } from '@/shared/ui/Tooltip.tsx';
import type { Api } from '@/shared/api/client.ts';
import '@/shared/ui/Table.css';
import { EMPTY_FILTERS, filtersActive, runsListOptions, type RunsFilters } from './runsList.ts';
import './runs.css';

/** The kinds whose result is a ready dataset or model: "Ready", the rest "Result ready". */
const READY_KINDS = new Set(['tracking', 'quality', 'reanchor', 'export', 'model-export']);

/** The kinds the app can stop itself (homeRuns.ts makes the call). */
const STOPPABLE = new Set(['tracking', 'training', 'evaluation']);

/** The next brief's tick boxes: typed now, unused until then. */
export interface RunsSelection {
  selected: readonly string[];
  onToggle: (runId: string) => void;
}

export interface RunsTableProps {
  api: Api;
  /** When given, only this dataset's runs are listed, and the Dataset filter and column are hidden. */
  datasetId?: string;
  /** The next brief's tick boxes; unused until then. */
  selection?: RunsSelection;
  /** The filters the page reads from the address. */
  filters?: RunsFilters;
  /** Clears the filters; shown on the "no runs match" empty state. */
  onClearFilters?: () => void;
}

/** A finished export's file: the API hands back a short-lived url, and the anchor download saves it. */
function useDownloadExport() {
  const api = useApi();
  return useMutation({
    mutationFn: async (ids: { datasetId: string; exportId: string }) => {
      const { data } = await api.GET('/api/v1/datasets/{dataset_id}/exports/{export_id}/download', {
        params: { path: { dataset_id: ids.datasetId, export_id: ids.exportId }, query: { redirect: false } },
        parseAs: 'json',
      });
      const url = (data as { url?: string } | undefined)?.url;
      if (!url) throw new Error('No download link came back.');
      return url;
    },
    onSuccess: openLink,
  });
}

/** The progress of a running row: what it has done in words, the percent, and the bar. A queued run says it is waiting. */
function ProgressCell({ run }: { run: HomeRun }) {
  if (run.state.toUpperCase() === 'QUEUED') {
    const ahead = run.queuePosition != null && run.queuePosition > 1;
    return <span className="muted">{ahead ? `Waiting, ${run.queuePosition} ahead` : 'Waiting, next in line'}</span>;
  }
  let label = '';
  if (run.currentFrame != null && run.totalFrames != null) label = `${run.currentFrame} of ${run.totalFrames} frames`;
  const percent = Math.min(100, Math.max(0, Math.round(run.percent)));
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

/** The result of a finished row: text and an icon, never colour alone; the failed one keeps its error in the title. */
function ResultCell({ run }: { run: HomeRun }) {
  const state = run.state.toUpperCase();
  if (!run.ended) return <ProgressCell run={run} />;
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

/** The Open button of a row: its accessible name says the kind, its tooltip is the one word. */
function OpenButton({ run }: { run: HomeRun }) {
  const target = runLink(run);
  return (
    <Tooltip content="Open">
      <Link to={target.to} params={target.params} search={target.search} className="icon-btn icon-btn-sm" aria-label={`Open ${activityLabel(run.kind)}`}>
        <ExternalLink />
      </Link>
    </Tooltip>
  );
}

/**
 * One table of every run: the filters live in the address and the list reads them; live updates come from the
 * `activity.changed` event (the query key starts with `['activity', 'runs']`), and paging is the cursor the API sends.
 */
export function RunsTable({ api, datasetId, filters, onClearFilters }: RunsTableProps) {
  const effective: RunsFilters = { ...(filters ?? EMPTY_FILTERS), dataset: datasetId ?? filters?.dataset ?? '' };
  const query = useInfiniteQuery(runsListOptions(api, effective));
  const cancel = useCancelRun();
  const download = useDownloadExport();
  const rows = query.data?.pages.flatMap((page) => page.items) ?? [];

  if (query.isPending) return <Skeleton shape="lines" count={6} label="Loading the runs" />;
  if (query.isError) return <QueryFailed text="The runs could not be loaded." onRetry={() => void query.refetch()} />;

  if (rows.length === 0) {
    return filtersActive(effective) ? (
      <div className="runs-empty">
        <p>No runs match these filters</p>
        {onClearFilters ? <Button onClick={onClearFilters}>Clear filters</Button> : null}
      </div>
    ) : (
      <EmptyState>
        No runs yet. Start <Link to="/jobs">tracking from a job</Link>, or <Link to="/datasets">train a model from a dataset</Link>.
      </EmptyState>
    );
  }

  return (
    <>
      <div className="home-scr runs-scr">
        <table className={`dt runs-table${datasetId ? ' runs-table--no-dataset' : ''}`} aria-label="Runs">
          <thead>
            <tr>
              <th scope="col">Run</th>
              {datasetId ? null : <th scope="col">Dataset</th>}
              <th scope="col">Result</th>
              <th scope="col">Started</th>
              <th scope="col">Runs on</th>
              <th scope="col">
                <span className="visually-hidden">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((run) => {
              const where = runsOnText(run.placement);
              const stoppable = run.cancellable && STOPPABLE.has(run.kind);
              const busy = cancel.isPending && cancel.variables?.runId === run.runId;
              const downloadable = run.kind === 'export' && run.ended && run.exportId != null && run.datasetId != null;
              const again = runAgainLink(run);
              return (
                <tr key={`${run.kind}:${run.runId}`}>
                  <th scope="row">
                    <RunNameCell run={run} />
                  </th>
                  {datasetId ? null : (
                    <td>
                      {run.datasetId ? (
                        <Link to="/datasets/$datasetId" params={{ datasetId: run.datasetId }}>
                          {[run.datasetName, run.versionName].filter(Boolean).join(' ')}
                        </Link>
                      ) : (
                        <span className="muted">-</span>
                      )}
                    </td>
                  )}
                  <td>
                    <ResultCell run={run} />
                  </td>
                  <td>{relativeTime(run.startedAt ?? run.queuedAt)}</td>
                  <td>
                    <span className="home-ellipsis" title={where.title}>
                      {where.text}
                    </span>
                  </td>
                  <td className="home-actions-col">
                    <span className="home-actions">
                      {stoppable ? (
                        <Tooltip content="Stop">
                          <button type="button" className="icon-btn icon-btn-sm icon-btn-danger" aria-label={`Stop ${activityLabel(run.kind)}`} disabled={busy} onClick={() => cancel.mutate(run)}>
                            <Square />
                          </button>
                        </Tooltip>
                      ) : null}
                      {downloadable ? (
                        <Tooltip content="Download">
                          <button
                            type="button"
                            className="icon-btn icon-btn-sm"
                            aria-label="Download export"
                            disabled={download.isPending && download.variables?.exportId === run.exportId}
                            onClick={() => download.mutate({ datasetId: run.datasetId ?? '', exportId: run.exportId ?? '' })}
                          >
                            <Download />
                          </button>
                        </Tooltip>
                      ) : null}
                      {again ? (
                        <Tooltip content="Run again">
                          <Link to={again.to} params={again.params} search={again.search} className="icon-btn icon-btn-sm" aria-label={`Run ${activityLabel(run.kind)} again`}>
                            <RotateCw />
                          </Link>
                        </Tooltip>
                      ) : null}
                      <OpenButton run={run} />
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="runs-shown">Showing {rows.length} runs.</p>
      {query.hasNextPage ? (
        <div className="runs-more">
          <Button onClick={() => void query.fetchNextPage()}>Show more</Button>
        </div>
      ) : null}
    </>
  );
}