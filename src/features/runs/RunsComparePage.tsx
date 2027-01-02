import { useQuery } from '@tanstack/react-query';
import { getRouteApi, Link } from '@tanstack/react-router';
import { CircleAlert, GitCompare } from 'lucide-react';
import { useMemo } from 'react';
import { useApi } from '@/app/services.tsx';
import { ComparisonResult } from '@/features/published/compare/ComparisonResult.tsx';
import { comparisonOptions } from '@/features/published/compare/queries.ts';
import { trainingContractOptions } from '@/features/train/contract.ts';
import { trainingModelsOptions } from '@/features/train/runs.ts';
import { isApiError } from '@/shared/api/problem.ts';
import { EmptyState } from '@/shared/ui/EmptyState.tsx';
import { PageHeader } from '@/shared/ui/PageHeader.tsx';
import { parseRunIds } from './comparable.ts';

const route = getRouteApi('/runs/compare');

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
 * The Compare runs page (#832): the comparison of the version's finished training runs the address names. The
 * address is the comparison, so it can be reloaded and bookmarked; "Change runs" goes back to the Runs table
 * with the same runs ticked.
 */
export function RunsComparePage() {
  const search = route.useSearch();
  const api = useApi();
  const contract = useQuery(trainingContractOptions(api)).data;
  const models = useQuery(trainingModelsOptions(api)).data;
  const runIds = parseRunIds(search.runs);
  const ready = runIds != null && Boolean(search.dataset) && Boolean(search.version);
  const comparison = useQuery({ ...comparisonOptions(api, search.dataset ?? '', search.version ?? '', runIds ?? []), enabled: ready });
  const modelNames = useMemo(() => Object.fromEntries((models ?? []).map((model) => [model.id, model.name])), [models]);
  // Back to the Runs table on the finished training runs of the version, the compared ones ticked.
  const back = { kind: 'training', status: 'finished', ...(search.dataset ? { dataset: search.dataset } : {}), ...(runIds?.length ? { pick: runIds.join(',') } : {}) };

  if (!ready) {
    return (
      <section className="view export-tool-view" aria-label="Compare runs">
        <PageHeader title="Compare runs" />
        <div className="cmp-body">
          <section className="box">
            <EmptyState
              icon={<GitCompare size={28} />}
              action={
                <Link to="/runs" search={{ kind: 'training', status: 'finished' }} className="btn btn-primary">
                  See the finished runs
                </Link>
              }
            >
              Choose two to five finished runs
            </EmptyState>
          </section>
        </div>
      </section>
    );
  }

  return (
    <section className="view export-tool-view" aria-label="Compare runs">
      <PageHeader title="Compare runs">
        {comparison.isSuccess ? (
          <Link to="/runs" search={back} className="btn">
            Change runs
          </Link>
        ) : null}
      </PageHeader>
      {comparison.isPending || contract == null ? (
        <LoadingBody />
      ) : comparison.isError ? (
        <section className="box" role="alert">
          <EmptyState
            icon={<CircleAlert size={28} />}
            action={
              <Link to="/runs" search={back} className="btn btn-primary">
                Change runs
              </Link>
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