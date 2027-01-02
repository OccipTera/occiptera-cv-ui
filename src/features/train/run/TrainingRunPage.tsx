import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from '@tanstack/react-router';
import { CircleAlert, Cpu, Download, Pencil, RotateCw, Square, Upload } from 'lucide-react';
import { useMemo, useRef } from 'react';
import { HeaderAction, HeaderTitle } from '@/app/frame.tsx';
import { useApi } from '@/app/services.tsx';
import { RunPlacementStatus } from '@/features/compute/RunPlacementStatus.tsx';
import { taskOf } from '@/features/published/compare/compare.ts';
import { datasetOutputsOptions, openLink } from '@/features/published/queries.ts';
import { useJobRuns } from '@/features/runs/jobRuns.ts';
import { runsListOptions } from '@/features/runs/runsList.ts';
import { formatDuration, formatEta, relativeTime } from '@/shared/lib/format.ts';
import { useNow } from '@/shared/lib/coldStart.ts';
import { isApiError } from '@/shared/api/problem.ts';
import { Button } from '@/shared/ui/Button.tsx';
import { EmptyState } from '@/shared/ui/EmptyState.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { StatusBadge } from '@/shared/ui/StatusBadge.tsx';
import type { StatusKey } from '@/shared/ui/status.ts';
import { toast } from '@/shared/ui/toast.ts';
import { tierHeld, useTierAllowed } from '../entitlement.ts';
import { parametersForFamily, trainingContractOptions } from '../contract.ts';
import { earlierValue, trainingModelsOptions } from '../runs.ts';
import { LazyTrainingResults as TrainingResults } from '../results/LazyTrainingResults.tsx';
import { failureAdvice } from './failure.ts';
import { Output } from './output/Output.tsx';
import { MOVING, phaseOf, runDetailOptions, runPageKeys, runVersionOptions, type Phase } from './queries.ts';
import { SettingsPanel } from './SettingsPanel.tsx';
import './run.css';

/** The message a failed command shows: the API's own words when there are any, a plain sentence otherwise. */
const failureMessage = (error: unknown, fallback: string): string => (isApiError(error) || error instanceof Error ? error.message : fallback);

/** The badge each phase wears, and the word beside it: never colour alone. */
const BADGE: Record<Phase, { status: StatusKey; word: string }> = {
  queued: { status: 'queued', word: 'Queued' },
  preparing: { status: 'running', word: 'Preparing' },
  training: { status: 'running', word: 'Training' },
  stopping: { status: 'running', word: 'Stopping' },
  finished: { status: 'ready', word: 'Finished' },
  failed: { status: 'failed', word: 'Failed' },
  stopped: { status: 'stopped', word: 'Stopped' },
  unknown: { status: 'draft', word: 'Unknown' },
};

/** One fact of the progress card: its label and its value, both in the run's own words. */
type Fact = { key: string; value: string };

const secondsBetween = (from: string | null, to: string | null): number | null => {
  const a = Date.parse(from ?? '');
  const b = Date.parse(to ?? '');
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return null;
  return (b - a) / 1000;
};

/**
 * The training run page: every state of one run from queued to ended, with the buttons the state allows.
 * The settings panel and the Output dock come in the next piece; the slot for the panel is left here.
 */
