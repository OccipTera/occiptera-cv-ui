/**
 * Where each kind of run opens, in one place: the dataset tool of its version, the models list, or the
 * job's review or track page. A later piece (the Runs page) reads the same helper, so a moved page is a
 * type error here and nowhere else.
 */

/** The ids a run carries that decide where it opens. */
export interface RunRef {
  kind: string;
  jobId?: string | null;
  runId?: string | null;
  datasetId?: string | null;
  versionId?: string | null;
  trainingRunId?: string | null;
  evaluationId?: string | null;
  exportId?: string | null;
  predictionId?: string | null;
}

/** The router link of a run, as `Link` takes it: `to`, its params and its search. */
export type RunTarget =
  | { to: '/datasets/$datasetId'; params: { datasetId: string }; search?: { version?: string } }
  | { to: '/datasets/$datasetId/$versionId/$optionId'; params: { datasetId: string; versionId: string; optionId: string }; search?: { run?: string; evaluation?: string; from?: string } }
  | { to: '/runs/$runId'; params: { runId: string }; search?: Record<string, never> }
  | { to: '/tools/train'; params?: Record<string, never>; search?: { dataset?: string; version?: string; from?: string } }
  | { to: '/tools/export'; params?: Record<string, never>; search?: { dataset?: string; version?: string } }
  | { to: '/tools/evaluate'; params?: Record<string, never>; search?: { dataset?: string; version?: string } }
  | { to: '/models'; params?: Record<string, never>; search?: Record<string, never> }
  | { to: '/jobs/$jobId/review'; params: { jobId: string }; search?: Record<string, never> }
  | { to: '/jobs/$jobId/track'; params: { jobId: string }; search?: Record<string, never> };

/** Where a run opens: its run page for a training run, its version's tool for the dataset kinds, the models list for a try-out or an export, the job's review or track page for the rest. */
export function runLink(run: RunRef): RunTarget {
  const kind = run.kind;
  if (kind === 'quality' || kind === 'reanchor') return { to: '/jobs/$jobId/review', params: { jobId: run.jobId ?? '' } };
  if (kind === 'prediction' || kind === 'model-export') return { to: '/models' };
  if (kind === 'training') {
    const id = run.trainingRunId ?? run.runId ?? '';
    if (id) return { to: '/runs/$runId', params: { runId: id } };
  }
  if (run.datasetId && kind === 'publish') {
    return { to: '/datasets/$datasetId', params: { datasetId: run.datasetId }, ...(run.versionId ? { search: { version: run.versionId } } : {}) };
  }
  if (run.datasetId && run.versionId && kind === 'export') return { to: '/tools/export', search: { dataset: run.datasetId, version: run.versionId } };
  if (run.datasetId && run.versionId && kind === 'evaluation') {
    return { to: '/datasets/$datasetId/$versionId/$optionId', params: { datasetId: run.datasetId, versionId: run.versionId, optionId: 'evaluate-model' }, search: { evaluation: run.evaluationId ?? run.runId ?? '' } };
  }
  // A dataset kind with no dataset (or no version) falls back to the job, and so does tracking and anything new.
  return run.jobId ? { to: '/jobs/$jobId/track', params: { jobId: run.jobId } } : { to: '/models' };
}

/**
 * Where "Run again" starts the same work: the Train tool for a training run (naming the session with `from=`), the
 * version's tool for the other dataset kinds, the job's Track step for the job kinds, the models list for a try-out
 * or a model export. Null when the run carries no ids to start from, or is a kind that has no "run again".
 */
export function runAgainLink(run: RunRef): RunTarget | null {
  const kind = run.kind;
  if (kind === 'tracking' || kind === 'reanchor' || kind === 'quality') {
    return run.jobId ? { to: '/jobs/$jobId/track', params: { jobId: run.jobId } } : null;
  }
  if (kind === 'prediction' || kind === 'model-export') return { to: '/models' };
  if (kind === 'training') {
    if (!run.datasetId || !run.versionId) return null;
    return { to: '/tools/train', search: { dataset: run.datasetId, version: run.versionId, from: run.trainingRunId ?? run.runId ?? '' } };
  }
  if (kind === 'export') {
    if (!run.datasetId || !run.versionId) return null;
    return { to: '/tools/export', search: { dataset: run.datasetId, version: run.versionId } };
  }
  if (kind === 'evaluation') {
    if (!run.datasetId || !run.versionId) return null;
    return { to: '/tools/evaluate', search: { dataset: run.datasetId, version: run.versionId } };
  }
  return null;
}
