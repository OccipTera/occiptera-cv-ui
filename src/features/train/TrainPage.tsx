import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { DatasetPathLockControl } from '@/features/dataset/DatasetOptionPage.tsx';
import { jobKeys, workspaceOptions } from '@/features/jobs/queries.ts';
import { excludedFramesOptions } from '@/features/review/queries.ts';
import { usePreferences } from '@/features/settings/preferences.ts';
import { Modal } from '@/shared/ui/Modal.tsx';
import { Button } from '@/shared/ui/Button.tsx';
import { useNow, waitingHint } from '@/shared/lib/coldStart.ts';
import { toast } from '@/shared/ui/toast.ts';
import { LOSS_COLOR, MAP_COLOR, TrainingChart, formatTick, seriesFrom, windowSeries } from './TrainingChart.tsx';
import {
  LIMITS,
  currentRun,
  isActiveRun,
  newestFirst,
  runLabel,
  trainingKeys,
  trainingModelsOptions,
  trainingRunOptions,
  trainingRunsOptions,
  validateForm,
  type FormValues,
} from './runs.ts';

const HISTORY_CLASS: Record<string, string> = {
  COMPLETED: 'train-history-status-done',
  FAILED: 'train-history-status-failed',
  CANCELLED: 'train-history-status-cancelled',
};
const ZOOMS: Array<[string, number | null]> = [
  ['All', null],
  ['Last 25', 25],
  ['Last 10', 10],
];