export function TrainingRunPage() {
  const { runId } = useParams({ strict: false }) as { runId: string };
  const api = useApi();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const detail = useQuery(runDetailOptions(api, runId));
  const phase: Phase = phaseOf(detail.data?.status);
  const moving = MOVING.has(phase);
  const now = useNow(moving);
  const models = useQuery(trainingModelsOptions(api));
  const contract = useQuery(trainingContractOptions(api)).data;
  const tierAllowed = useTierAllowed();
  // The run's own row in the runs list: only a fallback for the dataset and version names, which the version
  // lookup may not carry; the list only names its newest runs, so it is never the source of the dataset id.
  const row = useInfiniteQuery(runsListOptions(api, { kind: ['training'], dataset: '', status: '' }));
  const mine = useMemo(() => (row.data?.pages.flatMap((page) => page.items) ?? []).find((run) => run.runId === runId) ?? null, [row.data, runId]);
  // The run's version, read from the job's version route: the dataset id comes from here, so an older run the
  // list no longer carries keeps its "on ..." line, the Compare link and Train again.
  const version = useQuery(runVersionOptions(api, detail.data?.jobId ?? '', detail.data?.versionId ?? ''));
  const datasetId = version.data?.datasetId ?? null;
  const versionId = detail.data?.versionId ?? mine?.versionId ?? null;
  // The job's run list carries the time left and the place in the queue, which the run detail does not.
  const jobRun = useJobRuns(detail.data?.jobId ?? '', moving).runs.find((run) => run.runId === runId) ?? null;
  const outputs = useQuery({ ...datasetOutputsOptions(api, datasetId ?? '', versionId ?? ''), enabled: Boolean(datasetId && versionId) });
  const trainOutputs = (outputs.data?.items ?? []).filter((output) => output.tool === 'train');
  // The finished run offers the comparison when its version holds another finished run of the same task and a tier the account holds.
  const shownTask = taskOf(detail.data?.settings);
  const canCompare =
    phase === 'finished' &&
    trainOutputs.some(
      (output) => output.outputId !== runId && output.state.toUpperCase() === 'COMPLETED' && taskOf(output.settings) === shownTask && tierHeld(output.settings, models.data ?? [], contract, tierAllowed),
    );

  const cancel = useMutation({
    mutationFn: async () => (await api.POST('/api/v1/training-runs/{run_id}/cancel', { params: { path: { run_id: runId } } })).data,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: runPageKeys.run(runId) });
      void queryClient.invalidateQueries({ queryKey: ['activity'] });
    },
    onError: (error) => toast.error(failureMessage(error, 'Stop failed.')),
  });
  const publish = useMutation({
    mutationFn: async () => (await api.POST('/api/v1/training-runs/{run_id}/publish', { params: { path: { run_id: runId } } })).data,
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: runPageKeys.run(runId) }),
        queryClient.invalidateQueries({ queryKey: ['models'] }),
        queryClient.invalidateQueries({ queryKey: ['catalog', 'training-models'] }),
      ]);
    },
    onError: (error) => toast.error(failureMessage(error, 'Publish failed.')),
  });
  const download = useMutation({
    mutationFn: async () => {
      const { data } = await api.GET('/api/v1/training-runs/{run_id}/artifacts/model', {
        params: { path: { run_id: runId }, query: { redirect: false } },
        parseAs: 'json',
      });
      const url = (data as { url?: string } | undefined)?.url;
      if (!url) throw new Error('No download link came back.');
      return url;
    },
    onSuccess: openLink,
    onError: (error) => toast.error(failureMessage(error, 'Download failed.')),
  });
  // Train again: the same start the Train page makes, with this run's own settings; one key per attempt.
  const attemptKey = useRef<string | null>(null);
  const trainAgain = useMutation({
    mutationFn: async () => {
      attemptKey.current ??= crypto.randomUUID();
      const placement = detail.data?.placement ?? null;
      return (
        await api.POST('/api/v1/datasets/{dataset_id}/versions/{version_id}/training-runs', {
          params: { path: { dataset_id: datasetId ?? '', version_id: versionId ?? '' }, header: { 'Idempotency-Key': attemptKey.current } },
          body: {
            modelId: detail.data?.modelId ?? '',
            ...(detail.data?.settings?.preset != null ? { preset: String(detail.data.settings.preset) } : {}),
            ...(detail.data?.settings?.parameters != null && typeof detail.data.settings.parameters === 'object'
              ? { parameters: detail.data.settings.parameters as Record<string, number | string> }
              : {}),
            target: placement?.type === 'machine' ? { type: 'machine', ...(placement.machineId ? { machineId: placement.machineId } : {}), ...(placement.deviceId ? { deviceId: placement.deviceId } : {}) } : { type: 'cloud' },
          },
        })
      ).data!;
    },
    onSuccess: (started) => {
      attemptKey.current = null;
      void queryClient.invalidateQueries({ queryKey: ['activity'] });
      void navigate({ to: '/runs/$runId', params: { runId: started.runId } });
    },
    onError: (error) => {
      // The refusal is final for that attempt: the next try is a new one, so a new key.
      attemptKey.current = null;
      toast.error(failureMessage(error, 'Train again failed.'));
    },
  });

  const run = detail.data;
  // The settings panel: the run's own settings, read the way the Train page reads an earlier run's, so the
  // panel shows what the run used and "Change and train again" opens the Train page with these settings.
  const settings = run?.settings ?? {};
  const familyParams = parametersForFamily(contract, run?.metrics.family);
  const paramValues: Record<string, string> = {};
  for (const parameter of familyParams) {
    const value = earlierValue(settings, parameter);
    if (value != null) paramValues[parameter.id] = String(value);
  }
  const modelName = run?.modelId ? (models.data?.find((model) => model.id === run.modelId)?.name ?? run.modelId) : null;
  const placement = run?.placement;
  const where =
    placement?.type === 'machine'
      ? [
          { key: 'GPU', value: placement.deviceName ?? 'GPU' },
          { key: 'Machine', value: placement.machineName ?? 'your machine' },
        ]
      : [
          { key: 'GPU', value: 'Cloud GPU' },
          { key: 'Machine', value: 'OccipTera cloud' },
        ];
  const ended = phase === 'finished' || phase === 'failed' || phase === 'stopped';
  const changeAgain = ended ? (
    datasetId && versionId ? (
      <Link to="/datasets/$datasetId/$versionId/$optionId" params={{ datasetId, versionId, optionId: 'train' }} search={{ run: runId }} className="btn btn-secondary setpanel-again">
        <Pencil aria-hidden="true" />
        Change and train again
      </Link>
    ) : (
      <Button disabled title="The run does not name its dataset and version.">
        Change and train again
      </Button>
    )
  ) : null;
  const percent = run ? Math.max(0, Math.min(100, Math.round(run.percent))) : 0;
  const epochs = run?.metrics.epochs ?? [];
  const totalEpochs = (() => {
    const parameters = run?.settings?.parameters;
    const raw = parameters != null && typeof parameters === 'object' ? (parameters as Record<string, unknown>)['epochs'] : run?.settings?.['epochs'];
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : 0;
  })();
  const facts: Fact[] = [];
  if (phase === 'queued') {
    if (totalEpochs > 0) facts.push({ key: 'Next', value: `Training, ${totalEpochs} epochs` });
  } else if (phase === 'preparing') {
    facts.push({ key: 'Dataset', value: 'Downloading' });
    if (totalEpochs > 0) facts.push({ key: 'Next', value: `Training, ${totalEpochs} epochs` });
  } else if (phase === 'training') {
    const elapsed = secondsBetween(run?.startedAt ?? null, new Date(now).toISOString());
    if (elapsed != null) facts.push({ key: 'Elapsed', value: formatDuration(elapsed) });
    const left = formatEta(jobRun?.etaSeconds ?? null);
    if (left) facts.push({ key: 'Time left', value: left });
    if (run?.metrics.bestEpoch != null) facts.push({ key: 'Best so far', value: `Epoch ${run.metrics.bestEpoch}` });
  } else if (phase === 'finished') {
    const took = secondsBetween(run?.startedAt ?? null, run?.finishedAt ?? null);
    if (took != null) facts.push({ key: 'Took', value: formatDuration(took) });
    if (run?.metrics.bestEpoch != null) facts.push({ key: 'Best epoch', value: String(run.metrics.bestEpoch) });
    if (run?.finishedAt) facts.push({ key: 'Finished', value: relativeTime(run.finishedAt, now) });
  } else if (phase === 'stopped') {
    const ran = secondsBetween(run?.startedAt ?? null, run?.finishedAt ?? null);
    if (ran != null) facts.push({ key: 'Ran for', value: formatDuration(ran) });
    if (run?.metrics.bestEpoch != null) facts.push({ key: 'Best epoch', value: String(run.metrics.bestEpoch) });
  }
  const heading =
    phase === 'queued'
      ? 'Queued'
      : phase === 'preparing'
        ? 'Preparing the images'
        : phase === 'training'
          ? epochs.length === 0
            ? 'Starting training'
            : totalEpochs > 0
              ? `Epoch ${epochs.length} of ${totalEpochs}`
              : `Epoch ${epochs.length}`
          : phase === 'stopping'
            ? 'Stopping'
            : phase === 'finished'
              ? `${epochs.length} epochs finished`
              : phase === 'stopped'
                ? totalEpochs > 0
                  ? `Stopped at epoch ${epochs.length} of ${totalEpochs}`
                  : `Stopped at epoch ${epochs.length}`
                : 'Status unknown';

  const buttons = (
    <>
      {phase === 'queued' || phase === 'preparing' || phase === 'training' ? (
        <Button icon={<Square />} busy={cancel.isPending} onClick={() => cancel.mutate()}>
          Stop
        </Button>
      ) : null}
      {phase === 'finished' ? (
        <>
          {canCompare ? (
            <Link to="/runs" search={{ kind: 'training', status: 'finished', dataset: datasetId ?? '', pick: runId }} className="btn btn-secondary">
              Compare
            </Link>
          ) : null}
          <Button icon={<Download />} disabled={!run?.modelPath} busy={download.isPending} onClick={() => download.mutate()}>
            Download
          </Button>
          {run?.published === false ? (
            <Button variant="primary" icon={<Upload />} busy={publish.isPending} onClick={() => publish.mutate()}>
              Publish model
            </Button>
          ) : (
            <Link to="/models/$runId" params={{ runId }} className="btn btn-primary">
              Open model
            </Link>
          )}
        </>
      ) : null}
      {phase === 'failed' || phase === 'stopped' ? (
        <Button
          variant="primary"
          icon={<RotateCw />}
          busy={trainAgain.isPending}
          disabled={!datasetId || !versionId || !run?.modelId}
          title={!datasetId || !versionId || !run?.modelId ? 'The run does not name its dataset and version.' : undefined}
          onClick={() => trainAgain.mutate()}
        >
          Train again
        </Button>
      ) : null}
    </>
  );

  return (
    <section className="view run-view">
      <HeaderTitle title={modelName ?? run?.modelId ?? runId} trail={{ label: 'Runs', link: { to: '/runs' } }} />
      <HeaderAction>{buttons}</HeaderAction>
      <div className="run-content">
        {detail.isPending ? (
          <Skeleton shape="lines" count={4} label="Loading the run" />
        ) : detail.isError ? (
          <section className="box run-missing" role="alert">
            <EmptyState
              icon={<CircleAlert size={28} />}
              action={
                isApiError(detail.error) && detail.error.status === 404 ? (
                  <Link to="/runs" className="btn btn-primary">
                    All runs
                  </Link>
                ) : (
                  <Button onClick={() => void detail.refetch()}>Retry</Button>
                )
              }
            >
              {isApiError(detail.error) && detail.error.status === 404 ? 'This run was not found.' : isApiError(detail.error) ? detail.error.message : 'The run could not be read.'}
            </EmptyState>
          </section>
        ) : (
          <>
            <div className="run-scroll">
            <div className="run-status-line" role="status">
              <StatusBadge status={BADGE[phase].status} label={BADGE[phase].word} />
              {datasetId ? (
                <span className="muted">
                  on{' '}
                  <Link to="/datasets/$datasetId" params={{ datasetId }} search={{ version: versionId ?? undefined }}>
                    {[version.data?.datasetName ?? mine?.datasetName, version.data?.name ?? mine?.versionName].filter(Boolean).join(' ')}
                  </Link>
                </span>
              ) : null}
            </div>
            <div className="run-top">
              {phase === 'failed' ? (
                <section className="box run-fail" aria-label="Why it failed">
                  <div className="run-fail-head">
                    <CircleAlert aria-hidden="true" />
                    <h2>{run?.error?.trim() ? run.error : 'Training failed.'}</h2>
                  </div>
                  {failureAdvice(run?.error) ? <p className="run-fail-fix">{failureAdvice(run?.error)}</p> : null}
                </section>
              ) : (
                <section className="box run-card" aria-label="Progress">
                  <div className="run-card-head">
                    <h2>{heading}</h2>
                    <span className="run-percent">{percent}%</span>
                  </div>
                  <div className="run-bar" role="progressbar" aria-label="Training" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
                    <div className={`run-bar-fill${phase === 'finished' ? ' run-bar-fill--done' : phase === 'stopped' ? ' run-bar-fill--stopped' : ''}`} style={{ width: `${percent}%` }} />
                  </div>
                  {facts.length > 0 ? (
                    <dl className="run-facts">
                      {facts.map((fact) => (
                        <div key={fact.key}>
                          <dt>{fact.key}</dt>
                          <dd>{fact.value}</dd>
                        </div>
                      ))}
                    </dl>
                  ) : null}
                </section>
              )}
              <section className="box run-card run-machine" aria-label="Machine">
                <div className="run-machine-line">
                  <Cpu aria-hidden="true" />
                  <b>{run?.placement?.type === 'machine' ? (run.placement.deviceName ?? 'GPU') : 'Cloud GPU'}</b>
                  <span className="muted">{run?.placement?.type === 'machine' ? (run.placement.machineName ?? 'your machine') : 'OccipTera cloud'}</span>
                </div>
              </section>
            </div>
            {phase === 'queued' && run?.placement?.type === 'machine' && run?.jobId ? (
              <RunPlacementStatus
                jobId={run.jobId}
                run={{ runId, state: run.status, placement: run.placement, waiting: run.waiting, queuePosition: jobRun?.queuePosition ?? null }}
                title="Training"
                onCancel={() => cancel.mutate()}
                cancelling={cancel.isPending}
              />
            ) : null}
            {phase === 'queued' || phase === 'preparing' ? (
              <section className="box run-later" aria-label="Scores and charts">
                <strong>Scores and charts appear after the first epoch</strong>
                <span>You can leave this page. The run is listed in Runs.</span>
              </section>
            ) : (
              <TrainingResults
                contract={contract}
                epochs={epochs}
                bestEpoch={run?.metrics.bestEpoch}
                documents={run?.metrics.documents}
                running={moving}
                totalEpochs={totalEpochs}
                family={run?.metrics.family}
                samplePredictions={run?.metrics.samplePredictions}
                cropSummary={run?.metrics.cropSummary}
                sampleMasks={run?.metrics.sampleMasks}
                sampleMasksListed={run?.metrics.sampleMasksListed}
                sampleClasses={run?.metrics.sampleClasses}
                sampleClassesListed={run?.metrics.sampleClassesListed}
                runId={runId}
              />
            )}
            </div>
            <Output key={runId} jobId={run?.jobId ?? ''} run={{ runId, failed: phase === 'failed', running: moving }} />
          </>
        )}
      </div>
      {detail.data ? (
        <SettingsPanel
          locked
          title="Settings used"
          parameters={familyParams}
          values={paramValues}
          presets={contract?.presets ?? []}
          preset={typeof settings.preset === 'string' ? settings.preset : null}
          model={modelName}
          where={where}
          footer={changeAgain}
        />
      ) : null}
    </section>
  );
}
