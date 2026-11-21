import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ArrowRight, Boxes, CircleAlert, CircleCheck, Clapperboard, Database, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { groupActivity } from '@/features/activity/model.ts';
import { activityCenterOptions } from '@/features/activity/queries.ts';
import { libraryDatasetsOptions, libraryModelsOptions } from '@/features/library/queries.ts';
import { readLastStep } from '@/features/workspace/lastStep.ts';
import { jobDisplayName, relativeTime } from '@/shared/lib/format.ts';
import { AuthedImage } from '@/shared/ui/AuthedImage.tsx';
import { Button } from '@/shared/ui/Button.tsx';
import { EmptyState } from '@/shared/ui/EmptyState.tsx';
import { PageHeader } from '@/shared/ui/PageHeader.tsx';
import { StatusBadge } from '@/shared/ui/StatusBadge.tsx';
import { JobCard } from './JobCard.tsx';
import { CreateJobDialog } from './CreateJobDialog.tsx';
import { activityLabel } from './activity.ts';
import { cardStatus } from './JobCard.tsx';
import { DEFAULT_FILTERS, jobsListOptions } from './queries.ts';
import './HomePage.css';

const STEP_WORDS: Record<string, string> = { annotate: 'Annotate', track: 'Track', review: 'Review', publish: 'Publish', fix: 'Review' };

function metric(value: unknown): string {
  return typeof value === 'number' ? value.toFixed(2) : '–';
}

