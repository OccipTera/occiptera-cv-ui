import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { Activity, Boxes, CircleAlert, CircleCheck, Clapperboard, Database, Layers, ScanEye, Shapes } from 'lucide-react';
import { useApi } from '@/app/services.tsx';
import { groupActivity } from '@/features/activity/model.ts';
import { activityCenterOptions } from '@/features/activity/queries.ts';
import { libraryDatasetsOptions, libraryModelsOptions } from '@/features/library/queries.ts';
import { readLastStep } from '@/features/workspace/lastStep.ts';
import { jobDisplayName, relativeTime } from '@/shared/lib/format.ts';
import { AuthedImage } from '@/shared/ui/AuthedImage.tsx';
import { EmptyState } from '@/shared/ui/EmptyState.tsx';
import { PageHeader } from '@/shared/ui/PageHeader.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { StatusBadge } from '@/shared/ui/StatusBadge.tsx';
import '@/shared/ui/Table.css';
import { activityLabel } from './activity.ts';
import { cardStatus } from './JobCard.tsx';
import { DEFAULT_FILTERS, jobsListOptions } from './queries.ts';
import './HomePage.css';

const STEP_WORDS: Record<string, string> = { annotate: 'Annotate', track: 'Track', review: 'Review', publish: 'Publish', fix: 'Review' };

function map50(metrics: Record<string, unknown> | null | undefined): number | null {
  const value = metrics?.map50 ?? metrics?.['metrics/mAP50(B)'];
  return typeof value === 'number' ? value : null;
}

/**
 * Overview: the figures that say how the work stands, the jobs worked on last (the first one is where to pick up), what is running and
 * what ended while you were away, and the newest datasets and models.
 */
