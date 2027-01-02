import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { Boxes, TriangleAlert } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { libraryDatasetsOptions } from '@/features/library/queries.ts';
import { versionHealthOptions } from '@/features/published/health/queries.ts';
import { datasetVersionsOptions } from '@/features/published/queries.ts';
import { RunsTable } from '@/features/runs/RunsTable.tsx';
import { ToolDatasetStep } from '@/features/tools/ToolDatasetStep.tsx';
import { ToolLayout } from '@/features/tools/ToolLayout.tsx';
import { ToolSummary } from '@/features/tools/ToolSummary.tsx';
import { useRovingFocus } from '@/shared/a11y/rovingFocus.tsx';
import { isApiError } from '@/shared/api/problem.ts';
import { relativeTime } from '@/shared/lib/format.ts';
import { EmptyState } from '@/shared/ui/EmptyState.tsx';
import { count, placementLabel, SPLIT_LABEL } from './format.ts';
import { useEvaluationText } from './parts.tsx';
import { candidatesOptions, type Candidate, type Evaluation } from './queries.ts';
import { useStartEvaluation } from './useStartEvaluation.ts';
import './EvaluatePage.css';

/** The reason a model cannot be evaluated, in the API's own words, with a fallback for each closed reason. */
const REASON_TEXT: Record<string, string> = {
  family: 'This kind of model cannot be evaluated yet.',
  'not-yet': 'This model cannot be evaluated yet.',
  'no-machine': 'This model was trained on a machine that is not available to run it.',
  'no-class-in-common': 'The model and this version have no class in common.',
  'version-not-ready': 'This version is not ready yet.',
  'no-frames': 'This version has no frames to score.',
  'classes-unreadable': 'The classes of this model could not be read.',
};

function disabledText(model: Candidate): string {
  return model.disabledMessage || (model.disabledReason ? REASON_TEXT[model.disabledReason] : undefined) || 'This model cannot be evaluated.';
}

/** How the model's classes meet this version's: "3 of 3 classes match", or "2 of 3 classes match. Not in this version: truck". */
function overlapLine(model: Candidate): string | null {
  const classes = model.classes;
  if (!classes) return null;
  const notInVersion = classes.modelOnly.length > 0 ? ` Not in this version: ${classes.modelOnly.join(', ')}.` : '';
  const onlyInVersion = classes.versionOnly.length > 0 ? ` Only in this version: ${classes.versionOnly.join(', ')}.` : '';
  const total = classes.model;
  const head = `${classes.shared} of ${total} ${total === 1 ? 'class matches' : 'classes match'}`;
  const mismatch = classes.modelOnly.length > 0 || classes.versionOnly.length > 0;
  return mismatch ? `${head}.${notInVersion}${onlyInVersion}` : head;
}

const trainingScore = (model: Candidate): string | null => {
  const value = model.finalMetrics?.map5095 ?? model.finalMetrics?.['metrics/mAP50-95(B)'];
  return typeof value === 'number' ? value.toFixed(2) : null;
};

/** The sub line of an evaluable model's card: the overlap with this version, where and when it trained, its training score and the end of its run id. */
function trainedLine(model: Candidate): string {
  const overlap = overlapLine(model);
  const trainedOn = model.trainedOn.datasetName ? `trained on ${[model.trainedOn.datasetName, model.trainedOn.versionName].filter(Boolean).join(' ')}` : 'trained';
  const score = trainingScore(model);
  return [overlap, trainedOn, relativeTime(model.finishedAt), score ? `training mAP50-95 ${score}` : null, `run ${model.runId.length > 8 ? model.runId.slice(-8) : model.runId}`]
    .filter(Boolean)
    .join(', ');
}

