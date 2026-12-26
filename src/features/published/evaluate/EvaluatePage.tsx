import { useQuery } from '@tanstack/react-query';
import { Link, useParams, useSearch } from '@tanstack/react-router';
import { Boxes, Info, TriangleAlert } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { useApi } from '@/app/services.tsx';
import { useRovingFocus } from '@/shared/a11y/rovingFocus.tsx';
import { isApiError } from '@/shared/api/problem.ts';
import { Button } from '@/shared/ui/Button.tsx';
import { EmptyState } from '@/shared/ui/EmptyState.tsx';
import { PageHeader } from '@/shared/ui/PageHeader.tsx';
import { Segmented } from '@/shared/ui/Segmented.tsx';
import { StatusBadge } from '@/shared/ui/StatusBadge.tsx';
import { datasetOptions, datasetVersionOptions } from '../queries.ts';
import { EvaluationResult } from './EvaluationResult.tsx';
import { count, dateTime, SPLIT_LABEL } from './format.ts';
import { PlacementChip, useEvaluationText } from './parts.tsx';
import { candidatesOptions, evaluationsOptions, type Candidate, type Evaluation } from './queries.ts';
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
function overlapLine(model: Candidate): { text: string; tone: 'ok' | 'part' } | null {
  const classes = model.classes;
  if (!classes) return null;
  const notInVersion = classes.modelOnly.length > 0 ? ` Not in this version: ${classes.modelOnly.join(', ')}.` : '';
  const onlyInVersion = classes.versionOnly.length > 0 ? ` Only in this version: ${classes.versionOnly.join(', ')}.` : '';
  const total = classes.model;
  const head = `${classes.shared} of ${total} ${total === 1 ? 'class matches' : 'classes match'}`;
  const mismatch = classes.modelOnly.length > 0 || classes.versionOnly.length > 0;
  return { text: mismatch ? `${head}.${notInVersion}${onlyInVersion}` : head, tone: mismatch ? 'part' : 'ok' };
}

const trainingScore = (model: Candidate): string | null => {
  const value = model.finalMetrics?.map5095 ?? model.finalMetrics?.['metrics/mAP50-95(B)'];
  return typeof value === 'number' ? value.toFixed(2) : null;
};

function ModelRow({ model, selected, tabStop, setRef, onPick }: { model: Candidate; selected: boolean; tabStop: boolean; setRef: (node: HTMLElement | null) => void; onPick: () => void }) {
  const disabled = !model.evaluable;
  const overlap = disabled ? null : overlapLine(model);
  const score = trainingScore(model);
  const trained = [
    model.trainedOn.datasetName ? `trained on ${[model.trainedOn.datasetName, model.trainedOn.versionName].filter(Boolean).join(' ')}` : 'trained',
    dateTime(model.finishedAt),
    score ? `training mAP50-95 ${score}` : '',
    `run ${model.runId.length > 8 ? model.runId.slice(-8) : model.runId}`,
  ]
    .filter(Boolean)
    .join(', ');
  const inner = (
    <>
      <span className="ev-dot" aria-hidden="true" />
      <span className="ev-name">
        {model.baseModel || model.runId}
        {model.task && model.task !== 'detect' ? <span className="ev-meta">({model.task})</span> : null}
        <span className="ev-meta">{trained}</span>
      </span>
      <span className="ev-chips">
        <PlacementChip placement={model.placement} />
      </span>
      <span className="ev-detail">{disabled ? <span className="no">{disabledText(model)}</span> : overlap ? <span className={overlap.tone}>{overlap.text}</span> : null}</span>
    </>
  );
  // A model that cannot be evaluated is not a choice: it is a muted list item outside the radiogroup.
  if (disabled) {
    return (
      <div role="listitem" aria-disabled="true" className="ev-model">
        {inner}
      </div>
    );
  }
  return (
    <button ref={setRef} type="button" role="radio" aria-checked={selected} tabIndex={tabStop ? 0 : -1} className="ev-model" onClick={onPick}>
      {inner}
    </button>
  );
}

