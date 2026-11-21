import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { PageHeader } from '@/shared/ui/PageHeader.tsx';
import { useEffect, useRef, useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { libraryKeys } from '@/features/library/queries.ts';
import { datasetOptions, datasetOutputsOptions, datasetVersionOptions, openLink, publishedKeys } from '@/features/published/queries.ts';
import { usePreferences } from '@/features/settings/preferences.ts';
import { Modal } from '@/shared/ui/Modal.tsx';
import { Button } from '@/shared/ui/Button.tsx';
import { RunProgress } from '@/shared/ui/RunProgress.tsx';
import { useNow, waitingHint } from '@/shared/lib/coldStart.ts';
import { toast } from '@/shared/ui/toast.ts';
import { LOSS_COLOR, MAP_COLOR, TrainingChart, formatTick, seriesFrom, windowSeries } from './TrainingChart.tsx';
import {
  LIMITS,
  isActiveRun,
  trainingKeys,
  trainingModelsOptions,
  trainingRunOptions,
  trainingRunFrom,
  validateForm,
  type FormValues,
} from './runs.ts';

const ZOOMS: Array<[string, number | null]> = [
  ['All', null],
  ['Last 25', 25],
  ['Last 10', 10],
];

/**
 * Train a model on a dataset version: check what will be trained on, choose a base model and settings, start a run,
 * watch it, stop it, and download the weights. The page shows the latest training output of the version, so a refresh in
 * the middle of a run shows the same run.
 */
export function TrainPage() {
  // On /datasets/<dataset>/<version>/train the dataset and version are in the path and `from` names an earlier output to repeat.
  const { datasetId, versionId } = useParams({ strict: false }) as { datasetId: string; versionId: string };
  const { from } = useSearch({ strict: false }) as { from?: string };
  const api = useApi();
  const queryClient = useQueryClient();
  const dataset = useQuery(datasetOptions(api, datasetId)).data;
  const version = useQuery(datasetVersionOptions(api, datasetId, versionId)).data;
  const models = useQuery(trainingModelsOptions(api));
  const defaults = usePreferences().trainingDefaults;
  // The settings of the output to repeat (Run again), else of the version's newest training output.
  const outputs = useQuery(datasetOutputsOptions(api, datasetId, versionId)).data?.items;
  const earlier = outputs?.find((o) => o.outputId === from) ?? outputs?.find((o) => o.tool === 'train');
  const earlierSettings = (earlier?.settings ?? {}) as { modelId?: string; epochs?: number; batchSize?: number; imageSize?: number };

  // The run to show: the one in progress, else the newest (outputs are newest first).
  const trainOutputs = (outputs ?? []).filter((o) => o.tool === 'train');
  const latest = trainOutputs.find((o) => isActiveRun({ status: o.state })) ?? trainOutputs[0];
  const shown = trainingRunFrom(
    latest
      ? { runId: latest.outputId, state: latest.state, percent: latest.percent ?? 0, modelId: (latest.settings as { modelId?: string }).modelId ?? null, error: latest.error ?? null, startedAt: latest.createdAt ?? null, finishedAt: latest.endedAt ?? null }
      : null,
  );
  const refresh = () => queryClient.invalidateQueries({ queryKey: publishedKeys.outputs(datasetId, versionId) });
  const active = isActiveRun(shown);
  const waitingForWorker = shown ? ['QUEUED', 'STARTING'].includes(shown.status.toUpperCase()) : false;
  const waitingNow = useNow(waitingForWorker);
  const metrics = useQuery({ ...trainingRunOptions(api, shown?.runId ?? '', isActiveRun(shown)), enabled: Boolean(shown) });

  // Form values: what I typed, else my saved defaults, else the usual ones.
  const [typed, setTyped] = useState<Partial<FormValues>>({});
  const [modelId, setModelId] = useState<string | null>(null);
  const [pickingModel, setPickingModel] = useState(false);
  const [editing, setEditing] = useState(false);
  const [zoomWindow, setZoomWindow] = useState<number | null>(null);
  const navigate = useNavigate();
  const values: FormValues = {
    epochs: typed.epochs ?? String(earlierSettings.epochs ?? defaults?.epochs ?? LIMITS.epochs.fallback),
    batchSize: typed.batchSize ?? String(earlierSettings.batchSize ?? defaults?.batchSize ?? LIMITS.batchSize.fallback),
    imageSize: typed.imageSize ?? String(earlierSettings.imageSize ?? defaults?.imageSize ?? LIMITS.imageSize.fallback),
  };
  const errors = validateForm(values);
  const earlierModel = models.data?.find((m) => m.id === earlierSettings.modelId)?.id;
  const chosen = modelId ?? earlierModel ?? models.data?.[0]?.id ?? '';

  // One key per attempt, so retrying a request that may have arrived cannot start a second run.
  const attemptKey = useRef<string | null>(null);
  const start = useMutation({
    mutationFn: async () => {
      attemptKey.current ??= crypto.randomUUID();
      return (
        await api.POST('/api/v1/datasets/{dataset_id}/versions/{version_id}/training-runs', {
          params: { path: { dataset_id: datasetId, version_id: versionId }, header: { 'Idempotency-Key': attemptKey.current } },
          body: {
            modelId: chosen,
            epochs: Number(values.epochs),
            batchSize: Number(values.batchSize),
            imageSize: Number(values.imageSize),
          },
        })
      ).data!;
    },
    onSuccess: (run) => {
      attemptKey.current = null;
      void refresh();
      toast.info('Training started.', `training-${run.runId}`);
    },
  });

  const cancel = useMutation({
    mutationFn: async (runId: string) => (await api.POST('/api/v1/training-runs/{run_id}/cancel', { params: { path: { run_id: runId } } })).data,
    onSuccess: () => void refresh(),
  });

  const download = useMutation({
    mutationFn: async (runId: string) => {
      const { data } = await api.GET('/api/v1/training-runs/{run_id}/artifacts/model', {
        params: { path: { run_id: runId }, query: { redirect: false } },
        parseAs: 'json',
      });
      const url = (data as { url?: string } | undefined)?.url;
      if (!url) throw new Error('No download link came back.');
      return url;
    },
    onSuccess: openLink,
  });

  // When a run ends, the Models list has a new entry, and the run's detail (the final
  // metrics, the weights' path) is only complete now.
  const lastStatus = useRef<string | null>(null);
  const endedRunId = shown && !isActiveRun(shown) ? shown.runId : null;
  useEffect(() => {
    const status = shown?.status.toUpperCase() ?? null;
    if (lastStatus.current && lastStatus.current !== status && endedRunId) {
      void queryClient.invalidateQueries({ queryKey: libraryKeys.models });
      void queryClient.invalidateQueries({ queryKey: trainingKeys.run(endedRunId) });
      if (status === 'COMPLETED') toast.success('Training finished.', `trained-${endedRunId}`);
    }
    lastStatus.current = status;
  }, [shown?.status, endedRunId, queryClient]);

  const blocker = active
    ? 'A training run is already in progress.'
    : !chosen
      ? 'Choose a base model.'
      : Object.keys(errors).length > 0
        ? 'Fix the settings marked below.'
        : null;
  const epochs = metrics.data?.epochs ?? [];
  const shownStatus = shown?.status.toUpperCase();
  const frames = version?.frameCount ?? 0;
  const classCount = Object.keys(version?.classCounts ?? {}).length;
  const split = (version?.split ?? {}) as { train?: number; val?: number };
  const totalEpochs = Number(values.epochs) || LIMITS.epochs.fallback;
  const series = windowSeries(seriesFrom(epochs), zoomWindow);
  const finalLoss = [...epochs].reverse().find((e) => e.boxLoss != null)?.boxLoss;
  const finalMap = [...epochs].reverse().find((e) => e.map5095 != null)?.map5095;
  const finalParts = [finalLoss != null ? `Box loss ${formatTick(finalLoss)}` : '', finalMap != null ? `mAP50-95 ${formatTick(finalMap)}` : ''].filter(Boolean);
  const statusText =
    shownStatus === 'COMPLETED' ? 'Done' : shownStatus === 'FAILED' ? 'Failed' : shownStatus === 'CANCELLED' ? 'Stopped' : shownStatus === 'CANCELLING' ? 'Stopping' : shown ? (shownStatus === 'PREPARING' ? 'Preparing' : 'Running') : 'Not started';
  const preparing = shownStatus === 'PREPARING';
  const finished = shownStatus === 'COMPLETED';
  const modelName = models.data?.find((m) => m.id === chosen)?.name ?? chosen;

  function field(key: keyof FormValues, label: string) {
    const limit = LIMITS[key];
    const errorId = `train-error-${key}`;
    return (
      <label className="settings-field" key={key}>
        <span>{label}</span>
        <input
          type="number"
          inputMode="numeric"
          min={limit.min}
          max={limit.max}
          value={values[key]}
          disabled={active}
          aria-label={label}
          aria-invalid={errors[key] ? true : undefined}
          aria-describedby={errors[key] ? errorId : undefined}
          onChange={(event) => setTyped((prev) => ({ ...prev, [key]: event.target.value }))}
        />
        {errors[key] ? (
          <span id={errorId} role="alert" style={{ color: 'var(--danger)' }}>
            {errors[key]}
          </span>
        ) : (
          <span className="muted">
            {limit.min} to {limit.max}
          </span>
        )}
      </label>
    );
  }

  return (
    <section className="view train-view">
      <PageHeader title={`Train a model on ${[dataset?.name, version?.name].filter(Boolean).join(' ')}`.trim()} />

      <div className="train-view-body">
        <div className="train-main-column">
          <div className="panel train-card" aria-label="Training setup">
            <div className="train-card-title">Training setup</div>
            <div className="train-field">
              <span className="train-field-label">Dataset</span>
              <div className="train-pick-row">
                <span className="train-pick-value">
                  {dataset?.name ?? 'Dataset'} {version?.name ?? ''} · {frames} frames
                </span>
              </div>
            </div>
            <div className="train-field">
              <span className="train-field-label">Base model</span>
              <div className="train-pick-row">
                <span className="train-pick-value">{modelName}</span>
                <Button size="sm" disabled={active || (models.data?.length ?? 0) === 0} onClick={() => setPickingModel(true)}>
                  Change
                </Button>
              </div>
            </div>
            <div className="train-chips">
              <span className="train-chip">{values.epochs} epochs</span>
              <span className="train-chip">Batch {values.batchSize}</span>
              <span className="train-chip">{values.imageSize} px</span>
              <Button size="sm" aria-expanded={editing} onClick={() => setEditing((open) => !open)}>
                {editing ? 'Done' : 'Edit settings'}
              </Button>
            </div>
            {editing ? (
              <div className="settings-grid">
                {field('epochs', 'Epochs')}
                {field('batchSize', 'Batch size')}
                {field('imageSize', 'Image size (px)')}
              </div>
            ) : null}
            <div className="train-run-actions">
              <Button variant="primary" busy={start.isPending} disabled={Boolean(blocker)} title={blocker ?? undefined} onClick={() => start.mutate()}>
                Start training
              </Button>
              {isActiveRun(shown) && shownStatus !== 'CANCELLING' ? (
                <Button variant="danger" busy={cancel.isPending} onClick={() => cancel.mutate(shown!.runId)}>
                  Stop training
                </Button>
              ) : null}
              {blocker ? <span className="muted" style={{ alignSelf: 'center', fontSize: 13 }}>{blocker}</span> : null}
            </div>
          </div>

          <div className="panel train-card" aria-label="Training run">
            <div className="train-card-title">Progress</div>
            <div className="train-progress-head">
              <span className="train-progress-head-left">
                <span className="train-epoch">
                  Epoch {epochs.length} / {totalEpochs}
                </span>
                {isActiveRun(shown) ? (
                  <span className="train-stage-badge" data-stage={preparing ? 'preparing' : 'training'}>
                    {preparing ? 'Preparing dataset' : 'Training'}
                  </span>
                ) : null}
              </span>
              <span className="train-status">{statusText}</span>
            </div>
            {shown ? <RunProgress run={{ state: shown.status, stage: preparing ? 'preparing' : 'training', percent: shown.percent ?? 0 }} title="Training" /> : null}
            {waitingHint({ waiting: shownStatus === 'QUEUED' || shownStatus === 'STARTING', since: shown?.startedAt, nowMs: waitingNow }) ? (
              <p className="muted" role="status" style={{ margin: 0 }}>
                {waitingHint({ waiting: true, since: shown?.startedAt, nowMs: waitingNow })}
              </p>
            ) : null}
            {shownStatus === 'FAILED' && shown?.error ? (
              <p role="alert" style={{ color: 'var(--danger)', margin: 0 }}>
                {shown.error}
              </p>
            ) : null}
            <div className="train-chart-controls">
              <div className="train-sparkline-legend-row">
                <span className="train-sparkline-legend">
                  <span className="train-sparkline-swatch" style={{ background: LOSS_COLOR }} />
                  Box loss (lower is better)
                </span>
                <span className="train-sparkline-legend">
                  <span className="train-sparkline-swatch" style={{ background: MAP_COLOR }} />
                  mAP50-95 (higher is better)
                </span>
              </div>
              <span className="muted train-chart-summary">{finalParts.length > 0 ? `Final: ${finalParts.join(' · ')}` : ''}</span>
              <div className="train-zoom-control">
                <span className="muted train-zoom-label">Show</span>
                {ZOOMS.map(([label, size]) => (
                  <Button key={label} variant="ghost" size="sm" className={`train-zoom-btn${zoomWindow === size ? ' active' : ''}`} aria-pressed={zoomWindow === size} onClick={() => setZoomWindow(size)}>
                    {label}
                  </Button>
                ))}
              </div>
            </div>
            <div className="train-chart-host">
              <TrainingChart series={series} />
            </div>
          </div>
        </div>

        <div className="train-right-rail">
          <div className="panel train-rail-card" aria-label="Dataset check">
            <div className="train-card-title">Dataset check</div>
            <div className="train-check-row">
              <span>Frames</span>
              <span className="train-check-value">{frames || '—'}</span>
            </div>
            <div className="train-check-row">
              <span>Training / validation</span>
              <span className="train-check-value">{split.train != null && split.val != null ? `${split.train} / ${split.val}` : '—'}</span>
            </div>
            <div className="train-check-row">
              <span>Classes</span>
              <span className="train-check-value">{classCount > 0 ? classCount : '—'}</span>
            </div>
          </div>

          <div className="panel train-rail-card">
            <div className="train-card-title">Result</div>
            <div className="train-result-body">
              {shownStatus === 'COMPLETED' ? (
                <div className="train-result-success">
                  <strong>Training complete.</strong>
                  {shown?.runId ? (
                    <p className="muted train-result-path">
                      <Link to="/models/$runId" params={{ runId: shown.runId }}>
                        Open the model
                      </Link>
                    </p>
                  ) : null}
                </div>
              ) : shownStatus === 'CANCELLED' ? (
                <div className="train-result-error">
                  <strong>Training stopped.</strong>
                  <p className="muted">{shown?.error ?? 'The training run was cancelled.'}</p>
                </div>
              ) : shownStatus === 'FAILED' ? (
                <div className="train-result-error">
                  <strong>Training failed.</strong>
                  <p className="muted">{shown?.error ?? 'Unknown error'}</p>
                </div>
              ) : (
                <p className="muted">The trained model appears here when a run finishes.</p>
              )}
            </div>
            <div className="train-result-actions">
              <Button size="sm" disabled={shownStatus !== 'COMPLETED' || !metrics.data?.modelPath} busy={download.isPending} onClick={() => shown && download.mutate(shown.runId)}>
                Download model
              </Button>
            </div>
          </div>
        </div>
      </div>

      <div className="step-nav">
        <Button className="next-button-back" onClick={() => void navigate({ to: '/datasets/$datasetId', params: { datasetId }, search: { version: versionId } })}>
          Back
        </Button>
        <Button variant="primary" className="next-button" disabled={!finished} onClick={() => void navigate({ to: '/models/$runId', params: { runId: shown?.runId ?? '' } })}>
          Open the model
        </Button>
      </div>

      {pickingModel ? (
        <Modal title="Choose a base model" onClose={() => setPickingModel(false)}>
          <p className="muted">Base YOLO weights to fine-tune.</p>
          <select
            className="train-pick-select"
            aria-label="Base model"
            value={chosen}
            onChange={(event) => {
              setModelId(event.target.value);
              setPickingModel(false);
            }}
          >
            {(models.data ?? []).map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </Modal>
      ) : null}
    </section>
  );
}
