import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Activity, ArrowRight, Boxes, CircleAlert, CircleCheck, Clapperboard, ExternalLink, Layers, Plus, ScanEye, Shapes, Upload } from 'lucide-react';
import { useState, type DragEvent } from 'react';
import { useApi } from '@/app/services.tsx';
import { activityCenterOptions, type ActivityEntry } from '@/features/activity/queries.ts';
import { useNotifications } from '@/features/notifications/queries.ts';
import { libraryDatasetsOptions, libraryModelsOptions } from '@/features/library/queries.ts';
import { relativeTime } from '@/shared/lib/format.ts';
import { Button } from '@/shared/ui/Button.tsx';
import { Tooltip } from '@/shared/ui/Tooltip.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { StatusBadge } from '@/shared/ui/StatusBadge.tsx';
import '@/shared/ui/Table.css';
import { modelScore } from '../library/modelScore.ts';
import { activityLabel } from './activity.ts';
import { CreateJobDialog } from './CreateJobDialog.tsx';
import { JobCard } from './JobCard.tsx';
import { DEFAULT_FILTERS, jobsListOptions } from './queries.ts';
import './HomePage.css';

/** How many ended entries the Running now card keeps. */
const RECENTLY_FINISHED = 5;

/** What a running or finished entry is called: a publish names its dataset and version and the job; other work names the job. */
function entryTitle(entry: ActivityEntry): string {
  const job = entry.jobName ?? entry.jobId;
  return entry.kind === 'publish' ? `${[entry.datasetName, entry.versionName].filter(Boolean).join(' ')} · ${job}` : job;
}

/** Where a running entry is worked on: its page for tracking, review or a dataset tool, else the job. */
function OpenEntry({ entry }: { entry: ActivityEntry }) {
  const label = `Open ${entryTitle(entry)}`;
  const common = { 'aria-label': label, className: 'icon-btn icon-btn-sm' } as const;
  let link;
  if (entry.kind === 'publish' && entry.datasetId) {
    link = (
      <Link to="/datasets/$datasetId" params={{ datasetId: entry.datasetId }} {...(entry.versionId ? { search: { version: entry.versionId } } : {})} {...common}>
        <ExternalLink />
      </Link>
    );
  } else if ((entry.kind === 'training' || entry.kind === 'export') && entry.datasetId && entry.versionId) {
    link = (
      <Link to="/datasets/$datasetId/$versionId/$optionId" params={{ datasetId: entry.datasetId, versionId: entry.versionId, optionId: entry.kind === 'training' ? 'train' : 'export' }} {...(entry.kind === 'training' && entry.runId ? { search: { run: entry.runId } } : {})} {...common}>
        <ExternalLink />
      </Link>
    );
  } else if (entry.kind === 'evaluation' && entry.datasetId && entry.versionId) {
    link = (
      <Link to="/datasets/$datasetId/$versionId/$optionId" params={{ datasetId: entry.datasetId, versionId: entry.versionId, optionId: 'evaluate-model' }} {...(entry.runId ? { search: { evaluation: entry.runId } } : {})} {...common}>
        <ExternalLink />
      </Link>
    );
  } else if (entry.kind === 'prediction') {
    // A try-out's entry names no model run and no prediction, so it can only open the Models list.
    link = (
      <Link to="/models" {...common}>
        <ExternalLink />
      </Link>
    );
  } else if (entry.kind === 'quality' || entry.kind === 'reanchor') {
    link = (
      <Link to="/jobs/$jobId/review" params={{ jobId: entry.jobId }} {...common}>
        <ExternalLink />
      </Link>
    );
  } else {
    link = (
      <Link to="/jobs/$jobId/track" params={{ jobId: entry.jobId }} {...common}>
        <ExternalLink />
      </Link>
    );
  }
  return <Tooltip content="Open">{link}</Tooltip>;
}

/**
 * Home: what the work stands at in three figures, the jobs worked on last (with a tile to start a new one and a way to all of them),
 * what is running or just ended, and the newest datasets and models.
 */