function Note({ tone = 'warn', children }: { tone?: 'warn' | 'info' | 'neutral'; children: ReactNode }) {
  return (
    <p className={`ev-note${tone === 'warn' ? '' : ` ${tone}`}`} role="status">
      {tone === 'warn' ? <TriangleAlert aria-hidden="true" /> : <Info aria-hidden="true" />}
      <span>{children}</span>
    </p>
  );
}

/** The state an earlier evaluation wears in its row. */
function StateBadge({ state }: { state: string }) {
  if (state === 'COMPLETED') return <StatusBadge status="ready" label="Done" />;
  if (state === 'FAILED') return <StatusBadge status="failed" label="Failed" />;
  if (state === 'CANCELLED') return <StatusBadge status="stopped" label="Stopped" />;
  return <StatusBadge status={state === 'QUEUED' ? 'queued' : 'running'} label={state === 'QUEUED' ? 'Waiting' : 'Running'} />;
}

function EarlierEvaluations({ datasetId, versionId, items }: { datasetId: string; versionId: string; items: Evaluation[] }) {
  return (
    <section className="box ev-prev" aria-label="Earlier evaluations on this version">
      <div className="box-head">
        <h2 className="box-title">Earlier evaluations on this version</h2>
        <span className="box-count">{items.length}</span>
      </div>
      <div className="dt-wrap">
        <table className="dt">
          <thead>
            <tr>
              <th>Model</th>
              <th>Split</th>
              <th>State</th>
              <th className="hide-narrow">Date</th>
              <th className="actions">
                <span className="visually-hidden">Open</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.evaluationId}>
                <td className="dt-strong">{item.model.baseModel || item.model.runId}</td>
                <td>{SPLIT_LABEL[item.split]}</td>
                <td>
                  <StateBadge state={item.state} />
                </td>
                <td className="hide-narrow">{dateTime(item.createdAt)}</td>
                <td className="actions">
                  <Link
                    to="/datasets/$datasetId/$versionId/$optionId"
                    params={{ datasetId, versionId, optionId: 'evaluate-model' }}
                    search={{ evaluation: item.evaluationId }}
                    className="ev-open"
                    aria-label={`Open the evaluation of ${item.model.baseModel || item.model.runId} on ${SPLIT_LABEL[item.split]}`}
                  >
                    Open
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** The start part: pick one of your models, say which frames to score, and go. */
function StartPart({ datasetId, versionId }: { datasetId: string; versionId: string }) {
  const api = useApi();
  const text = useEvaluationText();
  const candidates = useQuery(candidatesOptions(api, datasetId, versionId));
  const earlier = useQuery(evaluationsOptions(api, datasetId, versionId));
  const start = useStartEvaluation(datasetId, versionId);
  const [pickedRun, setPickedRun] = useState<string | null>(null);
  const [pickedSplit, setPickedSplit] = useState<string | null>(null);

  const models = candidates.data?.models ?? [];
  const evaluable = models.filter((model) => model.evaluable);
  // The picked model, else the first one that can be evaluated.
  const selected = models.find((model) => model.runId === pickedRun && model.evaluable) ?? evaluable[0];
  const splits = (candidates.data?.splits ?? []).filter((split) => split.id === 'val' || split.id === 'train' || split.id === 'all');
  const splitFrames = (id: string) => splits.find((split) => split.id === id)?.frames ?? 0;
  const split = pickedSplit && splitFrames(pickedSplit) > 0 ? pickedSplit : (splits.find((entry) => entry.frames > 0)?.id ?? 'val');
  const splitLabel = (id: string) => text.splits.find((entry) => entry.id === id)?.label ?? splits.find((entry) => entry.id === id)?.label ?? id;

  // Radio pattern: one tab stop on the picked model; the arrows move the pick over the models that can be evaluated.
  const blocked = models.filter((model) => !model.evaluable);
  const [shownBlocked, setShownBlocked] = useState<boolean | null>(null);
  const blockedOpen = shownBlocked ?? evaluable.length === 0;
  const blockedId = useId();
  const selectedIndex = Math.max(0, evaluable.findIndex((model) => model.runId === selected?.runId));
  const { setItemRef, onKeyDown } = useRovingFocus({
    direction: 'vertical',
    count: evaluable.length,
    activeIndex: selectedIndex,
    onMove: () => undefined,
    onSelect: (index) => setPickedRun(evaluable[index]!.runId),
  });

  const note = !selected
    ? null
    : selected.sameVersion && (split === 'train' || split === 'all')
      ? text.overlapNotes.sameVersion
      : selected.sameVideo && !selected.sameVersion
        ? text.overlapNotes.sameVideo
        : null;

  const loading = candidates.isPending;
  const refusal = start.error ? (isApiError(start.error) ? start.error.message : 'The evaluation could not be started. Try again.') : null;

  return (
    <div className="ev-body">
      {refusal ? (
        <p className="ev-alert warn" role="alert">
          <TriangleAlert aria-hidden="true" />
          <span>{refusal}</span>
        </p>
      ) : null}
      <div className="panel publish-card" aria-label="Evaluate" aria-busy={loading || undefined}>
        <div className="train-card-title">Model</div>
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
          <div className="ev-models" role="radiogroup" aria-label="Model to evaluate" onKeyDown={onKeyDown}>
            {evaluable.map((model, index) => (
              <ModelRow
                key={model.runId}
                model={model}
                selected={model.runId === selected?.runId}
                tabStop={index === selectedIndex}
                setRef={setItemRef(index)}
                onPick={() => setPickedRun(model.runId)}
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
            <div id={blockedId} className="ev-models" role="list" aria-label="Models that cannot be evaluated" hidden={!blockedOpen}>
              {blocked.map((model) => (
                <ModelRow key={model.runId} model={model} selected={false} tabStop={false} setRef={() => undefined} onPick={() => undefined} />
              ))}
            </div>
          </>
        ) : null}
        {loading ? (
          <div className="ev-split">
            <div className="train-card-title ev-split-title">Frames to score</div>
            <span className="skeleton" style={{ width: 340, height: 30 }} />
          </div>
        ) : models.length > 0 ? (
          <div className="ev-split">
            <div className="train-card-title ev-split-title">Frames to score</div>
            <div className="ev-split-row">
              <Segmented
                label="Frames to score"
                value={split}
                onChange={setPickedSplit}
                segments={splits.map((entry) => ({
                  value: entry.id,
                  label: splitLabel(entry.id),
                  count: `${count(entry.frames)}${entry.id === 'all' ? '' : ' frames'}`,
                  disabled: entry.frames === 0,
                }))}
              />
            </div>
            {note ? <Note>{note}</Note> : null}
          </div>
        ) : null}
        <div className="ev-actions">
          <Button
            variant="primary"
            busy={start.isPending}
            disabled={loading || !selected || splitFrames(split) === 0}
            onClick={() => selected && start.mutate({ modelRunId: selected.runId, split: split as 'val' | 'train' | 'all' })}
          >
            Evaluate
          </Button>
          {selected ? <span className="ev-hint">{selected.placement === 'machine' ? 'Runs on your machine.' : 'Runs on the cloud GPU.'}</span> : null}
        </div>
      </div>
      {(earlier.data?.length ?? 0) > 0 ? <EarlierEvaluations datasetId={datasetId} versionId={versionId} items={earlier.data!} /> : null}
    </div>
  );
}

/**
 * Evaluate a model on a dataset version. `?evaluation=` opens that evaluation (its progress, then its result); without it the
 * page starts a new one and lists the earlier ones.
 */
export function EvaluatePage() {
  const { datasetId, versionId } = useParams({ strict: false }) as { datasetId: string; versionId: string };
  const search = useSearch({ strict: false }) as { evaluation?: string };
  const api = useApi();
  const dataset = useQuery(datasetOptions(api, datasetId)).data;
  const version = useQuery(datasetVersionOptions(api, datasetId, versionId)).data;
  const text = useEvaluationText();
  if (search.evaluation) return <EvaluationResult datasetId={datasetId} versionId={versionId} evaluationId={search.evaluation} />;
  return (
    <section className="view export-tool-view" aria-label={text.title}>
      <PageHeader title={`${text.title} on ${[dataset?.name, version?.name].filter(Boolean).join(' ')}`.trim()} />
      <StartPart datasetId={datasetId} versionId={versionId} />
    </section>
  );
}
