import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { Play, TriangleAlert } from 'lucide-react';
import type { components } from '@/shared/api/schema';
import { HeaderTitle } from '@/app/frame.tsx';
import { useApi } from '@/app/services.tsx';
import { libraryDatasetsOptions } from '@/features/library/queries.ts';
import { datasetOptions, datasetOutputsOptions, datasetVersionOptions, datasetVersionsOptions } from '@/features/published/queries.ts';
import { DatasetPicker } from '@/features/tools/DatasetPicker.tsx';
import { Button } from '@/shared/ui/Button.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { defaultPreset, parametersForFamily, presetById, trainingContractOptions } from '../contract.ts';
import { earlierValue, isActiveRun, trainingModelsOptions } from '../runs.ts';
import { SettingsPanel } from '../run/SettingsPanel.tsx';
import { DatasetCard } from './DatasetCard.tsx';
import { EarlierRuns } from './EarlierRuns.tsx';
import './trainTool.css';

/** A value from the contract or the settings as the text a field shows. */
const asText = (value: unknown): string | undefined => (value == null ? undefined : String(value));

/**
 * The Train tool at /tools/train: the dataset chooser while the address names none, then the dataset card, the
 * earlier runs and the settings panel on the right. The panel is mounted unlocked with the contract's presets,
 * parameters and models; Start training is present but not wired (the next brief wires it).
 */
