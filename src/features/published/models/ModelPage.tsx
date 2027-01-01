import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from '@tanstack/react-router';
import { ChartLine, Database, Download, Ellipsis, Info, ScanSearch, Tags } from 'lucide-react';
import { useApi } from '@/app/services.tsx';
import { relativeTime } from '@/shared/lib/format.ts';
import { Button } from '@/shared/ui/Button.tsx';
import { IconButton } from '@/shared/ui/IconButton.tsx';
import { Menu } from '@/shared/ui/Menu.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { StatusBadge } from '@/shared/ui/StatusBadge.tsx';
import '@/shared/ui/Table.css';
import { tileMetric, trainingContractOptions } from '@/features/train/contract.ts';
import { trainingRunOptions } from '@/features/train/runs.ts';
import { LazyTrainingResults as TrainingResults } from '@/features/train/results/LazyTrainingResults.tsx';
import { modelOptions, openLink } from '../queries.ts';
import { ExportBox } from './ExportBox.tsx';
import { ModelFileBox } from './ModelFileBox.tsx';
import { predictionsOptions } from './try/queries.ts';
import '../DatasetPage.css';
import './try/TryModelPage.css';

const STATE_STATUS: Record<string, 'ready' | 'failed' | 'stopped'> = { COMPLETED: 'ready', FAILED: 'failed', CANCELLED: 'stopped' };
const STATE_LABEL: Record<string, string> = { COMPLETED: 'Done', FAILED: 'Failed', CANCELLED: 'Stopped' };

/**
 * One trained model: its settings in a strip, the explained results panel, what it was trained on, and the weights. What you will
 * be able to do with it next (not built yet) is in the menu beside Download.
 */
/** The base model as a person reads it: the timm backbones by their published names, any other id as it is. */
const TIMM_NAMES: Record<string, string> = { 'timm-efficientnet-b0': 'EfficientNet-B0', 'timm-convnext-tiny': 'ConvNeXt-Tiny', 'timm-vit-small': 'ViT-Small' };
function baseModelName(id: string | null | undefined): string {
  if (!id) return '–';
  const name = TIMM_NAMES[id];
  return name ? `${name} (timm)` : id;
}

