import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { CircleAlert, GitCompare } from 'lucide-react';
import { useMemo } from 'react';
import { useApi } from '@/app/services.tsx';
import { presetById, trainingContractOptions, type TrainingContract } from '@/features/train/contract.ts';
import { libraryModelsOptions } from '@/features/library/queries.ts';
import { modelScore } from '@/features/library/modelScore.ts';
import { tierHeld, useTierAllowed } from '@/features/train/entitlement.ts';
import { earlierValue, trainingModelsOptions } from '@/features/train/runs.ts';
import { isApiError } from '@/shared/api/problem.ts';
import { Button } from '@/shared/ui/Button.tsx';
import { EmptyState } from '@/shared/ui/EmptyState.tsx';
import { PageHeader } from '@/shared/ui/PageHeader.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { dateTime } from '../evaluate/format.ts';
import { datasetOutputsOptions, datasetVersionOptions } from '../queries.ts';
import { ComparisonResult } from './ComparisonResult.tsx';
import { comparisonOptions } from './queries.ts';
import { RunPicker, type PickerRun } from './RunPicker.tsx';
import './ComparePage.css';

/** The ids the API accepts: the same characters and length its route checks before it reads anything. */
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** The `runs` address as ids: 2 to 5 of the safe characters, each once; null when the list is not that, so the picker shows instead. */
function parseRunIds(value: string | undefined): string[] | null {
  if (!value) return null;
  const ids = value.split(',');
  if (ids.length < 2 || ids.length > 5) return null;
  if (!ids.every((id) => SAFE_ID.test(id))) return null;
  if (new Set(ids).size !== ids.length) return null;
  return ids;
}

/** The `pick` address as ids: the ones the table shows ticked; an entry that is not a safe id is dropped. */
function parsePickIds(value: string | undefined): string[] {
  if (!value) return [];
  return [...new Set(value.split(',').filter((id) => SAFE_ID.test(id)))];
}

/** The short settings line of a run: the preset's label, then the plain parameters the run recorded, in the contract's order. */
function settingsLine(contract: TrainingContract | undefined, settings: Record<string, unknown>): string {
  const preset = presetById(contract, settings.preset == null ? null : String(settings.preset));
  const parts = [preset?.label ?? ''];
  for (const parameter of contract?.parameters ?? []) {
    if (parameter.advanced) continue;
    const value = earlierValue(settings, parameter);
    if (value != null) parts.push(`${value} ${parameter.label.toLowerCase()}`);
  }
  return parts.filter((part) => part !== '').join(', ');
}

/** The comparison's loading shape: two boxed tables of grey rows and two chart cards, as the mock draws it. */
function LoadingBody() {
  return (
    <div className="cmp-body" role="status" aria-busy="true" aria-label="Loading the comparison">
      {[7, 5].map((rows, index) => (
        <section className="box" key={index}>
          <div className="box-head">
            <span className="skeleton" style={{ height: 14, width: index === 0 ? 60 : 72 }} />
          </div>
          <div className="cmp-skel">
            {Array.from({ length: rows }, (_, row) => (
              <div className="cmp-skel-row" key={row}>
                <span className="skeleton" style={{ height: 14, width: '70%' }} />
                <span className="skeleton" style={{ height: 14, width: '45%' }} />
                <span className="skeleton" style={{ height: 14, width: '45%' }} />
                <span className="skeleton" style={{ height: 14, width: '45%' }} />
              </div>
            ))}
          </div>
        </section>
      ))}
      <div className="res-grid">
        <span className="skeleton" style={{ height: 280 }} />
        <span className="skeleton" style={{ height: 280 }} />
      </div>
    </div>
  );
}

/**
 * The Compare runs page (#265): the run picker when the address holds no comparison, the comparison itself
 * when `?runs=` names 2 to 5 of the version's finished training runs. The address is the comparison, so it can
 * be reloaded and bookmarked; "Change runs" goes back to the picker with the same runs ticked.
 */
