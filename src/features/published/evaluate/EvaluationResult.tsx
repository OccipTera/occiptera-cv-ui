import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Check, Circle, CircleAlert, CircleDot, Info, Plus, TriangleAlert } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { useApi } from '@/app/services.tsx';
import { isApiError } from '@/shared/api/problem.ts';
import { Chart } from '@/shared/charts/Chart.tsx';
import { trainingContractOptions, type ContractMetric, type TrainingContract } from '@/features/train/contract.ts';
import type { ConfusionMatrixDocument } from '@/features/train/runs.ts';
import { confusedPairs, heatmapSpecFor } from '@/features/train/results/specs.ts';
import { Tile } from '@/features/train/results/TrainingResults.tsx';
import { Button } from '@/shared/ui/Button.tsx';
import { PageHeader } from '@/shared/ui/PageHeader.tsx';
import { RunProgress } from '@/shared/ui/RunProgress.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { datasetOptions, datasetVersionOptions } from '../queries.ts';
import { ClassTable } from './ClassTable.tsx';
import { count, dateTime, SPLIT_LABEL } from './format.ts';
import { PlacementChip, useEvaluationText } from './parts.tsx';
import { evaluationActive, evaluationKeys, evaluationOptions, readEvaluation, type Evaluation, type EvaluationDocument } from './queries.ts';
import { useStartEvaluation } from './useStartEvaluation.ts';
import { WorstFrames } from './WorstFrames.tsx';
import type { ContractEvaluationText } from '@/features/train/contract.ts';

/** The steps a run shows, each with the API stages that belong to it. */
const STEPS = [
  { label: 'Preparing frames', stages: ['preparing', 'downloading', 'staging', 'cutting'] },
  { label: 'Predicting', stages: ['predicting'] },
  { label: 'Scoring', stages: ['scoring'] },
  { label: 'Saving', stages: ['uploading'] },
];

/** The step a stage belongs to: -1 while nothing has started. */
const stepOf = (stage: string | null | undefined) => STEPS.findIndex((step) => step.stages.includes((stage ?? '').toLowerCase()));

const percentOf = (value: number) => `${Math.round(value * 100)}%`;

/** "Scored on 2 shared classes (car, person). Not scored: bus (...), truck (...)." from the document's class lists. */
function classNotice(doc: EvaluationDocument): string | null {
  const unmatched = doc.unmatched;
  if (unmatched.modelOnly.length === 0 && unmatched.versionOnly.length === 0) return null;
  const nameOf = (classId: number) => doc.classes[classId]?.name ?? `Class ${classId}`;
  const shared = doc.perClass.map((row) => nameOf(row.classId));
  const plural = (n: number, one: string, many: string) => `${count(n)} ${n === 1 ? one : many}`;
  const notScored = [
    ...unmatched.modelOnly.map((row) => `${nameOf(row.classId)} (the model knows it; this version has no ${nameOf(row.classId)} labels; it predicted ${plural(row.predicted, 'box', 'boxes')})`),
    ...unmatched.versionOnly.map((row) => `${nameOf(row.classId)} (${plural(row.objects, 'object', 'objects')} in this version; the model was not trained on it)`),
  ];
  return `Scored on ${plural(shared.length, 'shared class', 'shared classes')} (${shared.join(', ')}). Not scored: ${notScored.join(', ')}.`;
}

/** What the "background" row and column count; shown only with the matrix, which is the only view that has them. */
const BACKGROUND_NOTE = '"Background" means no box: its row counts boxes the model drew where nothing was labelled (false alarms), its column counts labelled boxes the model did not find (misses).';

/** The confusion card: the heatmap with its sentence, or, above 20 classes (or when the document keeps only pairs), the most-confused pairs. */
function Confusion({ doc, sentence }: { doc: EvaluationDocument; sentence: string }) {
  const title = 'What the model got right and wrong';
  const matrix: ConfusionMatrixDocument | null =
    doc.confusion.classes && doc.confusion.matrix && doc.confusion.matrix.length === doc.confusion.classes.length && doc.confusion.matrix.every((row) => row.length === doc.confusion.classes!.length)
      ? { type: 'confusion-matrix', classes: doc.confusion.classes, matrix: doc.confusion.matrix }
      : null;
  const spec = matrix ? heatmapSpecFor(matrix, title, `${sentence} ${BACKGROUND_NOTE}`, { row: 'Labelled', column: 'Predicted' }) : null;
  if (spec) return <Chart spec={spec} />;
  const pairs = matrix
    ? confusedPairs(matrix)
    : (doc.confusion.pairs ?? []).map((pair) => ({ from: doc.classes[pair.trueClassId]?.name ?? '', to: doc.classes[pair.predictedClassId]?.name ?? '', count: pair.count }));
  return (
    <>
      <div className="res-card-head">
        <h3 className="res-card-title">{title}</h3>
      </div>
      <ul className="res-pairs">
        {pairs.map((pair) => (
          <li key={`${pair.from}/${pair.to}`}>
            <span>
              {pair.from} → {pair.to}
            </span>
            <b>{pair.count}</b>
          </li>
        ))}
      </ul>
      <p className="res-sentence">{sentence}</p>
    </>
  );
}

