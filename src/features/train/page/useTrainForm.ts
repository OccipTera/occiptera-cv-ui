import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { computeKeys, savedTargetsOptions, targetsOptions } from '@/features/compute/queries.ts';
import { DEVICE_REFUSAL_CODES, deviceRefusalLine } from '@/features/compute/deviceRefusal.ts';
import { parseTargetValue, shownTargetFor } from '@/features/compute/types.ts';
import { publishedKeys } from '@/features/published/queries.ts';
import { usePreferences, useUpdatePreferences, type Preferences } from '@/features/settings/preferences.ts';
import { toast } from '@/shared/ui/toast.ts';
import { effectiveTier, useTierAllowed } from '../entitlement.ts';
import { defaultPreset, parametersForFamily, presetById, trainingContractOptions, type ContractLicence, type ContractParameter, type ContractPreset, type TrainingContract } from '../contract.ts';
import { earlierValue, trainingModelsOptions, validateForm } from '../runs.ts';

type PresetId = NonNullable<NonNullable<Preferences['trainingDefaults']>['preset']>;

/** One catalogue model as the form reads it (the schema in `runs.ts`); `hint` is optional, so the UI works without it. */
export interface TrainModel {
  id: string;
  name: string;
  family?: string;
  tier?: 'free' | 'licensed';
  licence?: ContractLicence | null;
  hint?: string | null;
}

/** A value from the contract or the settings as the text a field shows. */
const asText = (value: unknown): string | undefined => (value == null ? undefined : String(value));

/** The value a parameter goes into the start body as: numbers for numbers, "auto" for an automatic learning rate. */
const wireValue = (parameter: ContractParameter, value: string): number | string => {
  if (parameter.type === 'choice') return value;
  if (parameter.type === 'autoFloat') return value === 'auto' ? 'auto' : Number(value);
  return Number(value);
};

/** The recommended value of a parameter, in words, for the "Recommended:" line under its field. */
export function recommendedText(parameter: ContractParameter, preset: ContractPreset | undefined): string | undefined {
  const value = preset?.values[parameter.id];
  if (value == null) return undefined;
  if (parameter.type === 'choice') return parameter.choices.find((choice) => choice.id === value)?.label ?? asText(value);
  if (parameter.type === 'autoFloat') return value === 'auto' ? 'Automatic' : asText(value);
  return asText(value);
}

/** The GPU name without the vendor prefix, the rule the compute picker uses for a machine's GPUs. */
const shortDeviceName = (name: string): string => name.replace(/^(NVIDIA\s+)?GeForce\s+/i, '');

export interface TrainForm {
  contract: TrainingContract | undefined;
  contractFailed: boolean;
  contractLoading: boolean;
  modelsLoading: boolean;
  modelsFailed: boolean;
  /** The models the account may use: a licensed model stays hidden until #212 gives the account an entitlement. */
  modelList: TrainModel[];
  /** The allowed models grouped by their family's task, in the contract's task order; a group with no models is not shown. */
  taskGroups: Array<{ label: string; models: TrainModel[] }>;
  chosen: string;
  chosenModel: TrainModel | undefined;
  /** The licence a model shows: the model's own when the catalogue overrides it, else its family's, else none. */
  licenceOf: (model: TrainModel | undefined) => ContractLicence | null;
  /** The chosen model's family help, when its family is not the first task's; the page falls back to the plain hint. */
  familyHint: string | undefined;
  familyParams: ContractParameter[];
  values: Record<string, string>;
  errors: Partial<Record<string, string>>;
  /** True when a value differs from the chosen preset's, so the form reads "Custom, from …". */
  isCustom: boolean;
  presetId: string | null;
  selectedPreset: ContractPreset | undefined;
  /** The chosen preset with the contract's per-family overrides applied, for the "Recommended:" lines. */
  effectivePreset: ContractPreset | undefined;
  baseline: ContractPreset | undefined;
  /** The chosen preset trains longest on a Cloud GPU: Start asks once before it begins. */
  needsConfirm: boolean;
  targetValueNow: string;
  pickTarget: (next: string) => void;
  /** The refusal the server sent for the pinned GPU, shown under the picker; null for anything else. */
  startError: string | null;
  placeLoading: boolean;
  placeUnknown: boolean;
  hasMachines: boolean;
  /** True once the targets list has been read: the page then knows whether machines exist. */
  targetsLoaded: boolean;
  retryContract: () => void;
  /** The typed value of one parameter: what the person typed into its field. */
  setTypedValue: (id: string, value: string) => void;
  /** The "where" of the footer's summary line, in words: "Cloud GPU", a machine's name or a pinned GPU's. */
  whereLabel: string | null;
  startPending: boolean;
  /** Start training: the confirmation of a long cloud run first when it is due, then the POST. */
  requestStart: () => void;
  confirmOpen: boolean;
  closeConfirm: () => void;
  confirmStart: () => void;
  choosePreset: (id: string) => void;
  /** The Reset of the "Custom, from …" line: the typed values go and the preset's values show. */
  reset: () => void;
  chooseModel: (id: string) => void;
  /** "Use settings" and `?from=` clear what the person typed so the run's settings fill the form. */
  resetForm: () => void;
}