export function TrainToolPage() {
  const search = useSearch({ strict: false }) as { dataset?: string; version?: string; from?: string };
  const datasetId = search.dataset ?? '';
  const versionId = search.version ?? '';
  const from = search.from ?? '';
  const api = useApi();
  const navigate = useNavigate();

  const datasets = useQuery({ ...libraryDatasetsOptions(api), enabled: !datasetId });
  const versions = useQuery({ ...datasetVersionsOptions(api, datasetId), enabled: Boolean(datasetId) });
  const readyVersions = (versions.data?.items ?? []).filter((v) => v.state === 'ready');
  // A dataset in the address without a ready version chosen gets the newest one, written to the address.
  useEffect(() => {
    const ready = (versions.data?.items ?? []).filter((v) => v.state === 'ready');
    if (datasetId && ready.length > 0 && !ready.some((v) => v.versionId === versionId)) {
      void navigate({ to: '/tools/train', search: { dataset: datasetId, version: ready[0]!.versionId }, replace: true });
    }
  }, [datasetId, versions.data, versionId, navigate]);

  const dataset = useQuery({ ...datasetOptions(api, datasetId), enabled: Boolean(datasetId) });
  const version = useQuery({ ...datasetVersionOptions(api, datasetId, versionId), enabled: Boolean(datasetId && versionId) });
  const outputs = useQuery({ ...datasetOutputsOptions(api, datasetId, versionId), enabled: Boolean(datasetId && versionId) });
  const trainOutputs = (outputs.data?.items ?? []).filter((o) => o.tool === 'train');
  const activeRun = trainOutputs.find((o) => isActiveRun({ status: o.state })) ?? null;

  // The form: what I typed, else the run whose settings are in the panel, else the chosen preset's values.
  const contract = useQuery(trainingContractOptions(api)).data;
  const models = useQuery(trainingModelsOptions(api));
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [presetChoice, setPresetChoice] = useState<string | null>(null);
  const [explicitPreset, setExplicitPreset] = useState(false);
  const [modelChoice, setModelChoice] = useState<string | null>(null);
  // The run whose settings the panel shows: the one "Use settings" was clicked on, else the one `?from=` names.
  const [clickedRun, setClickedRun] = useState<string | null>(null);
  const fromOutput = from ? trainOutputs.find((o) => o.outputId === from) ?? null : null;
  const panelRun = clickedRun != null ? trainOutputs.find((o) => o.outputId === clickedRun) ?? null : fromOutput;
  const earlier = panelRun ? ((panelRun.settings ?? {}) as Record<string, unknown>) : null;
  const inPanelId = panelRun?.outputId ?? null;

  // "Use settings" copies a run's settings into the panel; the row then reads "In the panel".
  const useSettings = (output: components['schemas']['DatasetOutput']) => {
    setClickedRun(output.outputId);
    setTyped({});
    setPresetChoice(null);
    setExplicitPreset(false);
    setModelChoice(null);
  };

  const modelList = models.data ?? [];
  const earlierModel = modelList.find((m) => m.id === (earlier?.modelId as string | undefined))?.id;
  const chosen = modelChoice ?? earlierModel ?? modelList[0]?.id ?? '';
  const chosenModel = modelList.find((m) => m.id === chosen);
  const familyParams = parametersForFamily(contract, chosenModel?.family);
  const presetId = presetChoice ?? (typeof earlier?.preset === 'string' ? earlier.preset : undefined) ?? defaultPreset(contract)?.id ?? null;
  const selectedPreset = presetById(contract, presetId);
  const values: Record<string, string> = {};
  for (const parameter of familyParams) {
    values[parameter.id] =
      typed[parameter.id] ??
      (explicitPreset ? undefined : asText(earlierValue(earlier ?? {}, parameter))) ??
      asText(selectedPreset?.values[parameter.id]) ??
      asText(parameter.default) ??
      '';
  }

  // The one-line reason Start training is off, in the old Train page's words where it has them.
  const startReason = !datasetId ? 'Choose a dataset first.' : activeRun ? 'A training run is already in progress.' : null;

  const change = () => void navigate({ to: '/tools/train', search: {} });
  const setVersion = (next: string) => void navigate({ to: '/tools/train', search: { dataset: datasetId, version: next }, replace: true });

  return (
    <section className="view train-tool-view">
      <HeaderTitle title="Train a model" trail={{ label: 'Tools', link: { to: '/tools' } }} />
      <div className="train-tool-content">
        {activeRun ? (
          <div className="train-tool-banner" role="status">
            <span className="live" aria-hidden="true" />
            <span>
              <b>A training run is already in progress.</b>
            </span>
            <Link to="/runs/$runId" params={{ runId: activeRun.outputId }} className="btn btn-sm">
              Open the run
            </Link>
          </div>
        ) : null}
        {datasetId ? (
          dataset.isPending ? (
            <section className="train-step-card" aria-label="Dataset">
              <div className="train-step-head">
                <h2>Dataset</h2>
              </div>
              <div className="train-tool-runs">
                <Skeleton shape="lines" count={4} label="Loading the dataset" />
              </div>
            </section>
          ) : dataset.isError ? (
            <div className="train-step-error" role="alert">
              <p>The dataset could not be loaded.</p>
              <button type="button" className="btn btn-sm" onClick={() => void dataset.refetch()}>
                Retry
              </button>
            </div>
          ) : (
            <DatasetCard
              dataset={dataset.data!}
              version={version.data ?? null}
              versions={readyVersions}
              versionId={versionId}
              onVersion={setVersion}
              onChange={change}
              readiness={version.data?.readiness}
            />
          )
        ) : datasets.isPending ? (
          <section className="train-step-card" aria-label="Choose a dataset">
            <div className="train-step-head">
              <h2>Choose a dataset to train on</h2>
            </div>
            <div className="train-tool-runs">
              <Skeleton shape="lines" count={4} label="Loading datasets" />
            </div>
          </section>
        ) : datasets.isError ? (
          <div className="train-step-error" role="alert">
            <p>The datasets could not be loaded.</p>
            <button type="button" className="btn btn-sm" onClick={() => void datasets.refetch()}>
              Retry
            </button>
          </div>
        ) : (
          <section className="train-step-card" aria-label="Choose a dataset">
            <div className="train-step-head">
              <h2>Choose a dataset to train on</h2>
              <span className="muted">{(datasets.data ?? []).length} datasets</span>
            </div>
            <DatasetPicker linkFor={(d) => ({ to: '/tools/train', search: { dataset: d.datasetId, version: d.newestVersion?.versionId ?? '' } })} />
          </section>
        )}
        {datasetId && !dataset.isError ? (
          <EarlierRuns
            outputs={trainOutputs}
            models={modelList}
            contract={contract}
            inPanelId={inPanelId}
            onUse={useSettings}
            datasetId={datasetId}
            loading={outputs.isPending}
            failed={outputs.isError}
            onRetry={() => void outputs.refetch()}
          />
        ) : null}
      </div>
      <SettingsPanel
        title="Settings"
        parameters={familyParams}
        values={values}
        onValueChange={(id, value) => setTyped((prev) => ({ ...prev, [id]: value }))}
        presets={contract?.presets ?? []}
        preset={presetId}
        onPresetChange={(id) => {
          setPresetChoice(id);
          setExplicitPreset(true);
          setTyped({});
        }}
        model={chosen || null}
        onModelChange={setModelChoice}
        modelOptions={modelList.map((m) => ({ value: m.id, label: m.name }))}
        footer={
          <>
            {startReason ? (
              <p className="train-tool-foot-warn" role="status">
                <TriangleAlert aria-hidden="true" />
                <span>{startReason}</span>
              </p>
            ) : null}
            <Button variant="primary" icon={<Play />} disabled={Boolean(startReason)} title={startReason ?? undefined}>
              Start training
            </Button>
          </>
        }
      />
    </section>
  );
}