/** Opens a short-lived download link (a plain link cannot carry the sign-in token). */
function openLink(url: string) {
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.rel = 'noopener';
  anchor.download = '';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

/**
 * The Train step: check what will be trained on, choose a base model and settings, start a run,
 * watch it, stop it, and download the weights. The page shows the server's run list, so a refresh in
 * the middle of a run shows the same run, and past runs stay one click away.
 */
export function TrainPage() {
  const { jobId } = useParams({ strict: false }) as { jobId: string };
  const api = useApi();
  const queryClient = useQueryClient();
  const workspace = useQuery(workspaceOptions(api, jobId)).data;
  const models = useQuery(trainingModelsOptions(api));
  const runs = useQuery(trainingRunsOptions(api, jobId));
  const excluded = useQuery(excludedFramesOptions(api, jobId)).data;
  const defaults = usePreferences().trainingDefaults;

  const list = newestFirst(runs.data ?? []);
  const live = currentRun(list);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const shown = list.find((r) => r.runId === pickedId) ?? live;
  const active = list.some(isActiveRun);
  const waitingForWorker = list.some((r) => ['QUEUED', 'STARTING'].includes(r.status.toUpperCase()));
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
    epochs: typed.epochs ?? String(defaults?.epochs ?? LIMITS.epochs.fallback),
    batchSize: typed.batchSize ?? String(defaults?.batchSize ?? LIMITS.batchSize.fallback),
    imageSize: typed.imageSize ?? String(defaults?.imageSize ?? LIMITS.imageSize.fallback),
  };
  const errors = validateForm(values);
  const chosen = modelId ?? models.data?.[0]?.id ?? '';

  // One key per attempt, so retrying a request that may have arrived cannot start a second run.
  const attemptKey = useRef<string | null>(null);
  const start = useMutation({
    mutationFn: async () => {
      attemptKey.current ??= crypto.randomUUID();
      return (
        await api.POST('/api/v1/jobs/{job_id}/training-runs', {
          params: { path: { job_id: jobId }, header: { 'Idempotency-Key': attemptKey.current } },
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
      setPickedId(null);
      void queryClient.invalidateQueries({ queryKey: trainingKeys.runs(jobId) });
      toast.info('Training started.', `training-${run.runId}`);
    },
  });

  const cancel = useMutation({
    mutationFn: async (runId: string) => (await api.POST('/api/v1/training-runs/{run_id}/cancel', { params: { path: { run_id: runId } } })).data,
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: trainingKeys.runs(jobId) }),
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

  // When a run ends, the job's cards and steps may have changed.
  const lastStatus = useRef<string | null>(null);
  useEffect(() => {
    const status = live?.status.toUpperCase() ?? null;
    if (lastStatus.current && lastStatus.current !== status && !isActiveRun({ status: status ?? '' })) {
      void queryClient.invalidateQueries({ queryKey: jobKeys.lists() });
      if (status === 'COMPLETED') toast.success('Training finished.', `trained-${live?.runId}`);
    }
    lastStatus.current = status;
  }, [live?.status, live?.runId, queryClient]);

  const blocker = active
    ? 'A training run is already in progress.'
    : !chosen
      ? 'Choose a base model.'
      : Object.keys(errors).length > 0
        ? 'Fix the settings marked below.'
        : null;
  const epochs = metrics.data?.epochs ?? [];
  const shownStatus = shown?.status.toUpperCase();
  const frames = ((workspace?.video ?? {}) as { frameCount?: number | null }).frameCount ?? 0;
  const classNames = new Set((Array.isArray(workspace?.objects) ? (workspace.objects as Array<{ class_name?: string; object_id?: number }>) : []).map((o) => o.class_name ?? `object ${o.object_id}`));
  const totalEpochs = Number(values.epochs) || LIMITS.epochs.fallback;
  const series = windowSeries(seriesFrom(epochs), zoomWindow);
  const finalLoss = [...epochs].reverse().find((e) => e.boxLoss != null)?.boxLoss;
  const finalMap = [...epochs].reverse().find((e) => e.map5095 != null)?.map5095;
  const finalParts = [finalLoss != null ? `Box loss ${formatTick(finalLoss)}` : '', finalMap != null ? `mAP50-95 ${formatTick(finalMap)}` : ''].filter(Boolean);
  const statusText =
    shownStatus === 'COMPLETED' ? 'Done' : shownStatus === 'FAILED' ? 'Failed' : shownStatus === 'CANCELLED' ? 'Stopped' : shownStatus === 'CANCELLING' ? 'Stopping' : shown ? (shownStatus === 'PREPARING' ? 'Preparing' : 'Running') : 'Not started';
  const preparing = shownStatus === 'PREPARING';
  const finished = list.some((r) => r.status.toUpperCase() === 'COMPLETED');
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
      <div className="dataset-path-toolbar">
        <div>
          <p className="dataset-path-eyebrow">USE DATASET</p>
          <h2 className="dataset-path-title">Train a model</h2>
        </div>
        <DatasetPathLockControl jobId={jobId} pathId="train" />
      </div>

      <div className="train-view-body">
        <div className="train-main-column">
          <div className="panel train-card" aria-label="Training setup">
            <div className="train-card-title">Training setup</div>
            <div className="train-field">
              <span className="train-field-label">Dataset</span>
              <div className="train-pick-row">
                <span className="train-pick-value">
                  Job#{jobId} · {frames} frames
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
            <div className="train-progress-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(shown?.percent ?? 0)} aria-label={shown ? runLabel(shown, epochs) : 'Training progress'}>
              <div className={`train-progress-fill${preparing ? ' preparing' : ''}`} style={{ width: `${Math.max(0, Math.min(100, shown?.percent ?? 0))}%` }} />
            </div>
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
              <span>Excluded</span>
              <span className="train-check-value">{excluded ? excluded.size : '—'}</span>
            </div>
            <div className="train-check-row">
              <span>Classes</span>
              <span className="train-check-value">{classNames.size > 0 ? classNames.size : '—'}</span>
            </div>
          </div>

          <div className="panel train-rail-card">
            <div className="train-card-title">Result</div>
            <div className="train-result-body">
              {shownStatus === 'COMPLETED' ? (
                <div className="train-result-success">
                  <strong>Training complete.</strong>
                  <p className="muted train-result-path">Model: {shown?.modelPath ?? 'see server logs'}</p>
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
              <Button size="sm" disabled={shownStatus !== 'COMPLETED' || !shown?.modelPath} busy={download.isPending} onClick={() => shown && download.mutate(shown.runId)}>
                Download model
              </Button>
            </div>
            {list.length > 0 ? (
              <div className="train-history">
                <div className="train-history-title">Recent runs</div>
                <ul aria-label="Recent runs" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                  {list.slice(0, 5).map((run) => (
                    <li key={run.runId}>
                      <button
                        type="button"
                        className="train-history-row"
                        aria-pressed={run.runId === shown?.runId}
                        style={{ all: 'unset', cursor: 'pointer', display: 'flex', gap: 8, width: '100%' }}
                        onClick={() => setPickedId(run.runId)}
                      >
                        <span className={`train-history-status ${HISTORY_CLASS[run.status.toUpperCase()] ?? 'train-history-status-running'}`}>{run.status}</span>
                        <span className="train-history-meta">
                          {[run.modelId ?? '—', run.jobId ? `Job#${run.jobId}` : null, run.startedAt ? new Date(run.startedAt).toLocaleString() : null].filter(Boolean).join(' · ')}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <div className="step-nav">
        <Button className="next-button-back" onClick={() => void navigate({ to: '/jobs/$jobId/dataset', params: { jobId } })}>
          Back
        </Button>
        <Button variant="primary" className="next-button" disabled={!finished} onClick={() => void navigate({ to: '/' })}>
          Finish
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