export function HomePage() {
  const api = useApi();
  const navigate = useNavigate();
  const jobsQuery = useInfiniteQuery(jobsListOptions(api, DEFAULT_FILTERS, 8));
  const firstPage = jobsQuery.data?.pages[0];
  const jobs = firstPage?.items ?? [];
  const stats = firstPage?.stats;
  const activity = useQuery(activityCenterOptions(api)).data;
  const groups = activity ? groupActivity(activity) : null;
  const datasets = useQuery(libraryDatasetsOptions(api)).data ?? [];
  const models = useQuery(libraryModelsOptions(api)).data ?? [];
  const best = models.map((m) => map50(m.finalMetrics)).filter((v): v is number => v !== null);

  if (jobsQuery.isPending) return <Skeleton shape="lines" count={8} label="Loading overview" />;

  if (jobs.length === 0) {
    return (
      <div className="home">
        <PageHeader title="Overview" />
        <EmptyState icon={<Clapperboard />}>
          No jobs yet. Choose <strong>New job</strong> in the sidebar to upload a video, mark each object once, and let SAM 2 follow it through the video.
        </EmptyState>
      </div>
    );
  }

  return (
    <div className="home">
      <PageHeader title="Overview" />

      <div className="kpis" role="list" aria-label="Figures">
        <div className="kpi" role="listitem">
          <span className="kpi-label">
            <Clapperboard aria-hidden="true" /> Jobs
          </span>
          <span className="kpi-value">{stats?.jobs ?? firstPage?.total ?? jobs.length}</span>
        </div>
        <div className="kpi" role="listitem">
          <span className="kpi-label">
            <Activity aria-hidden="true" /> Running now
          </span>
          <span className="kpi-value">{groups?.running.length ?? 0}</span>
        </div>
        <div className="kpi" role="listitem">
          <span className="kpi-label">
            <Shapes aria-hidden="true" /> Objects labelled
          </span>
          <span className="kpi-value">{stats?.objectsLabeled ?? 0}</span>
        </div>
        <div className="kpi" role="listitem">
          <span className="kpi-label">
            <ScanEye aria-hidden="true" /> Frames reviewed
          </span>
          <span className="kpi-value">{stats?.framesReviewed ?? 0}</span>
        </div>
        <div className="kpi" role="listitem">
          <span className="kpi-label">
            <Database aria-hidden="true" /> Datasets
          </span>
          <span className="kpi-value">{datasets.length}</span>
        </div>
        <div className="kpi" role="listitem">
          <span className="kpi-label">
            <Boxes aria-hidden="true" /> Models
          </span>
          <span className="kpi-value">{models.length}</span>
          {best.length ? <span className="kpi-note">best mAP50 {Math.max(...best).toFixed(2)}</span> : null}
        </div>
      </div>

      <div className="home-grid">
        <section className="box" aria-label="Recent jobs">
          <div className="box-head">
            <h2 className="box-title">
              <Clapperboard aria-hidden="true" /> Recent jobs
            </h2>
            <Link to="/jobs" search={{ status: 'all', q: '' }} className="box-link">
              All jobs
            </Link>
          </div>
          <div className="dt-wrap">
            <table className="dt">
              <thead>
                <tr>
                  <th>Job</th>
                  <th>Status</th>
                  <th>Where you left it</th>
                  <th className="num">Objects</th>
                  <th className="num">Updated</th>
                </tr>
              </thead>
              <tbody>
                {jobs.map((card) => {
                  const name = jobDisplayName(card);
                  const { status } = cardStatus(card);
                  const step = readLastStep(card.jobId);
                  return (
                    <tr key={card.jobId} className="clickable" onClick={() => void navigate({ to: '/jobs/$jobId', params: { jobId: card.jobId } })}>
                      <td>
                        <div className="dt-name">
                          {card.thumbnailUrl ? <AuthedImage className="dt-thumb" src={card.thumbnailUrl} alt="" onFail={() => undefined} /> : <span className="dt-thumb"><Clapperboard aria-hidden="true" /></span>}
                          <span>
                            <Link to="/jobs/$jobId" params={{ jobId: card.jobId }} onClick={(event) => event.stopPropagation()}>
                              {name}
                            </Link>
                            <span className="mono">#{card.jobId}</span>
                          </span>
                        </div>
                      </td>
                      <td>
                        <StatusBadge status={status.key} label={status.label} />
                      </td>
                      <td className="muted">{step ? STEP_WORDS[step] : '—'}</td>
                      <td className="num">{card.objectsCount}</td>
                      <td className="num muted">{relativeTime(card.lastAccessedAt ?? card.createdAt)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <div className="home-side">
          <section className="box" aria-label="Running now">
            <div className="box-head">
              <h2 className="box-title">
                <Activity aria-hidden="true" /> Running now
              </h2>
              <span className="box-count">{groups?.running.length ?? 0}</span>
            </div>
            {groups && groups.running.length > 0 ? (
              <ul className="home-list box-body">
                {groups.running.map((entry) => (
                  <li key={`${entry.kind}:${entry.runId}`}>
                    <div className="home-row">
                      <span className="home-strong">{entry.jobName ?? entry.jobId}</span>
                      <span className="muted">{activityLabel(entry.kind)}</span>
                      <span className="home-right mono">{Math.round(Math.min(99, entry.percent))}%</span>
                    </div>
                    <div className="jc-bar" aria-hidden="true">
                      <i style={{ width: `${Math.min(99, entry.percent)}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="box-empty">Nothing is running.</p>
            )}
            {groups && groups.away.length > 0 ? (
              <>
                <div className="box-head home-subhead">
                  <h3 className="box-title">Finished while you were away</h3>
                </div>
                <ul className="home-list box-body">
                  {groups.away.slice(0, 5).map((entry) => (
                    <li key={`${entry.kind}:${entry.runId}`} className="home-row">
                      {entry.state === 'FAILED' ? <CircleAlert className="home-icon bad" aria-label="Failed" /> : <CircleCheck className="home-icon ok" aria-label="Done" />}
                      <span className="home-ellipsis">
                        {activityLabel(entry.kind)} · {entry.jobName ?? entry.jobId}
                        {entry.error ? <span className="muted"> · {entry.error}</span> : null}
                      </span>
                      <span className="home-right muted">{relativeTime(entry.finishedAt)}</span>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </section>

          <section className="box" aria-label="Latest models">
            <div className="box-head">
              <h2 className="box-title">
                <Boxes aria-hidden="true" /> Latest models
              </h2>
              <Link to="/models" className="box-link">
                All models
              </Link>
            </div>
            {models.length === 0 ? (
              <p className="box-empty">Train a model from a dataset to see it here.</p>
            ) : (
              <table className="dt">
                <tbody>
                  {models.slice(0, 4).map((model) => {
                    const score = map50(model.finalMetrics);
                    return (
                      <tr key={model.runId}>
                        <td>
                          <Link to="/models/$runId" params={{ runId: model.runId }} className="dt-strong">
                            {model.modelId ?? model.runId}
                          </Link>
                          <div className="muted home-small">
                            {model.datasetName} {model.versionName}
                          </div>
                        </td>
                        <td className="num" style={{ width: 130 }}>
                          <div className="dt-bar">
                            <span className="dt-bar-track">
                              <i style={{ width: `${(score ?? 0) * 100}%` }} />
                            </span>
                            <span className="mono">{score === null ? '–' : score.toFixed(2)}</span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </section>

          <section className="box" aria-label="Latest datasets">
            <div className="box-head">
              <h2 className="box-title">
                <Layers aria-hidden="true" /> Latest datasets
              </h2>
              <Link to="/datasets" className="box-link">
                All datasets
              </Link>
            </div>
            {datasets.length === 0 ? (
              <p className="box-empty">Publish a job to make your first dataset.</p>
            ) : (
              <table className="dt">
                <tbody>
                  {datasets.slice(0, 4).map((dataset) => (
                    <tr key={dataset.datasetId}>
                      <td>
                        <Link to="/datasets/$datasetId" params={{ datasetId: dataset.datasetId }} className="dt-strong">
                          {dataset.name}
                        </Link>
                        <div className="muted home-small">
                          {dataset.newestVersion?.name ?? ''} · {Object.keys(dataset.classCounts ?? {}).length} classes
                        </div>
                      </td>
                      <td className="num mono">{dataset.frameCount} frames</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
