import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { ChartLine, ChevronRight, CircleAlert, CircleCheck, CircleStop, Download, Info, Play, SlidersHorizontal, TriangleAlert, Upload } from 'lucide-react';
import { Field } from '@/shared/ui/Field.tsx';
import { Select } from '@/shared/ui/Select.tsx';
import '@/shared/ui/Table.css';
import '@/features/published/DatasetPage.css';
import { useEffect, useRef, useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { ComputeTargetPicker } from '@/features/compute/ComputeTargetPicker.tsx';
import { RunPlacementStatus } from '@/features/compute/RunPlacementStatus.tsx';
import { computeKeys, savedTargetsOptions, targetsOptions } from '@/features/compute/queries.ts';
import { DEVICE_REFUSAL_CODES, deviceRefusalLine } from '@/features/compute/deviceRefusal.ts';
import { parseTargetValue, shownTargetFor } from '@/features/compute/types.ts';
import { libraryKeys } from '@/features/library/queries.ts';
import { taskOf } from '@/features/published/compare/compare.ts';
import { Readiness } from '@/features/published/readiness/Readiness.tsx';
import { datasetOptions, datasetOutputsOptions, datasetVersionOptions, openLink, publishedKeys } from '@/features/published/queries.ts';
import { usePreferences, useUpdatePreferences, type Preferences } from '@/features/settings/preferences.ts';
import { firstPlaceFor } from '@/features/settings/runFirst.ts';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog.tsx';
import { Button } from '@/shared/ui/Button.tsx';
import { RunProgress } from '@/shared/ui/RunProgress.tsx';
import { useNow, waitingHint } from '@/shared/lib/coldStart.ts';
import { useJobRuns } from '@/features/runs/jobRuns.ts';
import { toast } from '@/shared/ui/toast.ts';
import { effectiveTier, tierHeld, useTierAllowed } from './entitlement.ts';
import { ModelLicence } from './ModelLicence.tsx';
import { LazyTrainingResults as TrainingResults } from './results/LazyTrainingResults.tsx';
import { defaultPreset, parametersForFamily, presetById, relativeTimeLine, shortCode, trainingContractOptions, type ContractLicence, type ContractParameter, type ContractPreset } from './contract.ts';
import { ParameterField } from './ParameterField.tsx';
import { PresetCards } from './PresetCards.tsx';
import { earlierValue, isActiveRun, trainingKeys, trainingModelsOptions, trainingRunOptions, trainingRunFrom, validateForm } from './runs.ts';
import './TrainPage.css';

type PresetId = NonNullable<NonNullable<Preferences['trainingDefaults']>['preset']>;

/** A value from the contract or the settings as the text a field shows. */
const asText = (value: unknown): string | undefined => (value == null ? undefined : String(value));

/** The value a parameter goes into the start body as: numbers for numbers, "auto" for an automatic learning rate. */
const wireValue = (parameter: ContractParameter, value: string): number | string => {
  if (parameter.type === 'choice') return value;
  if (parameter.type === 'autoFloat') return value === 'auto' ? 'auto' : Number(value);
  return Number(value);
};

/** The recommended value of a parameter, in words, for the "Recommended:" line under its field. */
function recommendedText(parameter: ContractParameter, preset: ContractPreset | undefined): string | undefined {
  const value = preset?.values[parameter.id];
  if (value == null) return undefined;
  if (parameter.type === 'choice') return parameter.choices.find((choice) => choice.id === value)?.label ?? asText(value);
  if (parameter.type === 'autoFloat') return value === 'auto' ? 'Automatic' : asText(value);
  return asText(value);
}

/**
 * Train a model on a dataset version: check what will be trained on, choose a base model and settings, start a run,
 * watch it, stop it, and download the weights. The page opens fresh: `?run=<output id>` names the session to show, and
 * `?from=<output id>` (Run again) pre-fills the form from an earlier output. The Setup column is rendered from the
 * training contract: its presets, its parameters and their bounds, so a new model family or parameter needs no change here.
 */
export function TrainPage() {
  // On /datasets/<dataset>/<version>/train the dataset and version are in the path, `from` names an earlier output to repeat and `run` names the session to show.
  const { datasetId, versionId } = useParams({ strict: false }) as { datasetId: string; versionId: string };
  const { from, run } = useSearch({ strict: false }) as { from?: string; run?: string };
  const navigate = useNavigate();
  const api = useApi();
  const queryClient = useQueryClient();
  const dataset = useQuery(datasetOptions(api, datasetId)).data;
  const version = useQuery(datasetVersionOptions(api, datasetId, versionId)).data;
  const models = useQuery(trainingModelsOptions(api));
  const contractQuery = useQuery(trainingContractOptions(api));
  const contract = contractQuery.data;
  const defaults = usePreferences().trainingDefaults;
  const savePreferences = useUpdatePreferences();
  // The settings of the output named by `from` (Run again), or else of the run being shown (`run`): a reload or a link to a run
  // must show the model and settings that run used, not the first model's. A fresh page copies no earlier run's settings.
  const outputs = useQuery(datasetOutputsOptions(api, datasetId, versionId)).data?.items;
  const earlier = outputs?.find((o) => o.outputId === (from ?? run));
  const earlierSettings = (earlier?.settings ?? {}) as Record<string, unknown>;

  // The run to show: the one named by `?run=` when it is a train output of this version, else none. An unknown `run` id shows the fresh page.
  const trainOutputs = (outputs ?? []).filter((o) => o.tool === 'train');
  const named = run ? trainOutputs.find((o) => o.outputId === run) ?? null : null;
  // The dataset's outputs carry no time left; the job's run list does, so read it while the named run is going.
  const namedActive = Boolean(named && isActiveRun({ status: named.state }));
  const namedJobRun = useJobRuns(named?.jobId ?? '', namedActive).runs.find((r) => namedActive && r.runId === named?.outputId) ?? null;
  const shown = trainingRunFrom(
    named
      ? { runId: named.outputId, state: named.state, percent: named.percent ?? 0, modelId: (named.settings as { modelId?: string }).modelId ?? null, error: named.error ?? null, startedAt: named.createdAt ?? null, finishedAt: named.endedAt ?? null, etaSeconds: namedJobRun?.etaSeconds ?? null, queuePosition: namedJobRun?.queuePosition ?? null }
      : null,
  );
  // Any active train run on the version: Start stays blocked while one is going, and the fresh page links to it.
  const activeRun = trainOutputs.find((o) => isActiveRun({ status: o.state })) ?? null;
  const refresh = () => queryClient.invalidateQueries({ queryKey: publishedKeys.outputs(datasetId, versionId) });
  const active = isActiveRun(shown);
  const waitingForWorker = shown ? ['QUEUED', 'STARTING'].includes(shown.status.toUpperCase()) : false;
  const waitingNow = useNow(waitingForWorker);
  const metrics = useQuery({ ...trainingRunOptions(api, shown?.runId ?? '', isActiveRun(shown)), enabled: Boolean(shown) });

  // The form: what I typed, else the earlier run's settings, else the chosen preset's values.
  // Once a preset is chosen explicitly (or Reset is pressed) the earlier-run layer is
  // skipped, so the form shows exactly the preset's values.
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [presetChoice, setPresetChoice] = useState<string | null>(null);
  const [explicitPreset, setExplicitPreset] = useState(false);
  const [modelId, setModelId] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const presetId = presetChoice ?? (typeof earlierSettings.preset === 'string' ? earlierSettings.preset : undefined) ?? defaults?.preset ?? defaultPreset(contract)?.id ?? null;
  const selectedPreset = presetById(contract, presetId);
  const baseline = defaultPreset(contract);
  // The models the account may use: a licensed model stays hidden until #212 gives the account an entitlement.
  // The effective tier is the stricter of the model's own tier and its family's tier; a model whose family the
  // contract does not name (or while the contract is unknown) has an unknown tier and stays hidden (#242).
  const tierAllowed = useTierAllowed();
  const modelList = (models.data ?? []).filter((m) => {
    const family = contract?.families.find((f) => f.id === m.family);
    return family != null && tierAllowed(effectiveTier(m.tier, family.tier));
  });
  type Model = (typeof modelList)[number];
  // The licence a model shows: the model's own when the catalogue overrides it, else its family's, else none.
  const effectiveLicence = (model: Model | undefined): ContractLicence | null => model?.licence ?? contract?.families.find((family) => family.id === model?.family)?.licence ?? null;
  // One option of the Base model list: the model's name, and its licence as a quiet second line.
  const modelOption = (model: Model) => {
    const licence = effectiveLicence(model);
    return { value: model.id, label: model.name, description: licence ? shortCode(licence.code) : 'Licence not recorded' };
  };
  // A model that is now hidden falls back to the first allowed one, so the earlier run's choice and the default are looked up in the filtered list.
  const earlierModel = modelList.find((m) => m.id === earlierSettings.modelId)?.id;
  const chosen = modelId ?? earlierModel ?? modelList[0]?.id ?? '';
  const chosenModel = modelList.find((m) => m.id === chosen);
  // The base models grouped by their family's task, in the contract's task order; a group with no models is not shown.
  const taskGroups = (contract?.tasks ?? [])
    .map((task) => ({
      label: task.label,
      options: modelList.filter((m) => contract?.families.find((f) => f.id === m.family)?.task === task.id).map(modelOption),
    }))
    .filter((group) => group.options.length > 0);
  // The grouped list is used only when it would show every model in two or more groups; otherwise the plain list.
  const grouped = taskGroups.length > 1 && taskGroups.reduce((count, group) => count + group.options.length, 0) === modelList.length;
  // The field hint is the chosen model's family help, falling back to the plain text when the family has none.
  const chosenFamily = contract?.families.find((f) => f.id === chosenModel?.family);
  const chosenLicence = effectiveLicence(chosenModel);
  // The first task's family keeps today's plain hint (detection looks as it always did); every other family says what it does.
  const familyHint = chosenFamily && chosenFamily.task !== contract?.tasks[0]?.id ? chosenFamily.help : undefined;
  // With no run yet, a family other than the first task's shows one empty state, not the first family's placeholder tiles and charts; detection looks as it always did.
  const emptyOtherFamily = !shown && familyHint != null;
  const familyParams = parametersForFamily(contract, chosenModel?.family);
  // The chosen preset with the values the contract overrides for the chosen model's family (the classifiers use image size 224 and batch 64, segmentation batch 8, RF-DETR batch 4).
  const familyOverrides = selectedPreset?.overrides[chosenModel?.family ?? ''];
  const effectivePreset: ContractPreset | undefined =
    selectedPreset && familyOverrides != null && typeof familyOverrides === 'object'
      ? { ...selectedPreset, values: { ...selectedPreset.values, ...(familyOverrides as ContractPreset['values']) } }
      : selectedPreset;
  const plainParams = familyParams.filter((parameter) => !parameter.advanced);
  const advancedParams = familyParams.filter((parameter) => parameter.advanced);
  const values: Record<string, string> = {};
  for (const parameter of familyParams) {
    values[parameter.id] =
      typed[parameter.id] ??
      (explicitPreset ? undefined : asText(earlierValue(earlierSettings, parameter))) ??
      asText(effectivePreset?.values[parameter.id]) ??
      asText(parameter.default) ??
      '';
  }
  const errors = validateForm(values, familyParams);
  // A value that differs from the chosen preset's makes the form "Custom (from …)".
  const isCustom =
    effectivePreset != null &&
    familyParams.some((parameter) => {
      const presetValue = asText(effectivePreset.values[parameter.id]);
      return presetValue != null && values[parameter.id] !== presetValue;
    });

  // Where to run: the saved choice for training, else the server's default. The picker is hidden
  // entirely when the user has no machines (a link leads to Linked Resources).
  const targets = useQuery(targetsOptions(api, 'training.run'));
  const saved = useQuery(savedTargetsOptions(api));
  const preferences = usePreferences();
  const savedTargets = saved.data ?? {};
  const [targetChoice, setTargetChoice] = useState<string | null>(null);
  // The refusal the server sent for the pinned GPU, shown under the picker; it goes as soon as
  // the person picks anything, because the new choice is the answer to it.
  const [startError, setStartError] = useState<string | null>(null);
  const pickTarget = (next: string) => {
    setStartError(null);
    setTargetChoice(next);
  };
  const hasMachines = (targets.data?.targets ?? []).some((t) => t.type === 'machine');
  // Loading means the first try: a later try after a failure puts the query back to pending, and that must not change the buttons.
  const placeLoading = (targets.isPending && targets.errorUpdateCount === 0) || (saved.isPending && saved.errorUpdateCount === 0);
  // Without the targets list the picker is not shown, so only a saved cloud (or nothing saved) may be sent.
  const placeUnknown = !targets.data && (!saved.data || (savedTargets['training.run'] ?? 'cloud') !== 'cloud');
  // The value that is shown and sent: the remembered one while it is valid, else a valid fallback.
  const targetValueNow = shownTargetFor(targets.data, targetChoice ?? firstPlaceFor(preferences.runFirst, targets.data) ?? savedTargets['training.run'] ?? targets.data?.default ?? 'cloud');
  // The preset that trains longest (the contract's relative times): on a Cloud GPU it asks once before starting.
  const longPreset = selectedPreset != null && baseline != null && selectedPreset.relativeTime != null && baseline.relativeTime != null && selectedPreset.relativeTime > baseline.relativeTime;
  const needsConfirm = longPreset && targetValueNow === 'cloud';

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
            ...(selectedPreset?.id ? { preset: selectedPreset.id } : {}),
            parameters: Object.fromEntries(familyParams.map((parameter) => [parameter.id, wireValue(parameter, values[parameter.id] ?? '')])),
            target: parseTargetValue(targetValueNow),
          },
        })
      ).data!;
    },
    // A refusal for the pinned GPU is shown under the picker, not as the generic toast.
    meta: { inlineCodes: DEVICE_REFUSAL_CODES },
    onMutate: () => setStartError(null),
    onError: (error) => {
      const line = deviceRefusalLine(error, targets.data, targetValueNow);
      if (line) {
        setStartError(line);
        // The refusal is final for that choice: the next try (another GPU) is a new attempt, so a new key.
        attemptKey.current = null;
        // The list may show the GPU's new state (busy, turned off, gone) once it is read again.
        void queryClient.invalidateQueries({ queryKey: computeKeys.targets('training.run') });
      }
    },
    onSuccess: async (started) => {
      attemptKey.current = null;
      setStartError(null);
      // Wait for the outputs list, so the new run is known (and Start blocked) when the page switches to it.
      await refresh();
      toast.info('Training started.', `training-${started.runId}`);
      // Name the new session in the address, so a refresh stays on it.
      void navigate({ to: '/datasets/$datasetId/$versionId/$optionId', params: { datasetId, versionId, optionId: 'train' }, search: { run: started.runId }, replace: true });
    },
  });

  const cancel = useMutation({
    mutationFn: async (runId: string) => (await api.POST('/api/v1/training-runs/{run_id}/cancel', { params: { path: { run_id: runId } } })).data,
    onSuccess: () => void refresh(),
  });

  // A finished model stays out of the Models list until it is published; publishing is one way.
  const publish = useMutation({
    mutationFn: async (runId: string) => (await api.POST('/api/v1/training-runs/{run_id}/publish', { params: { path: { run_id: runId } } })).data,
    onSuccess: async (_data, runId) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: trainingKeys.run(runId) }),
        queryClient.invalidateQueries({ queryKey: libraryKeys.models }),
        queryClient.invalidateQueries({ queryKey: trainingKeys.models }),
      ]);
      toast.success('Model published.', `published-${runId}`);
    },
    // The generic error toast comes from the query client; the run is read again so the banner shows what the server holds now.
    onError: (_error, runId) => void queryClient.invalidateQueries({ queryKey: trainingKeys.run(runId) }),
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

  const blocker = activeRun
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
  const totalEpochs = Number(values['epochs']) || 0;
  const statusText =
    shownStatus === 'COMPLETED' ? 'Done' : shownStatus === 'FAILED' ? 'Failed' : shownStatus === 'CANCELLED' ? 'Stopped' : shownStatus === 'CANCELLING' ? 'Stopping' : shown ? (shownStatus === 'PREPARING' ? 'Preparing' : 'Running') : 'Not started';
  const preparing = shownStatus === 'PREPARING';
  const finished = shownStatus === 'COMPLETED';
  // The finished banner offers the comparison when the version holds another finished training run of the shown
  // run's task and a tier the account holds (the task from the output's settings, as the Compare runs page reads it).
  const shownTask = taskOf(named?.settings);
  const canCompare = finished && trainOutputs.some((o) => o.outputId !== named?.outputId && o.state.toUpperCase() === 'COMPLETED' && taskOf(o.settings) === shownTask && tierHeld(o.settings, models.data ?? [], contract, tierAllowed));

  // Choosing a preset fills every field with its values; the choice is remembered like the other defaults.
  const choosePreset = (id: string) => {
    setPresetChoice(id);
    setExplicitPreset(true);
    setTyped({});
    savePreferences.mutate({ trainingDefaults: { preset: id as PresetId } });
  };

  const field = (parameter: ContractParameter) => (
    <ParameterField
      key={parameter.id}
      parameter={parameter}
      value={values[parameter.id] ?? ''}
      recommended={recommendedText(parameter, effectivePreset)}
      error={errors[parameter.id]}
      disabled={active}
      onChange={(next) => setTyped((prev) => ({ ...prev, [parameter.id]: next }))}
    />
  );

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
          <Button variant="primary" icon={<Play />} busy={start.isPending} disabled={Boolean(blocker) || placeLoading || placeUnknown} title={blocker ?? undefined} onClick={() => (needsConfirm ? setConfirmOpen(true) : start.mutate())}>
            Start training
          </Button>
        </div>
      </header>

      {activeRun && shown?.runId !== activeRun.outputId ? (
        <div className="train-banner" role="status">
          <Info aria-hidden="true" />
          <span>
            <strong>A training run is already in progress.</strong>
          </span>
          <span className="train-banner-actions">
            <Link to="/datasets/$datasetId/$versionId/$optionId" params={{ datasetId, versionId, optionId: 'train' }} search={{ run: activeRun.outputId }} className="btn btn-sm">
              Open the running session
            </Link>
          </span>
        </div>
      ) : null}

      {finished && shown ? (
        <div className="train-banner ok" role="status">
          <CircleCheck aria-hidden="true" />
          <span>
            <strong>Training complete.</strong>
          </span>
          <span className="train-banner-actions">
            <Button size="sm" icon={<Download />} disabled={!metrics.data?.modelPath} busy={download.isPending} onClick={() => download.mutate(shown.runId)}>
              Download model
            </Button>
            {metrics.data?.published === false ? (
              <Button variant="primary" size="sm" icon={<Upload />} busy={publish.isPending} onClick={() => publish.mutate(shown.runId)}>
                Publish
              </Button>
            ) : (
              <Link to="/models/$runId" params={{ runId: shown.runId }} className="btn btn-primary btn-sm">
                Open the model
              </Link>
            )}
            {canCompare ? (
              <Link to="/datasets/$datasetId/$versionId/$optionId" params={{ datasetId, versionId, optionId: 'experiment' }} search={{ pick: shown.runId }} className="btn btn-sm">
                Compare with other runs
              </Link>
            ) : null}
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
          <div className="box-body train-setup" data-locked={active || undefined}>
            <Readiness key={versionId} variant="line" items={version?.readiness} datasetId={datasetId} versionId={versionId} />
            {(contract?.presets ?? []).length > 0 ? (
              <PresetCards
                value={presetId ?? ''}
                onChange={choosePreset}
                label="Preset"
                custom={
                  isCustom && selectedPreset ? (
                    <span className="preset-custom">
                      Custom (from {selectedPreset.label}){' '}
                      <button type="button" onClick={() => { setTyped({}); setExplicitPreset(true); }}>
                        Reset to {selectedPreset.label}
                      </button>
                    </span>
                  ) : undefined
                }
                cards={(contract?.presets ?? []).map((preset) => ({
                  id: preset.id,
                  label: preset.label,
                  description: (
                    <>
                      {preset.help}
                      {relativeTimeLine(preset, baseline) ? <span className="preset-time">{relativeTimeLine(preset, baseline)}</span> : null}
                    </>
                  ),
                  disabled: active,
                }))}
              />
            ) : null}
            {needsConfirm && selectedPreset && baseline ? (
              <p className="preset-note" role="status">
                <TriangleAlert aria-hidden="true" />
                <span>
                  {selectedPreset.label} on Cloud GPU can use up to {selectedPreset.relativeTime} times the GPU time of {baseline.label}.
                </span>
              </p>
            ) : null}
            <Field label="Base model" hint={familyHint || 'The weights to fine-tune'}>
              <Select
                aria-label="Base model"
                value={chosen}
                disabled={active || modelList.length === 0}
                onChange={setModelId}
                options={modelList.map(modelOption)}
                groups={grouped ? taskGroups : undefined}
              />
            </Field>
            <ModelLicence licence={chosenLicence} contract={contract} loading={models.isPending || contractQuery.isPending} failed={models.isError} />
            {plainParams.map(field)}
            {split.train != null && split.val != null ? (
              <p className="train-split">
                <Info aria-hidden="true" />
                <span>
                  Validation: {split.val} of {split.train + split.val} frames, set by the dataset
                </span>
                <Link to="/datasets/$datasetId" params={{ datasetId }} search={{ version: versionId }}>
                  Open dataset
                </Link>
              </p>
            ) : null}
            {advancedParams.length > 0 ? (
              <details className="advanced">
                <summary>
                  <ChevronRight aria-hidden="true" />
                  Advanced <span className="muted">{advancedParams.map((parameter) => parameter.label).join(', ')}</span>
                </summary>
                <div className="advanced-body">{advancedParams.map(field)}</div>
              </details>
            ) : null}
            {hasMachines ? (
              <div className="field">
                <span className="field-label">Where to run</span>
                <ComputeTargetPicker kind="training.run" value={targetValueNow} onChange={pickTarget} disabled={active} startError={startError} />
              </div>
            ) : targets.isSuccess ? (
              <Link to="/settings/machines" className="compute-run-own-gpu">
                Run on your own GPU
              </Link>
            ) : null}
            {blocker && !activeRun ? <p className="muted train-blocker">{blocker}</p> : null}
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
            {shown ? <RunProgress run={{ state: shown.status, stage: preparing ? 'preparing' : 'training', percent: shown.percent ?? 0, error: shown.error, etaSeconds: shown.etaSeconds, queuePosition: shown.queuePosition, startedAt: shown.startedAt }} title="Training" /> : emptyOtherFamily ? null : <p className="muted">No run yet. Choose the settings and start training.</p>}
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
            {emptyOtherFamily ? (
              <div className="res">
                <div className="res-empty" role="status" style={{ minHeight: 220 }}>
                  <strong>No run yet</strong>
                  <span>Choose the settings and start training. The scores, three charts and the confusion matrix appear here while it trains.</span>
                </div>
              </div>
            ) : (
              <TrainingResults
              contract={contract}
              epochs={epochs}
              bestEpoch={metrics.data?.bestEpoch}
              documents={metrics.data?.documents}
              running={active}
              totalEpochs={totalEpochs}
              family={metrics.data?.family}
              samplePredictions={metrics.data?.samplePredictions}
              cropSummary={metrics.data?.cropSummary}
              sampleMasks={metrics.data?.sampleMasks}
              sampleMasksListed={metrics.data?.sampleMasksListed}
              sampleClasses={metrics.data?.sampleClasses}
              sampleClassesListed={metrics.data?.sampleClassesListed}
              runId={shown?.runId ?? ''}
              />
            )}
          </div>
        </section>
      </div>

      {confirmOpen && selectedPreset && baseline ? (
        <ConfirmDialog
          title="Start a long cloud run?"
          confirmLabel="Start training"
          busy={start.isPending}
          onConfirm={() => {
            setConfirmOpen(false);
            start.mutate();
          }}
          onCancel={() => setConfirmOpen(false)}
        >
          <p>
            {selectedPreset.label} can train for up to {asText(selectedPreset.values['epochs'])} epochs on a Cloud GPU. That can use up to {selectedPreset.relativeTime} times the GPU time of {baseline.label}, and it counts towards your cloud runs.
          </p>
          <p className="muted">Training stops early if the model stops improving. You can stop it yourself at any time.</p>
        </ConfirmDialog>
      ) : null}
    </section>
  );
}
