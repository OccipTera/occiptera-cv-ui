import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { CircleAlert, Monitor, Trash } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useApi } from '@/app/services.tsx';
import { isApiError } from '@/shared/api/problem.ts';
import { jobLabel } from '@/shared/lib/format.ts';
import { Button } from '@/shared/ui/Button.tsx';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog.tsx';
import { IconButton } from '@/shared/ui/IconButton.tsx';
import { PageHeader } from '@/shared/ui/PageHeader.tsx';
import { RunProgress } from '@/shared/ui/RunProgress.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { StatusBadge } from '@/shared/ui/StatusBadge.tsx';
import { dateTime } from '@/features/published/evaluate/format.ts';
import { modelOptions } from '../../queries.ts';
import { PredictionResult } from './PredictionResult.tsx';
import { predictionActive, predictionsOptions, predictionOptions, useDeletePrediction, useStartImagePrediction, useStartPrediction, useStopPrediction, type Prediction } from './queries.ts';
import { SourcePicker, type TrySourceType } from './SourcePicker.tsx';
import './TryModelPage.css';

const RATE_LIMITED = 'You have started the most runs allowed for now. Try again in a minute.';
const START_FAILED = 'The run could not be started. Try again.';

/** The state an earlier result wears in its row. */
function StateBadge({ state }: { state: string }) {
  if (state === 'COMPLETED') return <StatusBadge status="ready" label="Done" />;
  if (state === 'FAILED') return <StatusBadge status="failed" label="Failed" />;
  if (state === 'CANCELLED') return <StatusBadge status="stopped" label="Stopped" />;
  return <StatusBadge status={state === 'QUEUED' ? 'queued' : 'running'} label={state === 'QUEUED' ? 'Waiting' : 'Running'} />;
}

/** What a result was run on, as the page words it: the video's name, or "Image" (the picture route keeps no name). */
function sourceLabelOf(prediction: Prediction): string {
  if (prediction.source === 'image') return 'Image';
  return (prediction.sourceName ?? (prediction.sourceJobId ? jobLabel(prediction.sourceJobId) : '')) || 'Video';
}

/** How a start that the API refused reads: the API's own words for a 409, plain words for the rest. */
function startMessageOf(error: unknown): string {
  if (!error) return '';
  if (isApiError(error) && error.status === 409) return error.message;
  if (isApiError(error) && error.status === 429) return RATE_LIMITED;
  return START_FAILED;
}

/**
 * Try a model on one of your videos or on one picture: pick the source and start, watch the run, read why a run failed,
 * and open or delete an earlier result. `?prediction=` opens one result: its progress while it runs, its reason when it
 * failed, and (from Q175) its picture and boxes once it is done.
 */