/** One model as the step's card: its name, and the overlap with trained date (or the reason it cannot be evaluated). */
function ModelCard({ model, selected, tabStop, setRef, onPick, sub }: { model: Candidate; selected: boolean; tabStop: boolean; setRef: (node: HTMLElement | null) => void; onPick: () => void; sub: string }) {
  const disabled = !model.evaluable;
  const inner = (
    <>
      <span className="ev-tool-card-title">
        {model.baseModel || model.runId}
        {model.task && model.task !== 'detect' ? <span className="ev-meta">({model.task})</span> : null}
      </span>
      <span className="ev-tool-card-sub">{sub}</span>
    </>
  );
  // A model that cannot be evaluated is not a choice: it is a muted card outside the radiogroup.
  if (disabled) {
    return (
      <div role="listitem" aria-disabled="true" className="ev-tool-card">
        {inner}
      </div>
    );
  }
  return (
    <button ref={setRef} type="button" role="radio" aria-checked={selected} tabIndex={tabStop ? 0 : -1} className="ev-tool-card" onClick={onPick}>
      {inner}
    </button>
  );
}

/**
 * The Evaluate tool at /tools/evaluate: the dataset step, the model and image-set step, the summary with the start
 * button, and the recent evaluations. The start part of the old dataset-page address moved here (#837); one
 * evaluation's page (`?evaluation=`) stays at its old address.
 */
