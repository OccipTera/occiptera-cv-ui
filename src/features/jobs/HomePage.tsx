import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Activity, CircleAlert, CircleCheck, ExternalLink, Plus } from 'lucide-react';
import { useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { HeaderAction } from '@/app/frame.tsx';
import { activityCenterOptions, type ActivityEntry } from '@/features/activity/queries.ts';
import { useNotifications } from '@/features/notifications/queries.ts';
import { libraryDatasetsOptions, libraryModelsOptions } from '@/features/library/queries.ts';
import { relativeTime } from '@/shared/lib/format.ts';
import { Button } from '@/shared/ui/Button.tsx';
import { Tooltip } from '@/shared/ui/Tooltip.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { StatusBadge } from '@/shared/ui/StatusBadge.tsx';
import '@/shared/ui/Table.css';
import { activityLabel } from './activity.ts';
import { ContinueWorking } from './ContinueWorking.tsx';
import { CreateJobDialog } from './CreateJobDialog.tsx';
import { HomeLibrary } from './HomeLibrary.tsx';
import { stageCells, StageStrip } from './StageStrip.tsx';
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
 * Home, top to bottom as the approved design: the stage strip (Jobs, Datasets, Models), what is running or just ended, the jobs to
 * pick up again (with a tile to start a new one and a way to all of them), and the newest datasets and models side by side.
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

  if (jobsQuery.isPending) return <Skeleton shape="lines" count={8} label="Loading overview" />;

  return (
    <div className="home">
      {/* The frame's header names the page from the address; this is the page's one h1, hidden because the header already says it. */}
      <h1 className="home-title visually-hidden">Home</h1>
      <HeaderAction>
        <Button variant="primary" icon={<Plus />} onClick={() => setCreating('empty')}>
          New job
        </Button>
      </HeaderAction>

      <StageStrip {...stageCells(stats?.jobs ?? firstPage?.total ?? jobs.length, stats?.objectsLabeled, datasets, models)} />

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

      <ContinueWorking cards={jobs} onCreate={setCreating} failed={jobsQuery.isError ? { onRetry: () => void jobsQuery.refetch() } : undefined} />

      <HomeLibrary datasets={datasets} models={models} />

      {creating ? <CreateJobDialog {...(creating === 'empty' ? {} : { initialFile: creating })} onClose={() => setCreating(null)} /> : null}
    </div>
  );
}