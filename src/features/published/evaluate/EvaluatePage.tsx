import { useParams, useSearch } from '@tanstack/react-router';
import { EvaluationResult } from './EvaluationResult.tsx';

/**
 * One evaluation of a dataset version (`?evaluation=`): its progress, then its result. The start part moved to the
 * Evaluate tool at /tools/evaluate (#837); the router redirects the old start address there, so this page only
 * ever renders with an evaluation named.
 */
export function EvaluatePage() {
  const { datasetId, versionId } = useParams({ strict: false }) as { datasetId: string; versionId: string };
  const search = useSearch({ strict: false }) as { evaluation?: string };
  if (!search.evaluation) return null;
  return <EvaluationResult datasetId={datasetId} versionId={versionId} evaluationId={search.evaluation} />;
}