/** The result of a detection model. Phase 1 renders this task only. */
function DetectResult({
  datasetId,
  versionId,
  evaluation,
  doc,
  contract,
  text,
  jobId,
}: {
  datasetId: string;
  versionId: string;
  evaluation: Evaluation;
  doc: EvaluationDocument;
  contract: TrainingContract | undefined;
  text: ContractEvaluationText;
  jobId: string | null;
}) {
  const metricById = useMemo(() => new Map((contract?.metrics ?? []).map((metric) => [metric.id, metric])), [contract]);
  const family = contract?.families.find((entry) => entry.id === evaluation.model.family);
  // The tiles are the metrics the family's evaluation lists, in its order (the document's own, when the contract does not say).
  const metricIds = family?.evaluation?.metrics.length ? family.evaluation.metrics : Object.keys(doc.metrics);
  const confidence = doc.confusion.confidence || doc.settings.confidence;
  const notice = classNotice(doc);
  const metricOf = (id: string): ContractMetric | undefined => metricById.get(id);
  return (
    <div className="ev-body">
      {notice ? (
        <p className="ev-note" role="status">
          <TriangleAlert aria-hidden="true" />
          <span>{notice}</span>
        </p>
      ) : null}
      <div className="ev-tilegrid" role="list" aria-label="Scores">
        {metricIds.map((id) => (
          <Tile key={id} label={metricOf(id)?.label ?? id} help={metricOf(id)?.help ?? ''} value={doc.metrics[id] ?? null} metric={metricOf(id)} />
        ))}
      </div>
      <p className="ev-line">Precision and recall are measured at {percentOf(confidence)} confidence, where this model scores best.</p>
      <div className="ev-two">
        <section className="res-card" aria-label="Scores by class">
          <div className="res-card-head ev-sorted-head">
            <h3 className="ev-card-title">
              Scores by class<span className="ev-sort">weakest first</span>
            </h3>
          </div>
          <ClassTable doc={doc} />
        </section>
        <section className="res-card" aria-label="What the model got right and wrong">
          <Confusion doc={doc} sentence={text.confusion.replace('{confidence}', percentOf(doc.confusion.confidence || confidence))} />
        </section>
      </div>
      <WorstFrames datasetId={datasetId} versionId={versionId} evaluationId={evaluation.evaluationId} doc={doc} jobId={jobId} help={text.worstFramesHelp} />
    </div>
  );
}

/** One renderer per task a document can be for. A task with none here is "cannot be shown yet", never a broken page. */
const RENDERERS: Record<string, typeof DetectResult> = { detect: DetectResult };

function Steps({ stage }: { stage: string | null | undefined }) {
  const current = stepOf(stage);
  return (
    <ol className="ev-stages" aria-label="Steps">
      {STEPS.map((step, index) => (
        <li key={step.label} className={index < current ? 'done' : index === current ? 'now' : ''} aria-current={index === current ? 'step' : undefined}>
          {index < current ? <Check aria-hidden="true" /> : index === current ? <CircleDot aria-hidden="true" /> : <Circle aria-hidden="true" />}
          {step.label}
        </li>
      ))}
    </ol>
  );
}

