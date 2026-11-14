import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { DatasetBrowser } from '@/features/dataset/DatasetBrowser.tsx';
import { jobKeys, workspaceOptions } from '@/features/jobs/queries.ts';
import { excludedFramesOptions } from '@/features/review/queries.ts';
import { usePreferences } from '@/features/settings/preferences.ts';
import { relativeTime } from '@/shared/lib/format.ts';
import { Badge, type Tone } from '@/shared/ui/Badge.tsx';
import { Button } from '@/shared/ui/Button.tsx';
import { ProgressBar } from '@/shared/ui/ProgressBar.tsx';
import { toast } from '@/shared/ui/toast.ts';
import { EpochChart } from './EpochChart.tsx';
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
import styles from './TrainPage.module.css';

const TONES: Record<string, Tone> = { COMPLETED: 'success', FAILED: 'danger', CANCELLED: 'warn', TRAINING: 'info' };
const toneOf = (status: string): Tone => TONES[status.toUpperCase()] ?? 'neutral';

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
  const metrics = useQuery({ ...trainingRunOptions(api, shown?.runId ?? '', isActiveRun(shown)), enabled: Boolean(shown) });

  // Form values: what I typed, else my saved defaults, else the usual ones.
  const [typed, setTyped] = useState<Partial<FormValues>>({});
  const [modelId, setModelId] = useState<string | null>(null);
  const values: FormValues = {
    epochs: typed.epochs ?? String(defaults?.epochs ?? LIMITS.epochs.fallback),
    batchSize: typed.batchSize ?? String(defaults?.batchSize ?? LIMITS.batchSize.fallback),
    imageSize: typed.imageSize ?? String(defaults?.imageSize ?? LIMITS.imageSize.fallback),
  };
  const errors = validateForm(values);
  const chosen = modelId ?? models.data?.[0]?.id ?? '';

  const video = (workspace?.video ?? {}) as { frameCount?: number | null };
  const classes = Array.isArray(workspace?.classes) ? workspace.classes : [];
  const objects = Array.isArray(workspace?.objects) ? workspace.objects : [];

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

  function field(key: keyof FormValues, label: string) {
    const limit = LIMITS[key];
    return (
      <label className={styles.field}>
        {label}
        <input
          type="number"
          inputMode="numeric"
          min={limit.min}
          max={limit.max}
          value={values[key]}
          disabled={active}
          aria-invalid={errors[key] ? true : undefined}
          aria-describedby={errors[key] ? `${key}-error` : undefined}
          onChange={(event) => setTyped((prev) => ({ ...prev, [key]: event.target.value }))}
        />
        {errors[key] ? (
          <span id={`${key}-error`} role="alert" className={styles.fieldError}>
            {errors[key]}
          </span>
        ) : (
          <span className={styles.hint}>
            {limit.min} to {limit.max}
          </span>
        )}
      </label>
    );
  }

  return (
    <section className={styles.page}>
      <h2>Train</h2>

      <div className={styles.card} aria-label="Dataset check">
        <h3>Dataset check</h3>
        <dl className={styles.facts}>
          <div>
            <dt>Frames</dt>
            <dd>{video.frameCount ?? '—'}</dd>
          </div>
          <div>
            <dt>Left out</dt>
            <dd>{excluded ? excluded.size : '—'}</dd>
          </div>
          <div>
            <dt>Labels</dt>
            <dd>{classes.length}</dd>
          </div>
          <div>
            <dt>Objects</dt>
            <dd>{objects.length}</dd>
          </div>
        </dl>
      </div>

      <div className={styles.card} aria-label="Training setup">
        <h3>Training setup</h3>
        <div className={styles.form}>
          <label className={styles.field}>
            Base model
            <select value={chosen} disabled={active} onChange={(event) => setModelId(event.target.value)}>
              {(models.data ?? []).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
          {field('epochs', 'Epochs')}
          {field('batchSize', 'Batch size')}
          {field('imageSize', 'Image size')}
        </div>
        <div className={styles.row}>
          <Button variant="primary" busy={start.isPending} disabled={Boolean(blocker)} title={blocker ?? undefined} onClick={() => start.mutate()}>
            Start training
          </Button>
          {blocker ? <span className={styles.hint}>{blocker}</span> : null}
        </div>
      </div>

      {shown ? (
        <div className={styles.card} aria-label="Training run">
          <h3>Progress</h3>
          <ProgressBar percent={shown.percent ?? 0} label={runLabel(shown, epochs)} done={shownStatus === 'COMPLETED'} />
          {shownStatus === 'FAILED' && shown.error ? (
            <p role="alert" className={styles.error}>
              {shown.error}
            </p>
          ) : null}
          <EpochChart epochs={epochs} />
          <div className={styles.row}>
            {isActiveRun(shown) && shownStatus !== 'CANCELLING' ? (
              <Button busy={cancel.isPending} onClick={() => cancel.mutate(shown.runId)}>
                Stop training
              </Button>
            ) : null}
            {shownStatus === 'COMPLETED' && shown.modelPath ? (
              <Button variant="primary" busy={download.isPending} onClick={() => download.mutate(shown.runId)}>
                Download model
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}

      {list.length > 0 ? (
        <div className={styles.card}>
          <h3>Recent runs</h3>
          <ul className={styles.history} aria-label="Recent runs">
            {list.map((run) => (
              <li key={run.runId}>
                <button type="button" aria-pressed={run.runId === shown?.runId} onClick={() => setPickedId(run.runId)}>
                  <Badge tone={toneOf(run.status)}>{run.status.toLowerCase()}</Badge>
                  <span>{run.modelId ?? 'model'}</span>
                  <span className={styles.hint}>{relativeTime(run.startedAt)}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <details className={styles.card}>
        <summary>Dataset files</summary>
        <DatasetBrowser jobId={jobId} />
      </details>
    </section>
  );
}