/** Home: where to pick up. The job you worked on last, what is running, what ended while you were away, and your newest datasets and models. */
export function HomePage() {
  const api = useApi();
  const picker = useRef<HTMLInputElement>(null);
  const [dropped, setDropped] = useState<File | null>(null);
  // The same list the Jobs page shows, so this costs no extra request.
  const jobs = useInfiniteQuery(jobsListOptions(api, DEFAULT_FILTERS, 6)).data?.pages[0]?.items ?? [];
  const activity = useQuery(activityCenterOptions(api)).data;
  const groups = activity ? groupActivity(activity) : null;
  const datasets = useQuery(libraryDatasetsOptions(api)).data ?? [];
  const models = useQuery(libraryModelsOptions(api)).data ?? [];
  const last = jobs[0];
  const lastStatus = last ? cardStatus(last) : null;
  const lastStep = last ? readLastStep(last.jobId) : null;

  const upload = (
    <>
      <Button icon={<Upload />} onClick={() => picker.current?.click()}>
        Upload a video
      </Button>
      <input
        ref={picker}
        type="file"
        accept="video/*"
        aria-label="Choose a video to upload"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) setDropped(file);
        }}
      />
    </>
  );

  return (
    <div className="home">
      <PageHeader title={last ? 'Welcome back' : 'Welcome'}>{upload}</PageHeader>

      {!last ? (
        <EmptyState icon={<Clapperboard />} action={<Button variant="primary" onClick={() => picker.current?.click()}>Upload a video</Button>}>
          Upload a video, mark an object once, and let SAM 2 follow it through the video. Then publish a dataset and train a model.
        </EmptyState>
      ) : (
        <div className="home-grid">
          <section className="panel home-panel" aria-label="Continue where you left off">
            <h2 className="home-panel-title">Continue where you left off</h2>
            <div className="home-continue">
              {last.thumbnailUrl ? <AuthedImage className="home-continue-thumb" src={last.thumbnailUrl} alt="" onFail={() => undefined} /> : <div className="home-continue-thumb home-continue-thumb--empty" aria-hidden="true"><Clapperboard /></div>}
              <div className="home-continue-text">
                <strong>{jobDisplayName(last)}</strong>
                {lastStatus ? <StatusBadge status={lastStatus.status.key} label={lastStatus.status.label} /> : null}
                <span className="muted home-small">
                  Last opened {relativeTime(last.lastAccessedAt ?? last.createdAt)}
                  {lastStep ? ` at ${STEP_WORDS[lastStep] ?? lastStep}` : ''}
                </span>
                <Link to="/jobs/$jobId" params={{ jobId: last.jobId }} className="btn btn-primary btn-sm home-continue-link">
                  Continue
                  <ArrowRight />
                </Link>
              </div>
            </div>
          </section>

          <section className="panel home-panel" aria-label="Running now">
            <h2 className="home-panel-title">
              Running now <span className="faint">{groups?.running.length ?? 0}</span>
            </h2>
            {groups && groups.running.length > 0 ? (
              <ul className="home-list">
                {groups.running.map((entry) => (
                  <li key={`${entry.kind}:${entry.runId}`}>
                    <div className="home-row">
                      <span>{entry.jobName ?? entry.jobId}</span>
                      <span className="muted">{activityLabel(entry.kind)}</span>
                      <span className="muted home-right">{Math.round(Math.min(99, entry.percent))}%</span>
                    </div>
                    <div className="jc-bar" aria-hidden="true">
                      <i style={{ width: `${Math.min(99, entry.percent)}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted home-small">Nothing is running.</p>
            )}
            {groups && groups.away.length > 0 ? (
              <>
                <h3 className="home-panel-title home-sub">Finished while you were away</h3>
                <ul className="home-list">
                  {groups.away.slice(0, 4).map((entry) => (
                    <li key={`${entry.kind}:${entry.runId}`} className="home-row">
                      {entry.state === 'FAILED' ? <CircleAlert className="home-icon bad" aria-label="Failed" /> : <CircleCheck className="home-icon ok" aria-label="Done" />}
                      <span>
                        {activityLabel(entry.kind)} · {entry.jobName ?? entry.jobId}
                        {entry.error ? <span className="muted"> · {entry.error}</span> : null}
                      </span>
                      <span className="muted home-right">{relativeTime(entry.finishedAt)}</span>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </section>

          <section className="panel home-panel" aria-label="Recent datasets">
            <h2 className="home-panel-title">
              <Database aria-hidden="true" /> Recent datasets
              <Link to="/datasets" className="home-all">
                All datasets
              </Link>
            </h2>
            {datasets.length === 0 ? (
              <p className="muted home-small">Publish a job to make your first dataset.</p>
            ) : (
              <ul className="home-list">
                {datasets.slice(0, 3).map((dataset) => (
                  <li key={dataset.datasetId} className="home-row">
                    <Link to="/datasets/$datasetId" params={{ datasetId: dataset.datasetId }} className="home-link">
                      {dataset.name}
                    </Link>
                    <span className="muted">{dataset.newestVersion?.name ?? ''}</span>
                    <span className="muted home-right">{dataset.frameCount} frames</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="panel home-panel" aria-label="Recent models">
            <h2 className="home-panel-title">
              <Boxes aria-hidden="true" /> Recent models
              <Link to="/models" className="home-all">
                All models
              </Link>
            </h2>
            {models.length === 0 ? (
              <p className="muted home-small">Train a model from a dataset to see it here.</p>
            ) : (
              <ul className="home-list">
                {models.slice(0, 3).map((model) => (
                  <li key={model.runId} className="home-row">
                    <Link to="/models/$runId" params={{ runId: model.runId }} className="home-link">
                      {model.modelId ?? model.runId}
                    </Link>
                    <span className="muted">
                      {model.datasetName} {model.versionName}
                    </span>
                    <span className="home-right">{metric(model.finalMetrics?.map50)} mAP50</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="home-recent" aria-label="Recent jobs">
            <h2 className="home-panel-title">
              <Clapperboard aria-hidden="true" /> Recent jobs
              <Link to="/jobs" search={{ status: 'all', q: '' }} className="home-all">
                All jobs
              </Link>
            </h2>
            <div className="job-grid-cards">
              {jobs.slice(0, 6).map((card) => (
                <JobCard key={card.jobId} card={card} />
              ))}
            </div>
          </section>
        </div>
      )}
      {dropped ? <CreateJobDialog initialFile={dropped} onClose={() => setDropped(null)} /> : null}
    </div>
  );
}