export function HomePage() {
  const api = useApi();
  const jobsQuery = useInfiniteQuery(jobsListOptions(api, DEFAULT_FILTERS, 8));
  const firstPage = jobsQuery.data?.pages[0];
  const jobs = firstPage?.items ?? [];
  const stats = firstPage?.stats;
  const running = useQuery(activityCenterOptions(api)).data?.items ?? [];
  // The last few things that ended, read or not: the newest notifications.
  const finished = useNotifications().items.slice(0, RECENTLY_FINISHED);
  const datasets = useQuery(libraryDatasetsOptions(api)).data ?? [];
  const models = useQuery(libraryModelsOptions(api)).data ?? [];
  const [creating, setCreating] = useState<File | 'empty' | null>(null);
  const [over, setOver] = useState(false);

  const isFile = (event: DragEvent) => Array.from(event.dataTransfer.types).includes('Files');

  if (jobsQuery.isPending) return <Skeleton shape="lines" count={8} label="Loading overview" />;

  return (
    <div className="home">
      <div className="home-head">
        <div>
          <h1 className="home-title">Video annotation projects</h1>
          <p className="home-sub">Mark an object once, let SAM 2 propagate masks across the video, then train a model.</p>
        </div>
        <Button variant="primary" icon={<Plus />} onClick={() => setCreating('empty')}>
          New job
        </Button>
      </div>

      <div className="home-trio">
        <section className="box" aria-label="Running now">
          <div className="box-head">
            <h2 className="box-title">
              <Activity aria-hidden="true" /> Running now
            </h2>
            <span className="box-count">{running.length}</span>
          </div>
          {running.length > 0 ? (
            <ul className="home-list box-body">
              {running.map((entry) => (
                <li key={`${entry.kind}:${entry.runId}`} className="home-row">
                  <span className="home-strong home-ellipsis">{entryTitle(entry)}</span>
                  <span className="home-right">
                    <StatusBadge status={entry.state === 'QUEUED' ? 'queued' : 'running'} label={entry.state === 'QUEUED' ? `${activityLabel(entry.kind)}: waiting` : activityLabel(entry.kind)} />
                    <OpenEntry entry={entry} />
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="box-empty">Nothing is running.</p>
          )}
          {finished.length > 0 ? (
            <>
              <div className="box-head home-subhead">
                <h3 className="box-title">Recently finished</h3>
              </div>
              <ul className="home-list box-body" aria-label="Recently finished">
                {finished.map((n) => (
                  <li key={n.id} className="home-row">
                    {n.level === 'error' ? <CircleAlert className="home-icon bad" aria-label="Failed" /> : <CircleCheck className="home-icon ok" aria-label="Done" />}
                    <span className="home-ellipsis">
                      {n.title}
                      {n.body ? <span className="muted"> · {n.body}</span> : null}
                    </span>
                    <span className="home-right muted">{relativeTime(n.createdAt)}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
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
                  const score = modelScore(model.finalMetrics);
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
                      <td className="num" style={{ width: 130 }} title={score ? `${score.label} ${score.value.toFixed(2)}` : undefined} aria-label={score ? `${score.label} ${score.value.toFixed(2)}` : undefined}>
                        <div className="dt-bar">
                          <span className="dt-bar-track">
                            <i style={{ width: `${(score?.value ?? 0) * 100}%` }} />
                          </span>
                          <span className="mono">{score ? score.value.toFixed(2) : '–'}</span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>
      </div>

      <div className="home-kpis" role="list" aria-label="Figures">
        <div className="home-kpi" role="listitem">
          <span className="home-kpi-label">
            <Clapperboard aria-hidden="true" /> Jobs
          </span>
          <span className="home-kpi-value">{stats?.jobs ?? firstPage?.total ?? jobs.length}</span>
        </div>
        <div className="home-kpi" role="listitem">
          <span className="home-kpi-label">
            <Shapes aria-hidden="true" /> Objects labeled
          </span>
          <span className="home-kpi-value">{stats?.objectsLabeled ?? 0}</span>
        </div>
        <div className="home-kpi" role="listitem">
          <span className="home-kpi-label">
            <ScanEye aria-hidden="true" /> Frames reviewed
          </span>
          <span className="home-kpi-value">{stats?.framesReviewed ?? 0}</span>
        </div>
      </div>

      <section className="box" aria-label="Recent jobs">
        <div className="box-head">
          <h2 className="box-title">Recent jobs</h2>
          <Link to="/jobs" search={{ status: 'all', q: '' }} className="box-link home-all">
            View all jobs
            <ArrowRight aria-hidden="true" />
          </Link>
        </div>
        <div className="box-body home-jobs">
          <div
            className={`jc-drop${over ? ' jc-drop--dragover' : ''}`}
            role="button"
            tabIndex={0}
            aria-label="Upload a new video"
            onClick={() => setCreating('empty')}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                setCreating('empty');
              }
            }}
            onDragOver={(event) => {
              if (!isFile(event)) return;
              event.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(event) => {
              if (!isFile(event)) return;
              event.preventDefault();
              setOver(false);
              const file = event.dataTransfer.files[0];
              if (file) setCreating(file);
            }}
          >
            <Upload aria-hidden="true" />
            <p className="jc-drop-title">Upload a new video</p>
            <p>Drag and drop, or choose a file</p>
            <p className="home-small">MP4, MOV or WebM, up to 20 GB. Tested up to 60 minutes at 4K, 60 fps.</p>
            <span className="btn btn-sm">Choose file</span>
          </div>
          {jobs.slice(0, 7).map((card) => (
            <JobCard key={card.jobId} card={card} />
          ))}
        </div>
      </section>

      {creating ? <CreateJobDialog {...(creating === 'empty' ? {} : { initialFile: creating })} onClose={() => setCreating(null)} /> : null}
    </div>
  );
}