export function TryModelPage() {
  const { runId } = useParams({ strict: false }) as { runId: string };
  const search = useSearch({ strict: false }) as { prediction?: string };
  const api = useApi();
  const navigate = useNavigate();
  const model = useQuery(modelOptions(api, runId));
  const list = useQuery(predictionsOptions(api, runId));
  const one = useQuery({ ...predictionOptions(api, runId, search.prediction ?? ''), enabled: Boolean(search.prediction) });
  const [sourceType, setSourceType] = useState<TrySourceType>('video');
  const [videoJobId, setVideoJobId] = useState<string | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Prediction | null>(null);
  // A one-shot notice for the start part after Stop: page state, not the URL, so a reload does not show it again.
  const [stoppedNotice, setStoppedNotice] = useState(false);
  const start = useStartPrediction(runId);
  const startImage = useStartImagePrediction(runId);
  const stop = useStopPrediction(runId);
  const del = useDeletePrediction(runId);

  const toStart = () => {
    setStoppedNotice(false);
    void navigate({ to: '/models/$runId/try', params: { runId }, search: {} });
  };
  // Takes only the id: the start mutations answer with the API's own shape, which is not this page's zod type.
  const open = (prediction: { predictionId: string } | null | undefined) => {
    setStoppedNotice(false);
    if (prediction) void navigate({ to: '/models/$runId/try', params: { runId }, search: { prediction: prediction.predictionId } });
  };

  const hasSource = sourceType === 'video' ? Boolean(videoJobId) : Boolean(imageFile);
  const begin = () => {
    if (sourceType === 'video') {
      if (videoJobId) start.mutate(videoJobId, { onSuccess: open });
    } else if (imageFile) {
      startImage.mutate(imageFile, { onSuccess: open });
    }
  };

  if (model.isPending) return <Skeleton shape="lines" count={4} label="Loading model" />;
  if (!model.data) return <p className="empty-hint">This model could not be opened.</p>;
  const modelName = model.data.modelId ?? model.data.runId ?? runId;

  const prediction = one.data ?? null;
  const gone = isApiError(one.error) && one.error.status === 404;
  const failed = prediction != null && !predictionActive(prediction.state) && prediction.state !== 'COMPLETED';
  const leaf = search.prediction ? (prediction ? sourceLabelOf(prediction) : 'Try this model') : 'Try this model';

  let body: ReactNode;
  if (!search.prediction) {
    const items = list.data?.items ?? [];
    body = (
      <div className="try-body">
        {stoppedNotice ? (
          <p className="try-note" role="status">
            Run stopped and removed.
          </p>
        ) : null}
        <div className="panel publish-card" aria-label="Source">
          <SourcePicker sourceType={sourceType} onSourceType={setSourceType} videoJobId={videoJobId} onVideoJob={setVideoJobId} imageFile={imageFile} onImageFile={setImageFile} />
          <div className="try-actions">
            <Button variant="primary" busy={start.isPending || startImage.isPending} disabled={!hasSource} onClick={begin}>
              Run the model
            </Button>
            <span className="try-hint">
              {hasSource ? '' : 'Upload a video or choose an image first. '}
              Runs on your machine, at no cost.
            </span>
          </div>
          {start.error || startImage.error ? (
            <p className="try-alert" role="alert">
              <CircleAlert aria-hidden="true" />
              <span>{startMessageOf(start.error ?? startImage.error)}</span>
            </p>
          ) : null}
        </div>
        <section className="box try-earlier" aria-label="Earlier results">
          <div className="box-head">
            <h2 className="box-title">Earlier results</h2>
            {items.length > 0 ? <span className="box-count">{items.length}</span> : null}
          </div>
          {items.length === 0 ? (
            <div className="box-empty">No results for this model yet.</div>
          ) : (
            <div className="dt-wrap">
              <table className="dt">
                <thead>
                  <tr>
                    <th>Source</th>
                    <th>State</th>
                    <th className="hide-narrow">Date</th>
                    <th className="actions">
                      <span className="visually-hidden">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <tr key={item.predictionId}>
                      <td>
                        <span className="try-source-name">{sourceLabelOf(item)}</span>
                        {item.source !== 'image' ? <span className="try-source-kind">Video</span> : null}
                      </td>
                      <td>
                        <StateBadge state={item.state} />
                      </td>
                      <td className="hide-narrow">{dateTime(item.createdAt)}</td>
                      <td className="actions">
                        <span className="try-row-actions">
                          <Link
                            to="/models/$runId/try"
                            params={{ runId }}
                            search={{ prediction: item.predictionId }}
                            className="try-link"
                            aria-label={`Open the result on ${sourceLabelOf(item)}`}
                          >
                            Open
                          </Link>
                          <IconButton label={`Delete the result on ${sourceLabelOf(item)}`} danger onClick={() => setPendingDelete(item)}>
                            <Trash />
                          </IconButton>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    );
  } else if (one.isPending) {
    body = <Skeleton shape="lines" count={3} label="Loading the result" />;
  } else if (!prediction) {
    body = (
      <div className="try-body">
        <p className="try-alert" role="alert">
          <CircleAlert aria-hidden="true" />
          <span>{gone ? 'This result could not be found.' : 'This result could not be opened.'}</span>
        </p>
        <p>
          <Link to="/models/$runId/try" params={{ runId }} className="try-link">
            Back to the start
          </Link>
        </p>
      </div>
    );
  } else if (predictionActive(prediction.state)) {
    body = (
      <div className="try-body">
        <div className="panel publish-card try-run" aria-label="Progress">
          <RunProgress run={{ state: prediction.state, stage: prediction.stage, percent: prediction.percent }} variant="full" title="Prediction" queuedLabel="Waiting for your machine" stageLabels={{ downloading: prediction.source === 'image' ? 'Downloading the picture' : 'Downloading the video' }} />
          <div className="try-actions">
            <Button
              title="Stop the run and remove it"
              busy={stop.isPending}
              onClick={() =>
                stop.mutate(prediction.predictionId, {
                  onSuccess: () => {
                    toStart();
                    setStoppedNotice(true);
                  },
                })
              }
            >
              Stop
            </Button>
            <span className="try-hint">You can leave this page. You will be notified when it is done.</span>
          </div>
        </div>
      </div>
    );
  } else if (prediction.state === 'COMPLETED') {
    body = <PredictionResult key={prediction.predictionId} prediction={prediction} runId={runId} onDelete={() => setPendingDelete(prediction)} />;
  } else {
    body = (
      <div className="try-body">
        <p className="try-alert" role="alert">
          <CircleAlert aria-hidden="true" />
          <span>{prediction.error || START_FAILED}</span>
        </p>
      </div>
    );
  }

  return (
    <section className="view try-view" aria-label="Try this model">
      <nav className="tool-breadcrumb" aria-label="You are here">
        <Link to="/models">Models</Link>
        <span aria-hidden="true"> › </span>
        <Link to="/models/$runId" params={{ runId }}>
          {modelName}
        </Link>
        <span aria-hidden="true"> › </span>
        <span aria-current="page">{leaf}</span>
      </nav>
      <PageHeader title={leaf}>
        {failed && prediction ? (
          <>
            <Button
              variant="primary"
              onClick={() => {
                setSourceType(prediction.source === 'image' ? 'image' : 'video');
                toStart();
              }}
            >
              Try again
            </Button>
            <Button variant="danger" onClick={() => setPendingDelete(prediction)}>
              Delete
            </Button>
          </>
        ) : null}
      </PageHeader>
      {prediction ? (
        <div className="try-meta">
          <span className="try-chip">
            <Monitor aria-hidden="true" />
            Your machine
          </span>
          <span>Started {dateTime(prediction.createdAt)}</span>
          <Link to="/models/$runId/try" params={{ runId }} className="try-link">
            All results
          </Link>
        </div>
      ) : null}
      {body}
      {pendingDelete ? (
        <ConfirmDialog
          title="Delete this result?"
          confirmLabel="Delete"
          danger
          busy={del.isPending}
          onConfirm={() => {
            const target = pendingDelete;
            setPendingDelete(null);
            del.mutate(target.predictionId, {
              onSuccess: () => {
                if (search.prediction === target.predictionId) toStart();
              },
            });
          }}
          onCancel={() => setPendingDelete(null)}
        >
          <p>{predictionActive(pendingDelete.state) ? 'The run is still going. Deleting it stops it and removes the result.' : 'The result will be removed.'}</p>
        </ConfirmDialog>
      ) : null}
    </section>
  );
}