export function ModelPage() {
  const { runId } = useParams({ strict: false }) as { runId: string };
  const api = useApi();
  const navigate = useNavigate();
  const model = useQuery(modelOptions(api, runId));
  // Whether the model can be tried now, and its earlier try-outs; the button waits for this answer.
  const list = useQuery(predictionsOptions(api, runId));
  const contract = useQuery(trainingContractOptions(api)).data;
  // The per-epoch series for the panel; the run is over, so it is read once.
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
  const settings = m.settings as { modelId?: string; preset?: string; epochs?: number; batchSize?: number; imageSize?: number };
  const epochs = run.data?.epochs ?? [];
  // The first two score tiles of the contract, read at the best epoch (the latest when the run has none).
  const family = run.data?.family ?? contract?.families[0]?.id;
  // The task label of the run's family, when the contract gives its family a task.
  const familyEntry = contract?.families.find((entry) => entry.id === family);
  // The first task is detection, whose page keeps its original look, so it gets no Task row.
  const taskLabel = familyEntry?.task !== contract?.tasks[0]?.id ? contract?.tasks.find((task) => task.id === familyEntry?.task)?.label : undefined;
  const scorePoint = epochs.find((p) => p.epoch === run.data?.bestEpoch) ?? epochs[epochs.length - 1];
  // Top-5 is always 100% with five classes or fewer: the Results card says so, so the header leaves it out too.
  const classCount = run.data?.documents?.['confusion-matrix']?.classes.length ?? run.data?.cropSummary?.classes.length;
  const headlineScores = (familyEntry?.tiles ?? contract?.tiles ?? [])
    .map((tile) => contract?.metrics.find((metric) => metric.id === tileMetric(tile).metric))
    .filter((metric) => metric != null && family != null && metric.families.includes(family))
    .filter((metric) => !(metric!.id === 'top5Accuracy' && classCount != null && classCount <= 5))
    .slice(0, 2)
    .map((metric) => {
      const value = scorePoint?.values[metric!.id];
      return { id: metric!.id, label: metric!.label, value: value == null ? '–' : value.toFixed(2) };
    });

  return (
    <section className="view ds model-view" aria-label="Model">
      <nav className="tool-breadcrumb" aria-label="You are here">
        <Link to="/models">Models</Link>
        <span aria-hidden="true"> › </span>
        <span aria-current="page">{m.modelId ?? m.runId}</span>
      </nav>

      <header className="ds-head">
        <div className="ds-title">
          <h1 className="ds-name">{m.modelId ?? m.runId}</h1>
          <StatusBadge status={STATE_STATUS[status] ?? 'running'} label={STATE_LABEL[status] ?? 'Running'} />
          <span className="muted">
            on{' '}
            <Link to="/datasets/$datasetId" params={{ datasetId: m.datasetId }} search={{ version: m.versionId }}>
              {m.datasetName} {m.versionName}
            </Link>
          </span>
        </div>
        <div className="try-head">
          <div className="ds-actions">
            {list.data ? (
              <Button
                icon={<ScanSearch />}
                disabled={!list.data.runnable}
                aria-describedby={list.data.runnable ? undefined : 'try-why'}
                onClick={() => void navigate({ to: '/models/$runId/try', params: { runId } })}
              >
                Try this model
              </Button>
            ) : null}
            <Button variant="primary" icon={<Download />} disabled={!m.hasWeights} busy={download.isPending} onClick={() => download.mutate(m.runId)}>
              Download weights
            </Button>
            <Menu
              trigger={
                <IconButton label="More things to do with this model" bordered>
                  <Ellipsis />
                </IconButton>
              }
              items={[
                { heading: 'Coming soon' },
                { label: 'Auto-label new videos', icon: <Tags />, disabled: true, onSelect: () => undefined },
              ]}
            />
          </div>
          {list.data && !list.data.runnable ? (
            <p className="try-why" id="try-why">
              {list.data.message ?? 'This model cannot be tried yet.'}
            </p>
          ) : null}
        </div>
      </header>

      <div className="kpis" role="list" aria-label="Scores">
        {headlineScores.map((score) => (
          <div className="kpi" role="listitem" key={score.id}>
            <span className="kpi-label">{score.label}</span>
            <span className="kpi-value">{score.value}</span>
          </div>
        ))}
        <div className="kpi" role="listitem">
          <span className="kpi-label">Epochs</span>
          <span className="kpi-value">{settings.epochs ?? '–'}</span>
        </div>
        <div className="kpi" role="listitem">
          <span className="kpi-label">Batch</span>
          <span className="kpi-value">{settings.batchSize ?? '–'}</span>
        </div>
        <div className="kpi" role="listitem">
          <span className="kpi-label">Image size</span>
          <span className="kpi-value">{settings.imageSize ? `${settings.imageSize} px` : '–'}</span>
        </div>
      </div>

      <div className="ds-grid">
        <section className="box" aria-label="Results">
          <div className="box-head">
            <h2 className="box-title">
              <ChartLine aria-hidden="true" /> Results
            </h2>
            <span className="box-count">{epochs.length ? `${epochs.length} epochs` : ''}</span>
          </div>
          <div className="box-body">
            <TrainingResults
              contract={contract}
              epochs={epochs}
              bestEpoch={run.data?.bestEpoch}
              documents={run.data?.documents}
              running={false}
              totalEpochs={settings.epochs ?? epochs.length}
              family={run.data?.family}
              samplePredictions={run.data?.samplePredictions}
              cropSummary={run.data?.cropSummary}
              sampleMasks={run.data?.sampleMasks}
              sampleMasksListed={run.data?.sampleMasksListed}
              sampleClasses={run.data?.sampleClasses}
              sampleClassesListed={run.data?.sampleClassesListed}
              runId={runId}
            />
          </div>
        </section>

        <div className="ds-side">
          <section className="box" aria-label="Trained on">
            <div className="box-head">
              <h2 className="box-title">
                <Database aria-hidden="true" /> Trained on
              </h2>
            </div>
            <div className="box-body">
              <Link to="/datasets/$datasetId" params={{ datasetId: m.datasetId }} search={{ version: m.versionId }} className="dt-strong">
                {m.datasetName} {m.versionName}
              </Link>
              <p className="muted ds-small">Opens the dataset version this model learnt from.</p>
            </div>
          </section>
          <ModelFileBox runId={runId} enabled={m.hasWeights} contract={contract} family={family} />
          <ExportBox runId={runId} enabled={m.hasWeights} />
          <section className="box" aria-label="Run details">
            <div className="box-head">
              <h2 className="box-title">
                <Info aria-hidden="true" /> Run
              </h2>
            </div>
            <dl className="model-facts">
              <dt>Base model</dt>
              <dd>{baseModelName(settings.modelId ?? m.modelId)}</dd>
              {taskLabel != null ? (
                <>
                  <dt>Task</dt>
                  <dd>{taskLabel}</dd>
                </>
              ) : null}
              <dt>Run id</dt>
              <dd className="mono">{m.runId}</dd>
              <dt>Started</dt>
              <dd>{m.startedAt ? relativeTime(m.startedAt) : '–'}</dd>
              <dt>Finished</dt>
              <dd>{m.finishedAt ? relativeTime(m.finishedAt) : '–'}</dd>
              <dt>Weights</dt>
              <dd>{m.hasWeights ? 'Available' : 'Not kept'}</dd>
            </dl>
          </section>
        </div>
      </div>
    </section>
  );
}