/**
 * The Train tool's form: what I typed, else the run whose settings are in the panel, else the chosen preset's values.
 * Once a preset is chosen explicitly (or Reset is pressed) the earlier-run layer is skipped, so the form shows
 * exactly the preset's values. The fields, presets, limits and family overrides all come from the contract.
 */
export function useTrainForm(args: { datasetId: string; versionId: string; earlier: Record<string, unknown> | null; onStarted: (runId: string) => void }): TrainForm {
  const { datasetId, versionId, earlier, onStarted } = args;
  const api = useApi();
  const queryClient = useQueryClient();
  const contractQuery = useQuery(trainingContractOptions(api));
  const contract = contractQuery.data;
  const models = useQuery(trainingModelsOptions(api));
  const defaults = usePreferences().trainingDefaults;
  const savePreferences = useUpdatePreferences();

  const [typed, setTyped] = useState<Record<string, string>>({});
  const [presetChoice, setPresetChoice] = useState<string | null>(null);
  const [explicitPreset, setExplicitPreset] = useState(false);
  const [modelId, setModelId] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const presetId = presetChoice ?? (typeof earlier?.preset === 'string' ? earlier.preset : undefined) ?? defaults?.preset ?? defaultPreset(contract)?.id ?? null;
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
  const licenceOf = (model: TrainModel | undefined): ContractLicence | null => model?.licence ?? contract?.families.find((family) => family.id === model?.family)?.licence ?? null;
  // A model that is now hidden falls back to the first allowed one, so the earlier run's choice and the default are looked up in the filtered list.
  const earlierModel = modelList.find((m) => m.id === (earlier?.modelId as string | undefined))?.id;
  const chosen = modelId ?? earlierModel ?? modelList[0]?.id ?? '';
  const chosenModel = modelList.find((m) => m.id === chosen);
  // The base models grouped by their family's task, in the contract's task order; a group with no models is not shown.
  const taskGroups = (contract?.tasks ?? [])
    .map((task) => ({ label: task.label, models: modelList.filter((m) => contract?.families.find((f) => f.id === m.family)?.task === task.id) }))
    .filter((group) => group.models.length > 0);
  // The field hint is the chosen model's family help, falling back to the plain text when the family has none.
  const chosenFamily = contract?.families.find((f) => f.id === chosenModel?.family);
  const familyHint = chosenFamily && chosenFamily.task !== contract?.tasks[0]?.id ? chosenFamily.help : undefined;
  const familyParams = parametersForFamily(contract, chosenModel?.family);
  // The chosen preset with the values the contract overrides for the chosen model's family (the classifiers use image size 224 and batch 64, segmentation batch 8, RF-DETR batch 4).
  const familyOverrides = selectedPreset?.overrides[chosenModel?.family ?? ''];
  const effectivePreset: ContractPreset | undefined =
    selectedPreset && familyOverrides != null && typeof familyOverrides === 'object'
      ? { ...selectedPreset, values: { ...selectedPreset.values, ...(familyOverrides as ContractPreset['values']) } }
      : selectedPreset;
  const values: Record<string, string> = {};
  for (const parameter of familyParams) {
    values[parameter.id] =
      typed[parameter.id] ??
      (explicitPreset ? undefined : asText(earlierValue(earlier ?? {}, parameter))) ??
      asText(effectivePreset?.values[parameter.id]) ??
      asText(parameter.default) ??
      '';
  }
  const errors = validateForm(values, familyParams);
  // A value that differs from the chosen preset's makes the form "Custom, from …".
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
  const targetValueNow = shownTargetFor(targets.data, targetChoice ?? savedTargets['training.run'] ?? targets.data?.default ?? 'cloud');
  // The preset that trains longest (the contract's relative times): on a Cloud GPU it asks once before starting.
  const longPreset = selectedPreset != null && baseline != null && selectedPreset.relativeTime != null && baseline.relativeTime != null && selectedPreset.relativeTime > baseline.relativeTime;
  const needsConfirm = longPreset && targetValueNow === 'cloud';
  const whereLabel = (() => {
    const parsed = parseTargetValue(targetValueNow);
    if (parsed.type === 'cloud') return 'Cloud GPU';
    const machine = targets.data?.targets.find((t) => t.type === 'machine' && t.machineId === parsed.machineId);
    if (parsed.deviceId) {
      const device = machine?.devices.find((d) => d.deviceId === parsed.deviceId);
      if (device) return shortDeviceName(device.name);
    }
    return machine?.name ?? 'your machine';
  })();

  // One key per attempt, so retrying a request that may have arrived cannot start a second run.
  const attemptKey = useRef<string | null>(null);
  const start = useMutation({
    mutationFn: async () => {
      attemptKey.current ??= crypto.randomUUID();
      const { data } = await api.POST('/api/v1/datasets/{dataset_id}/versions/{version_id}/training-runs', {
        params: { path: { dataset_id: datasetId, version_id: versionId }, header: { 'Idempotency-Key': attemptKey.current } },
        body: {
          modelId: chosen,
          ...(selectedPreset?.id ? { preset: selectedPreset.id } : {}),
          parameters: Object.fromEntries(familyParams.map((parameter) => [parameter.id, wireValue(parameter, values[parameter.id] ?? '')])),
          target: parseTargetValue(targetValueNow),
        },
      });
      return data as { runId: string };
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
      await queryClient.invalidateQueries({ queryKey: publishedKeys.outputs(datasetId, versionId) });
      toast.info('Training started.', `training-${started.runId}`);
      // Name the new run in the address, so a refresh stays on it.
      onStarted(started.runId);
    },
  });

  // Choosing a preset fills every field with its values; the choice is remembered like the other defaults.
  const choosePreset = (id: string) => {
    setPresetChoice(id);
    setExplicitPreset(true);
    setTyped({});
    savePreferences.mutate({ trainingDefaults: { preset: id as PresetId } });
  };
  const reset = () => {
    setTyped({});
    setExplicitPreset(true);
  };
  const resetForm = () => {
    setTyped({});
    setPresetChoice(null);
    setExplicitPreset(false);
    setModelId(null);
  };

  return {
    contract,
    contractFailed: contractQuery.isError,
    contractLoading: contractQuery.isPending,
    modelsLoading: models.isPending,
    modelsFailed: models.isError,
    modelList,
    taskGroups,
    chosen,
    chosenModel,
    licenceOf,
    familyHint,
    familyParams,
    values,
    errors,
    isCustom,
    presetId,
    selectedPreset,
    effectivePreset,
    baseline,
    needsConfirm,
    targetValueNow,
    pickTarget,
    startError,
    placeLoading,
    placeUnknown,
    hasMachines,
    targetsLoaded: targets.isSuccess,
    retryContract: () => void contractQuery.refetch(),
    setTypedValue: (id: string, value: string) => setTyped((prev) => ({ ...prev, [id]: value })),
    whereLabel,
    startPending: start.isPending,
    requestStart: () => (needsConfirm ? setConfirmOpen(true) : start.mutate()),
    confirmOpen,
    closeConfirm: () => setConfirmOpen(false),
    confirmStart: () => {
      setConfirmOpen(false);
      start.mutate();
    },
    choosePreset,
    reset,
    chooseModel: setModelId,
    resetForm,
  };
}
