import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, useParams } from '@tanstack/react-router';
import { useApi } from '@/app/services.tsx';
import { relativeTime } from '@/shared/lib/format.ts';
import { Badge, type Tone } from '@/shared/ui/Badge.tsx';
import { Button } from '@/shared/ui/Button.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { TrainingChart, seriesFrom, windowSeries } from '@/features/train/TrainingChart.tsx';
import { trainingRunOptions } from '@/features/train/runs.ts';
import { modelOptions, openLink } from '../queries.ts';

const STATE_TONE: Record<string, Tone> = { COMPLETED: 'success', FAILED: 'danger', CANCELLED: 'warn' };
const STATE_LABEL: Record<string, string> = { COMPLETED: 'Done', FAILED: 'Failed', CANCELLED: 'Stopped' };

/** The main number of a finished run, if it reported one: the same reading the Models library shows. */
function metricText(metrics: Record<string, unknown> | null | undefined): string {
  const value = metrics?.map50 ?? metrics?.map5095 ?? metrics?.['metrics/mAP50(B)'] ?? metrics?.['metrics/mAP50-95(B)'];
  return typeof value === 'number' ? value.toFixed(2) : '–';
}

/**
 * One trained model: what it was trained on, how it scored, the weights, and the things you will be able to do with
 * it (not built yet).
 */
export function ModelPage() {
  const { runId } = useParams({ strict: false }) as { runId: string };
  const api = useApi();
  const model = useQuery(modelOptions(api, runId));
  // The per-epoch series for the chart; the run is over, so it is read once.
  const run = useQuery(trainingRunOptions(api, runId, false));

  const download = useMutation({
    mutationFn: async (id: string) => {
      const { data } = await api.GET('/api/v1/training-runs/{run_id}/artifacts/model', {
        params: { path: { run_id: id }, query: { redirect: false } },
        parseAs: 'json',
      });
      const url = (data as { url?: string } | undefined)?.url;
      if (!url) throw new Error('No download link came back.');
      return url;
    },
    onSuccess: openLink,
  });

  if (model.isPending) return <Skeleton shape="lines" count={4} label="Loading model" />;
  if (!model.data) return <p className="empty-hint">This model could not be opened.</p>;
  const m = model.data;
  const status = m.status.toUpperCase();
  const settings = m.settings as { modelId?: string; epochs?: number; batchSize?: number; imageSize?: number };
  const epochs = run.data?.epochs ?? [];

  return (
    <section className="view model-view" aria-label="Model">
      <nav className="tool-breadcrumb" aria-label="You are here">
        <Link to="/models">Models</Link>
        <span aria-hidden="true"> › </span>
        <span aria-current="page">{m.modelId ?? m.runId}</span>
      </nav>
      <div className="dataset-path-toolbar">
        <div>
          <p className="dataset-path-eyebrow">MODEL</p>
          <h2 className="dataset-path-title">{m.modelId ?? m.runId}</h2>
        </div>
        <div className="model-head-right">
          <Badge tone={STATE_TONE[status] ?? 'info'}>{STATE_LABEL[status] ?? 'Running'}</Badge>
          {m.finishedAt ? <span className="muted">Finished {relativeTime(m.finishedAt)}</span> : null}
        </div>
      </div>

      <div className="panel model-panel" aria-label="Trained on">
        <div className="train-card-title">Trained on</div>
        <p className="model-trained-on">
          <Link to="/datasets/$datasetId" params={{ datasetId: m.datasetId }} search={{ version: m.versionId }}>
            {m.datasetName} {m.versionName}
          </Link>
        </p>
        <div className="train-chips">
          {settings.epochs ? <span className="train-chip">{settings.epochs} epochs</span> : null}
          {settings.batchSize ? <span className="train-chip">Batch {settings.batchSize}</span> : null}
          {settings.imageSize ? <span className="train-chip">{settings.imageSize} px</span> : null}
        </div>
      </div>

      <div className="panel model-panel" aria-label="Scores">
        <div className="train-card-title">Scores</div>
        <div className="train-check-row">
          <span>mAP50</span>
          <span className="train-check-value">{metricText(m.finalMetrics)}</span>
        </div>
        {epochs.length > 0 ? <TrainingChart series={windowSeries(seriesFrom(epochs), null)} /> : null}
        <div className="train-result-actions">
          <Button size="sm" disabled={!m.hasWeights} busy={download.isPending} onClick={() => download.mutate(m.runId)}>
            Download weights
          </Button>
        </div>
      </div>

      <span className="dataset-ws-label">Use this model</span>
      <ul className="opt-cards" aria-label="Use this model">
        {['Evaluate on another dataset', 'Test on a video', 'Auto-label new videos'].map((title) => (
          <li key={title} className="panel opt-card">
            <span className="opt-card-title">
              {title} <Badge tone="neutral">Coming soon</Badge>
            </span>
            <Button variant="primary" disabled title="Coming soon">
              Start
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