function Alert({ tone = 'danger', children }: { tone?: 'danger' | 'warn'; children: ReactNode }) {
  return (
    <p className={`ev-alert${tone === 'warn' ? ' warn' : ''}`} role="alert">
      <CircleAlert aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

/** One evaluation (`?evaluation=`): its progress while it runs, why it stopped, or its result. */
export function EvaluationResult({ datasetId, versionId, evaluationId }: { datasetId: string; versionId: string; evaluationId: string }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const text = useEvaluationText();
  const contract = useQuery(trainingContractOptions(api)).data;
  const dataset = useQuery(datasetOptions(api, datasetId)).data;
  const version = useQuery(datasetVersionOptions(api, datasetId, versionId)).data;
  const query = useQuery(evaluationOptions(api, datasetId, versionId, evaluationId));
  const evaluation = query.data ?? null;
  const again = useStartEvaluation(datasetId, versionId);

  const cancel = useMutation({
    mutationFn: async () => {
      const response = await api.POST('/api/v1/datasets/{dataset_id}/versions/{version_id}/evaluations/{evaluation_id}/cancel', {
        params: { path: { dataset_id: datasetId, version_id: versionId, evaluation_id: evaluationId } },
      });
      return readEvaluation(response.data);
    },
    onSuccess: (next) => {
      if (next) queryClient.setQueryData(evaluationKeys.one(datasetId, versionId, evaluationId), next);
      void queryClient.invalidateQueries({ queryKey: evaluationKeys.one(datasetId, versionId, evaluationId) });
    },
  });

  const versionName = [dataset?.name, version?.name].filter(Boolean).join(' ');
  const jobId = dataset?.jobDeleted ? null : (version?.jobId ?? dataset?.sourceJobIds?.[0] ?? null);
  const startPage = (
    <Link to="/datasets/$datasetId/$versionId/$optionId" params={{ datasetId, versionId, optionId: 'evaluate-model' }} className="ev-link">
      All evaluations
    </Link>
  );

  if (query.isPending) {
    return (
      <section className="view export-tool-view" aria-label={text.title}>
        <PageHeader title={text.title} />
        <div className="ev-body">
          <Skeleton shape="lines" count={3} label="Loading the evaluation" />
        </div>
      </section>
    );
  }
  if (!evaluation) {
    const gone = isApiError(query.error) && query.error.status === 404;
    return (
      <section className="view export-tool-view" aria-label={text.title}>
        <PageHeader title={text.title} />
        <div className="ev-body">
          <Alert tone="warn">{gone || !query.error ? 'This evaluation was not found. It may have been deleted with its version.' : 'This evaluation could not be opened.'}</Alert>
          <p>{startPage}</p>
        </div>
      </section>
    );
  }

  const { state } = evaluation;
  const doc = evaluation.document;
  const active = evaluationActive(state);
  const modelName = evaluation.model.baseModel || evaluation.model.runId;
  const frames = doc ? ` · ${count(doc.frames.evaluated)}${doc.frames.sampled ? ` of ${count(doc.frames.inSplit)}` : ''} frames` : '';
  const title = `${modelName} on ${versionName} · ${SPLIT_LABEL[evaluation.split]}${frames}`.replace(' on  ·', ' ·');
  const machine = evaluation.placement === 'machine';
  const started = `Started ${dateTime(evaluation.createdAt)}${machine ? ' · Evaluated on your machine' : ''}`;
  const refusal = again.error ? (isApiError(again.error) ? again.error.message : 'The evaluation could not be started. Try again.') : null;

  const evaluateAgain = (
    <Button variant="primary" busy={again.isPending} disabled={evaluation.model.deleted} onClick={() => again.mutate({ modelRunId: evaluation.model.runId, split: evaluation.split })}>
      Evaluate again
    </Button>
  );
  const another = (
    <Link to="/datasets/$datasetId/$versionId/$optionId" params={{ datasetId, versionId, optionId: 'evaluate-model' }} className="btn btn-secondary">
      <Plus aria-hidden="true" />
      Evaluate another model
    </Link>
  );
  const actions = state === 'COMPLETED' ? another : state === 'FAILED' || state === 'CANCELLED' ? evaluateAgain : null;

  const renderer = RENDERERS[evaluation.model.task];
  let body: ReactNode;
  if (active) {
    body = (
      <div className="ev-body">
        <div className="panel publish-card ev-run" aria-label="Progress">
          <RunProgress
            run={{ state, stage: evaluation.stage, percent: evaluation.percent, error: null }}
            variant="full"
            title="Evaluation"
            queuedLabel={machine ? 'Waiting for your machine' : 'Waiting for a GPU worker'}
          />
          <Steps stage={state === 'QUEUED' ? null : evaluation.stage} />
          <div className="ev-run-actions">
            <Button busy={cancel.isPending} onClick={() => cancel.mutate()}>
              Cancel
            </Button>
            <span className="ev-hint">You can leave this page. You will be notified when it is done.</span>
          </div>
        </div>
      </div>
    );
  } else if (state === 'FAILED') {
    body = (
      <div className="ev-body">
        <Alert>{evaluation.error || 'The evaluation could not be run.'}</Alert>
        <div className="panel publish-card">
          <p className="ev-sub">Nothing was scored. Try again, or pick another model.</p>
        </div>
      </div>
    );
  } else if (state === 'CANCELLED') {
    body = (
      <div className="ev-body">
        <p className="ev-note neutral ev-note-wide" role="status">
          <Info aria-hidden="true" />
          <span>This evaluation was cancelled.</span>
        </p>
      </div>
    );
  } else if (state === 'COMPLETED' && !doc) {
    body = (
      <div className="ev-body">
        <Alert>{evaluation.error || 'The evaluation result could not be read.'}</Alert>
      </div>
    );
  } else if (state === 'COMPLETED' && doc && !renderer) {
    body = (
      <div className="ev-body">
        <p className="ev-note neutral ev-note-wide" role="status">
          <Info aria-hidden="true" />
          <span>This kind of model cannot be shown yet.</span>
        </p>
      </div>
    );
  } else if (state === 'COMPLETED' && doc && renderer) {
    const Render = renderer;
    body = <Render datasetId={datasetId} versionId={versionId} evaluation={evaluation} doc={doc} contract={contract} text={text} jobId={jobId} />;
  } else {
    body = (
      <div className="ev-body">
        <Alert tone="warn">This evaluation is in a state this page does not know ({state.toLowerCase() || 'unknown'}).</Alert>
      </div>
    );
  }

  return (
    <section className="view export-tool-view" aria-label={text.title}>
      <PageHeader title={title}>{actions}</PageHeader>
      <div className="ev-meta-row">
        <PlacementChip placement={evaluation.placement} />
        <span>{started}</span>
        {startPage}
      </div>
      {refusal ? (
        <div className="ev-body">
          <Alert tone="warn">{refusal}</Alert>
        </div>
      ) : null}
      {body}
    </section>
  );
}