export function ComparePage() {
  const { datasetId, versionId } = useParams({ strict: false }) as { datasetId: string; versionId: string };
  const search = useSearch({ strict: false }) as { runs?: string; pick?: string };
  const api = useApi();
  const navigate = useNavigate();
  const contract = useQuery(trainingContractOptions(api)).data;
  const models = useQuery(trainingModelsOptions(api)).data;
  const outputs = useQuery(datasetOutputsOptions(api, datasetId, versionId)).data?.items;
  const library = useQuery(libraryModelsOptions(api)).data;
  const version = useQuery(datasetVersionOptions(api, datasetId, versionId)).data;
  const tierAllowed = useTierAllowed();
  const runIds = parseRunIds(search.runs);
  const comparison = useQuery({ ...comparisonOptions(api, datasetId, versionId, runIds ?? []), enabled: runIds != null });

  // The version's finished training runs, oldest first, of the tiers the account holds: a run whose model the
  // catalogue does not name has an unknown tier, which the API counts as licensed, so it stays hidden (#242).
  const candidates = useMemo<PickerRun[]>(() => {
    // The scores come from the Models list, by run id; the output's own model run id is the fallback.
    const scoreByRun = new Map((library ?? []).map((row) => [row.runId, modelScore(row.finalMetrics)]));
    const modelsById = new Map((models ?? []).map((model) => [model.id, model]));
    return (outputs ?? [])
      .filter((output) => output.tool === 'train' && output.state.toUpperCase() === 'COMPLETED')
      .filter((output) => tierHeld(output.settings, models ?? [], contract, tierAllowed))
      .sort((a, b) => String(a.endedAt ?? a.createdAt ?? '').localeCompare(String(b.endedAt ?? b.createdAt ?? '')))
      .map((output) => {
        const modelId = output.settings?.modelId == null ? null : String(output.settings.modelId);
        const model = modelId == null ? undefined : modelsById.get(modelId);
        const task = output.settings?.task == null ? '' : String(output.settings.task);
        return {
          id: output.outputId,
          name: model?.name ?? modelId ?? output.outputId,
          task: contract?.tasks.find((candidate) => candidate.id === task)?.label ?? task,
          settings: settingsLine(contract, output.settings ?? {}),
          finished: dateTime(output.endedAt),
          score: scoreByRun.get(output.outputId) ?? scoreByRun.get(output.result?.modelRunId ?? '') ?? null,
        };
      });
  }, [outputs, models, library, contract, tierAllowed]);

  const modelNames = useMemo(() => Object.fromEntries((models ?? []).map((model) => [model.id, model.name])), [models]);
  const toOption = (optionId: string, query: { runs?: string; pick?: string }) =>
    navigate({ to: '/datasets/$datasetId/$versionId/$optionId', params: { datasetId, versionId, optionId }, search: query });

  if (runIds != null) {
    return (
      <section className="view export-tool-view" aria-label="Compare runs">
        <PageHeader title="Compare runs">
          {comparison.isSuccess ? <Button onClick={() => toOption('experiment', { pick: runIds.join(',') })}>Change runs</Button> : null}
        </PageHeader>
        {comparison.isPending || contract == null ? (
          <LoadingBody />
        ) : comparison.isError ? (
          <section className="box" role="alert">
            <EmptyState
              icon={<CircleAlert size={28} />}
              action={
                <Button variant="primary" onClick={() => toOption('experiment', { pick: runIds.join(',') })}>
                  Choose runs
                </Button>
              }
            >
              {isApiError(comparison.error) ? comparison.error.message : 'The comparison could not be read.'}
            </EmptyState>
          </section>
        ) : (
          <ComparisonResult comparison={comparison.data} contract={contract} modelNames={modelNames} />
        )}
      </section>
    );
  }
  if (outputs == null) {
    return (
      <section className="view export-tool-view" aria-label="Compare runs">
        <PageHeader title="Compare runs" />
        <div className="cmp-body">
          <Skeleton shape="lines" count={4} label="Loading the runs" />
        </div>
      </section>
    );
  }
  if (candidates.length < 2) {
    return (
      <section className="view export-tool-view" aria-label="Compare runs">
        <PageHeader title="Compare runs" />
        <div className="cmp-body">
          <section className="box">
            <EmptyState
              icon={<GitCompare size={28} />}
              action={
                <Link to="/datasets/$datasetId/$versionId/$optionId" params={{ datasetId, versionId, optionId: 'train' }} className="btn btn-primary">
                  Train a model
                </Link>
              }
            >
              Two finished runs are needed
            </EmptyState>
          </section>
        </div>
      </section>
    );
  }
  return (
    <section className="view export-tool-view" aria-label="Compare runs">
      <RunPicker key={search.pick ?? ''} runs={candidates} initial={parsePickIds(search.pick)} versionName={version?.name} onCompare={(ids) => toOption('experiment', { runs: ids.join(',') })} />
    </section>
  );
}