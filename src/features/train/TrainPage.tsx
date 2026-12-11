import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams, useSearch } from '@tanstack/react-router';
import { ChartLine, CircleAlert, CircleCheck, CircleStop, Download, Play, SlidersHorizontal } from 'lucide-react';
import { Field, TextInput } from '@/shared/ui/Field.tsx';
import { Segmented } from '@/shared/ui/Segmented.tsx';
import { Select } from '@/shared/ui/Select.tsx';
import '@/shared/ui/Table.css';
import '@/features/published/DatasetPage.css';
import { useEffect, useRef, useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { ComputeTargetPicker } from '@/features/compute/ComputeTargetPicker.tsx';
import { RunPlacementStatus } from '@/features/compute/RunPlacementStatus.tsx';
import { savedTargetsOptions, targetsOptions } from '@/features/compute/queries.ts';
import { parseTargetValue, shownTargetFor } from '@/features/compute/types.ts';
import { libraryKeys } from '@/features/library/queries.ts';
import { datasetOptions, datasetOutputsOptions, datasetVersionOptions, openLink, publishedKeys } from '@/features/published/queries.ts';
import { usePreferences } from '@/features/settings/preferences.ts';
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
  const [zoomWindow, setZoomWindow] = useState<number | null>(null);
  const values: FormValues = {
    epochs: typed.epochs ?? String(earlierSettings.epochs ?? defaults?.epochs ?? LIMITS.epochs.fallback),
    batchSize: typed.batchSize ?? String(earlierSettings.batchSize ?? defaults?.batchSize ?? LIMITS.batchSize.fallback),
    imageSize: typed.imageSize ?? String(earlierSettings.imageSize ?? defaults?.imageSize ?? LIMITS.imageSize.fallback),
  };
  const errors = validateForm(values);
  const earlierModel = models.data?.find((m) => m.id === earlierSettings.modelId)?.id;
  const chosen = modelId ?? earlierModel ?? models.data?.[0]?.id ?? '';

  // Where to run: the saved choice for training, else the server's default. The picker is hidden
  // entirely when the user has no machines (a link leads to Linked Resources).
  const targets = useQuery(targetsOptions(api, 'training.run'));
  const saved = useQuery(savedTargetsOptions(api));
  const savedTargets = saved.data ?? {};
  const [targetChoice, pickTarget] = useState<string | null>(null);
  const hasMachines = (targets.data?.targets ?? []).some((t) => t.type === 'machine');
  // Loading means the first try: a later try after a failure puts the query back to pending, and that must not change the buttons.
  const placeLoading = (targets.isPending && targets.errorUpdateCount === 0) || (saved.isPending && saved.errorUpdateCount === 0);
  // Without the targets list the picker is not shown, so only a saved cloud (or nothing saved) may be sent.
  const placeUnknown = !targets.data && (!saved.data || (savedTargets['training.run'] ?? 'cloud') !== 'cloud');
  // The value that is shown and sent: the remembered one while it is valid, else a valid fallback.
  const targetValueNow = shownTargetFor(targets.data, targetChoice ?? savedTargets['training.run'] ?? targets.data?.default ?? 'cloud');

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
            target: parseTargetValue(targetValueNow),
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

  function field(key: keyof FormValues, label: string) {
    const limit = LIMITS[key];
    return (
      <Field key={key} label={label} hint={`${limit.min} to ${limit.max}`} error={errors[key]}>
        <TextInput
          type="number"
          inputMode="numeric"
          min={limit.min}
          max={limit.max}
          value={values[key]}
          disabled={active}
          aria-label={label}
          onChange={(event) => setTyped((prev) => ({ ...prev, [key]: event.target.value }))}
        />
      </Field>
    );
  }

  return (
    <section className="view train-view">
      <header className="ds-head">
        <div className="ds-title">
          <h1 className="ds-name">Train a model</h1>
          <span className="muted">
            on {dataset?.name ?? ''} {version?.name ?? ''} · {frames} frames · {split.train != null && split.val != null ? `${split.train} train / ${split.val} validation` : 'split fixed'} · {classCount}{' '}
            {classCount === 1 ? 'class' : 'classes'}
          </span>
        </div>
        <div className="ds-actions">
          {isActiveRun(shown) && shownStatus !== 'CANCELLING' ? (
            <Button variant="danger" icon={<CircleStop />} busy={cancel.isPending} onClick={() => cancel.mutate(shown!.runId)}>
              Stop training
            </Button>
          ) : null}
          <Button variant="primary" icon={<Play />} busy={start.isPending} disabled={Boolean(blocker) || placeLoading || placeUnknown} title={blocker ?? undefined} onClick={() => start.mutate()}>
            Start training
          </Button>
        </div>
      </header>

      {finished && shown ? (
        <div className="train-banner ok" role="status">
          <CircleCheck aria-hidden="true" />
          <span>
            <strong>Training complete.</strong> {finalParts.length > 0 ? finalParts.join(' · ') : ''}
          </span>
          <span className="train-banner-actions">
            <Button size="sm" icon={<Download />} disabled={!metrics.data?.modelPath} busy={download.isPending} onClick={() => download.mutate(shown.runId)}>
              Download model
            </Button>
            <Link to="/models/$runId" params={{ runId: shown.runId }} className="btn btn-primary btn-sm">
              Open the model
            </Link>
          </span>
        </div>
      ) : shownStatus === 'FAILED' || shownStatus === 'CANCELLED' ? (
        <div className="train-banner bad" role="alert">
          <CircleAlert aria-hidden="true" />
          <span>
            <strong>{shownStatus === 'FAILED' ? 'Training failed.' : 'Training stopped.'}</strong> {shown?.error ?? (shownStatus === 'CANCELLED' ? 'The training run was cancelled.' : 'Unknown error')}
          </span>
        </div>
      ) : null}

      <div className="train-layout">
        <section className="box" aria-label="Training setup">
          <div className="box-head">
            <h2 className="box-title">
              <SlidersHorizontal aria-hidden="true" /> Setup
            </h2>
          </div>
          <div className="box-body train-setup">
            <Field label="Base model" hint="YOLO weights to fine-tune">
              <Select
                aria-label="Base model"
                value={chosen}
                disabled={active || (models.data?.length ?? 0) === 0}
                onChange={setModelId}
                options={(models.data ?? []).map((m) => ({ value: m.id, label: m.name }))}
              />
            </Field>
            {field('epochs', 'Epochs')}
            {field('batchSize', 'Batch size')}
            {field('imageSize', 'Image size (px)')}
            {hasMachines ? (
              <ComputeTargetPicker kind="training.run" value={targetValueNow} onChange={pickTarget} disabled={active} />
            ) : targets.isSuccess ? (
              <Link to="/settings/machines" className="compute-run-own-gpu">
                Run on your own GPU
              </Link>
            ) : null}
            {blocker && !active ? <p className="muted train-blocker">{blocker}</p> : null}
            {placeUnknown && !placeLoading && !blocker ? (
              <p className="muted train-blocker" role="status">
                Could not check where to run. Trying again.
              </p>
            ) : null}
          </div>
        </section>

        <section className="box" aria-label="Training run">
          <div className="box-head">
            <h2 className="box-title">
              <ChartLine aria-hidden="true" /> Progress
            </h2>
            <span className="box-count">
              Epoch {epochs.length} / {totalEpochs} · {statusText}
            </span>
            {isActiveRun(shown) ? (
              <span className="train-stage-badge" data-stage={preparing ? 'preparing' : 'training'}>
                {preparing ? 'Preparing dataset' : 'Training'}
              </span>
            ) : null}
          </div>
          <div className="box-body">
            {shown ? <RunProgress run={{ state: shown.status, stage: preparing ? 'preparing' : 'training', percent: shown.percent ?? 0 }} title="Training" /> : <p className="muted">No run yet. Choose the settings and start training.</p>}
            {shown && metrics.data?.placement?.type === 'machine' && metrics.data?.jobId ? (
              <RunPlacementStatus
                jobId={metrics.data.jobId}
                run={{
                  runId: shown.runId,
                  state: shown.status,
                  placement: metrics.data.placement,
                  waiting: metrics.data.waiting,
                }}
                title="Training"
                onCancel={(runId) => cancel.mutate(runId)}
                cancelling={cancel.isPending}
              />
            ) : null}
            {metrics.data?.placement?.type !== 'machine' && waitingHint({ waiting: shownStatus === 'QUEUED' || shownStatus === 'STARTING', since: shown?.startedAt, nowMs: waitingNow }) ? (
              <p className="muted" role="status" style={{ margin: 0 }}>
                {waitingHint({ waiting: true, since: shown?.startedAt, nowMs: waitingNow })}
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
              <Segmented
                label="Epochs shown"
                value={String(zoomWindow)}
                onChange={(value) => setZoomWindow(value === 'null' ? null : Number(value))}
                segments={ZOOMS.map(([label, size]) => ({ value: String(size), label }))}
              />
            </div>
            <div className="train-chart-host">
              <TrainingChart series={series} />
            </div>
          </div>
        </section>
      </div>

    </section>
  );
}
