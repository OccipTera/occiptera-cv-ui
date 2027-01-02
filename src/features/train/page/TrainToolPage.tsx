import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { Play, TriangleAlert } from 'lucide-react';
import type { components } from '@/shared/api/schema';
import { HeaderTitle } from '@/app/frame.tsx';
import { useApi } from '@/app/services.tsx';
import { ComputeTargetPicker } from '@/features/compute/ComputeTargetPicker.tsx';
import { libraryDatasetsOptions } from '@/features/library/queries.ts';
import { datasetOptions, datasetOutputsOptions, datasetVersionOptions, datasetVersionsOptions } from '@/features/published/queries.ts';
import { DatasetPicker } from '@/features/tools/DatasetPicker.tsx';
import { Button } from '@/shared/ui/Button.tsx';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { shortCode } from '../contract.ts';
import { ModelLicence } from '../ModelLicence.tsx';
import { SettingsPanel } from '../run/SettingsPanel.tsx';
import { isActiveRun } from '../runs.ts';
import { DatasetCard } from './DatasetCard.tsx';
import { EarlierRuns } from './EarlierRuns.tsx';
import { ModelPicker } from './ModelPicker.tsx';
import { recommendedText, useTrainForm } from './useTrainForm.ts';
import './trainTool.css';

/**
 * The Train tool at /tools/train: the dataset chooser while the address names none, then the dataset card, the
 * earlier runs and the settings panel on the right. The panel is mounted unlocked with the contract's presets,
 * parameters and models; Start training posts the run and opens the new run's page.
 */
/** The reason line while the training contract query failed: its Retry button is the way back. */
const CONTRACT_FAILED = 'The training contract could not be loaded.';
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

  // The run whose settings the panel shows: the one "Use settings" was clicked on, else the one `?from=` names.
  const [clickedRun, setClickedRun] = useState<string | null>(null);
  const fromOutput = from ? trainOutputs.find((o) => o.outputId === from) ?? null : null;
  const panelRun = clickedRun != null ? trainOutputs.find((o) => o.outputId === clickedRun) ?? null : fromOutput;
  const earlier = panelRun ? ((panelRun.settings ?? {}) as Record<string, unknown>) : null;
  const inPanelId = panelRun?.outputId ?? null;

  // The form: what I typed, else the run whose settings are in the panel, else the chosen preset's values.
  const form = useTrainForm({
    datasetId,
    versionId,
    earlier,
    onStarted: (runId) => void navigate({ to: '/runs/$runId', params: { runId } }),
  });

  // "Use settings" copies a run's settings into the panel; the row then reads "In the panel".
  const useSettings = (output: components['schemas']['DatasetOutput']) => {
    setClickedRun(output.outputId);
    form.resetForm();
  };

  // The one-line reason Start training is off, in the old Train page's words where it has them.
  const reason = !datasetId
    ? 'Choose a dataset first.'
    : !versionId
      ? 'Choose a dataset version.'
      : form.contractFailed
      ? CONTRACT_FAILED
      : activeRun
        ? 'A training run is already in progress.'
        : !form.chosen
          ? 'Choose a base model.'
          : Object.keys(form.errors).length > 0
            ? 'Fix the settings marked below.'
            : form.placeLoading
              ? 'Checking where to run.'
              : form.placeUnknown
                ? 'Could not check where to run. Trying again.'
                : null;
  // The long cloud run's warning, in the footer's warning line while Start is on.
  const longWarning =
    !reason && form.needsConfirm && form.selectedPreset && form.baseline
      ? `${form.selectedPreset.label} on Cloud GPU can use up to ${form.selectedPreset.relativeTime} times the GPU time of ${form.baseline.label}.`
      : null;
  const summary = form.chosenModel?.name ?? form.chosen;
  const summaryLine = `${summary}, ${form.values['epochs'] ?? ''} epochs, ${form.whereLabel ?? ''}`;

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
            models={form.modelList}
            contract={form.contract}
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
        fullHeight
        loading={form.contractLoading || form.modelsLoading}
        customNote={
          form.isCustom && form.selectedPreset ? (
            <span className="train-tool-custom">
              Custom, from {form.selectedPreset.label}{' '}
              <button type="button" onClick={form.reset}>
                Reset
              </button>
            </span>
          ) : undefined
        }
        parameters={form.familyParams}
        values={form.values}
        onValueChange={form.setTypedValue}
        recommendedFor={(parameter) => recommendedText(parameter, form.effectivePreset)}
        errors={form.errors}
        presets={form.contract?.presets ?? []}
        preset={form.presetId}
        onPresetChange={form.choosePreset}
        model={form.chosen || null}
        onModelChange={form.chooseModel}
        modelControl={
          <>
            <p className="muted setpanel-plain">{form.familyHint ?? 'The weights to fine-tune'}</p>
            <ModelPicker
              value={form.chosen}
              onChange={form.chooseModel}
              groups={form.taskGroups.length > 0 ? form.taskGroups : [{ label: '', models: form.modelList }]}
              note={(model) => {
                const licence = form.licenceOf(model);
                return licence ? shortCode(licence.code) : 'Licence not recorded';
              }}
            />
          </>
        }
        modelNote={<ModelLicence compact licence={form.licenceOf(form.chosenModel)} contract={form.contract} loading={form.modelsLoading || form.contractLoading} failed={form.modelsFailed} />}
        whereControl={
          form.hasMachines ? (
            <ComputeTargetPicker kind="training.run" value={form.targetValueNow} onChange={form.pickTarget} startError={form.startError} />
          ) : form.targetsLoaded ? (
            <Link to="/settings/machines" className="compute-run-own-gpu">
              Run on your own GPU
            </Link>
          ) : null
        }
        footer={
          <>
            {reason || longWarning ? (
              <p className="train-tool-foot-warn" role="status">
                <TriangleAlert aria-hidden="true" />
                <span>{reason ?? longWarning}</span>
                {reason === CONTRACT_FAILED ? (
                  <button type="button" className="btn btn-sm" onClick={form.retryContract}>
                    Retry
                  </button>
                ) : null}
              </p>
            ) : (
              <p className="train-tool-foot-sum">{summaryLine}</p>
            )}
            <Button variant="primary" icon={<Play />} busy={form.startPending} disabled={Boolean(reason)} title={reason ?? undefined} onClick={form.requestStart}>
              Start training
            </Button>
          </>
        }
      />
      {form.confirmOpen && form.selectedPreset && form.baseline ? (
        <ConfirmDialog
          title="Start a long cloud run?"
          confirmLabel="Start training"
          busy={form.startPending}
          onConfirm={form.confirmStart}
          onCancel={form.closeConfirm}
        >
          <p>
            {form.selectedPreset.label} can train for up to {form.selectedPreset.values['epochs']} epochs on a Cloud GPU. That can use up to {form.selectedPreset.relativeTime} times the GPU time of {form.baseline.label}, and it counts towards your cloud runs.
          </p>
          <p className="muted">Training stops early if the model stops improving. You can stop it yourself at any time.</p>
        </ConfirmDialog>
      ) : null}
    </section>
  );
}