export function EvaluateToolPage() {
  const search = useSearch({ strict: false }) as { dataset?: string; version?: string; from?: string };
  const datasetId = search.dataset ?? '';
  const versionId = search.version ?? '';
  const from = search.from ?? '';
  const api = useApi();
  const navigate = useNavigate();
  const text = useEvaluationText();

  const datasets = useQuery(libraryDatasetsOptions(api));
  const chosen = datasetId ? (datasets.data ?? []).find((d) => d.datasetId === datasetId) ?? null : null;
  const versions = useQuery({ ...datasetVersionsOptions(api, datasetId), enabled: Boolean(datasetId) });
  const readyVersions = (versions.data?.items ?? []).filter((v) => v.state === 'ready');
  const selected = readyVersions.find((v) => v.versionId === versionId) ?? null;

  // A dataset in the address without a ready version chosen gets the newest one, written to the address.
  useEffect(() => {
    const ready = (versions.data?.items ?? []).filter((v) => v.state === 'ready');
    if (datasetId && ready.length > 0 && !ready.some((v) => v.versionId === versionId)) {
      void navigate({ to: '/tools/evaluate', search: { dataset: datasetId, version: ready[0]!.versionId, ...(from ? { from } : {}) }, replace: true });
    }
  }, [datasetId, versions.data, versionId, from, navigate]);

  const health = useQuery(versionHealthOptions(api, datasetId, versionId));
  const warnings = health.data?.state === 'ready' && health.data.report ? health.data.report.summary.warnings : undefined;

  const candidates = useQuery({ ...candidatesOptions(api, datasetId, versionId), enabled: Boolean(selected) });
  const models = candidates.data?.models ?? [];
  const evaluable = models.filter((model) => model.evaluable);
  // The picked model, else the first one that can be evaluated.
  const [pickedRun, setPickedRun] = useState<string | null>(null);
  const selectedModel = models.find((model) => model.runId === pickedRun && model.evaluable) ?? evaluable[0];
  const splits = (candidates.data?.splits ?? []).filter((split) => split.id === 'val' || split.id === 'train' || split.id === 'all');
  const splitFrames = (id: string) => splits.find((split) => split.id === id)?.frames ?? 0;
  const [pickedSplit, setPickedSplit] = useState<string | null>(null);
  const split = pickedSplit && splitFrames(pickedSplit) > 0 ? pickedSplit : (splits.find((entry) => entry.frames > 0)?.id ?? 'val');
  const splitLabel = (id: string) => text.splits.find((entry) => entry.id === id)?.label ?? splits.find((entry) => entry.id === id)?.label ?? SPLIT_LABEL[id as Evaluation['split']] ?? id;

  // Radio pattern: one tab stop on the picked model; the arrows move the pick over the models that can be evaluated.
  const blocked = models.filter((model) => !model.evaluable);
  const [shownBlocked, setShownBlocked] = useState<boolean | null>(null);
  const blockedOpen = shownBlocked ?? evaluable.length === 0;
  const blockedId = useId();
  const selectedIndex = Math.max(0, evaluable.findIndex((model) => model.runId === selectedModel?.runId));
  const { setItemRef: setModelRef, onKeyDown: onModelKeyDown } = useRovingFocus({
    direction: 'vertical',
    count: evaluable.length,
    activeIndex: selectedIndex,
    onMove: () => undefined,
    onSelect: (index) => setPickedRun(evaluable[index]!.runId),
  });
  // The roving list is only the splits that have frames: a split with none renders a disabled button the arrows must skip over.
  const enabledSplits = splits.filter((entry) => entry.frames > 0);
  const splitIndex = Math.max(0, enabledSplits.findIndex((entry) => entry.id === split));
  const { setItemRef: setSplitRef, onKeyDown: onSplitKeyDown } = useRovingFocus({
    direction: 'horizontal',
    count: enabledSplits.length,
    activeIndex: splitIndex,
    onMove: () => undefined,
    onSelect: (index) => setPickedSplit(enabledSplits[index]!.id),
  });

  const note = !selectedModel
    ? null
    : selectedModel.sameVersion && (split === 'train' || split === 'all')
      ? text.overlapNotes.sameVersion
      : selectedModel.sameVideo && !selectedModel.sameVersion
        ? text.overlapNotes.sameVideo
        : null;

  const start = useStartEvaluation(datasetId, versionId);
  const loading = Boolean(selected) && candidates.isPending;
  const refusal = start.error ? (isApiError(start.error) ? start.error.message : 'The evaluation could not be started. Try again.') : null;

  const setVersion = (value: string) => void navigate({ to: '/tools/evaluate', search: { dataset: datasetId, version: value, ...(from ? { from } : {}) }, replace: true });
  const change = () => void navigate({ to: '/tools/evaluate', search: from ? { from } : {} });

  const score = selectedModel ? trainingScore(selectedModel) : null;
  const rows = [
    { k: 'Dataset', v: chosen && selected ? [chosen.name, selected.name].filter(Boolean).join(' ') : 'Choose a dataset' },
    { k: 'Model', v: selectedModel ? `${selectedModel.baseModel || selectedModel.runId}${score ? `, training mAP50-95 ${score}` : ''}` : 'Choose a model' },
    { k: 'Images', v: splitLabel(split) },
    { k: 'Runs on', v: selectedModel ? placementLabel(selectedModel.placement) : 'Unknown' },
  ];

  return (
    <ToolLayout
      title={text.title}
      steps={
        <>
          <ToolDatasetStep
            chosen={chosen}
            versions={readyVersions}
            versionId={selected?.versionId ?? ''}
            onVersion={setVersion}
            onChange={change}
            linkFor={(d) => ({ to: '/tools/evaluate', search: { dataset: d.datasetId, version: d.newestVersion?.versionId ?? '', ...(from ? { from } : {}) } })}
            warnings={warnings}
            healthLink={selected ? { to: '/datasets/$datasetId', params: { datasetId }, search: { version: selected.versionId, tab: 'health' } } : { to: '/datasets/$datasetId', params: { datasetId } }}
            versionsLoading={versions.isPending && Boolean(datasetId)}
            versionsError={versions.isError}
            onRetryVersions={() => void versions.refetch()}
          />
          {selected ? (
            <section className="train-step-card" aria-label="Model and images to score">
              <div className="train-step-head">
                <span className="train-step-num" aria-hidden="true">
                  2
                </span>
                <h2>Model and images to score</h2>
              </div>
              <div className="tool-format-body">
                {refusal ? (
                  <p className="ev-alert warn" role="alert">
                    <TriangleAlert aria-hidden="true" />
                    <span>{refusal}</span>
                  </p>
                ) : null}
                <div className="ev-tool-group">
                  <span className="train-card-title">Model</span>
                  {loading ? (
                    <div className="ev-models" role="status" aria-label="Loading your models">
                      {[0, 1, 2].map((key) => (
                        <div key={key} className="ev-skel" aria-hidden="true">
                          <span className="skeleton" />
                          <span className="skeleton" style={{ width: '34%' }} />
                          <span className="skeleton" style={{ width: '62%', height: 12 }} />
                        </div>
                      ))}
                    </div>
                  ) : models.length === 0 ? (
                    <EmptyState
                      icon={<Boxes size={28} />}
                      action={
                        <Link to="/datasets/$datasetId/$versionId/$optionId" params={{ datasetId, versionId, optionId: 'train' }} className="btn btn-secondary">
                          Train a model on this version
                        </Link>
                      }
                    >
                      You have no trained model yet.
                    </EmptyState>
                  ) : evaluable.length === 0 ? (
                    <p className="ev-sub">None of your models can be evaluated on this version.</p>
                  ) : (
                    <div className="ev-tool-cards" role="radiogroup" aria-label="Model to evaluate" onKeyDown={onModelKeyDown}>
                      {evaluable.map((model, index) => (
                        <ModelCard
                          key={model.runId}
                          model={model}
                          selected={model.runId === selectedModel?.runId}
                          tabStop={index === selectedIndex}
                          setRef={setModelRef(index)}
                          onPick={() => setPickedRun(model.runId)}
                          sub={trainedLine(model)}
                        />
                      ))}
                    </div>
                  )}
                  {!loading && blocked.length > 0 ? (
                    <>
                      <button type="button" className="ev-more" aria-expanded={blockedOpen} aria-controls={blockedId} onClick={() => setShownBlocked(!blockedOpen)}>
                        {blockedOpen
                          ? `Hide the ${blocked.length} ${blocked.length === 1 ? 'model' : 'models'} that cannot be evaluated`
                          : `Show ${blocked.length} ${blocked.length === 1 ? 'model' : 'models'} that cannot be evaluated`}
                      </button>
                      <div id={blockedId} className="ev-tool-cards" role="list" aria-label="Models that cannot be evaluated" hidden={!blockedOpen}>
                        {blocked.map((model) => (
                          <ModelCard key={model.runId} model={model} selected={false} tabStop={false} setRef={() => undefined} onPick={() => undefined} sub={disabledText(model)} />
                        ))}
                      </div>
                    </>
                  ) : null}
                  {!loading && models.length > 0 ? <p className="ev-tool-note">Models with no class in common with this dataset are listed as unavailable.</p> : null}
                </div>
                {models.length > 0 ? (
                  <div className="ev-tool-group">
                    <span className="train-card-title">Images</span>
                    <div className="ev-tool-cards ev-tool-cards-three" role="radiogroup" aria-label="Images to score" onKeyDown={onSplitKeyDown}>
                      {splits.map((entry) => {
                        const enabled = entry.frames > 0;
                        const enabledIndex = enabledSplits.indexOf(entry);
                        return (
                          <button
                            key={entry.id}
                            ref={enabled ? setSplitRef(enabledIndex) : undefined}
                            type="button"
                            role="radio"
                            aria-checked={split === entry.id}
                            tabIndex={enabled && enabledIndex === splitIndex ? 0 : -1}
                            disabled={entry.frames === 0}
                            className="ev-tool-card"
                            onClick={() => setPickedSplit(entry.id)}
                          >
                            <span className="ev-tool-card-title">{splitLabel(entry.id)}</span>
                            <span className="ev-tool-card-sub">{count(entry.frames)} images</span>
                          </button>
                        );
                      })}
                    </div>
                    {note ? (
                      <p className="ev-note" role="status">
                        <TriangleAlert aria-hidden="true" />
                        {note}
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </section>
          ) : null}
        </>
      }
      summary={
        <ToolSummary
          rows={rows}
          startLabel="Start evaluation"
          startHint={chosen && selected ? 'You can leave this page. The run shows in Runs.' : 'Choose a dataset first.'}
          startDisabled={start.isPending || !chosen || !selected || !selectedModel || splitFrames(split) === 0}
          busy={start.isPending}
          onStart={() => selectedModel && start.mutate({ modelRunId: selectedModel.runId, split: split as 'val' | 'train' | 'all' })}
        />
      }
      recent={{ title: 'Recent evaluations', link: { to: '/runs', search: { kind: 'evaluation' } }, body: <RunsTable api={api} filters={{ kind: ['evaluation'], dataset: datasetId, status: '' }} limit={5} /> }}
    />
  );
}
