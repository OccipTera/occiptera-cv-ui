import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { useEditor } from '@/features/annotate/EditorProvider.tsx';
import { useSaveAnnotations } from '@/features/annotate/useSaveAnnotations.ts';
import { jobKeys, workspaceOptions } from '@/features/jobs/queries.ts';
import { parseWorkflow } from '@/features/workspace/workflow.ts';
import { Button } from '@/shared/ui/Button.tsx';
import { ProgressBar } from '@/shared/ui/ProgressBar.tsx';
import { toast } from '@/shared/ui/toast.ts';
import { currentRun, isActive, runSummary, trackingKeys, trackingModelsOptions, trackingRunsOptions } from './runs.ts';
import styles from './TrackPage.module.css';

/**
 * The Track step: choose a model, start tracking, watch it, stop it. What is on screen comes
 * from the server's run list, so refreshing the page in the middle of a run shows the same run
 * and Start stays disabled while one is in progress.
 */
export function TrackPage() {
  const { jobId } = useParams({ strict: false }) as { jobId: string };
  const api = useApi();
  const queryClient = useQueryClient();
  const workspace = useQuery(workspaceOptions(api, jobId)).data;
  const runs = useQuery(trackingRunsOptions(api, jobId));
  const models = useQuery(trackingModelsOptions(api));
  const objects = useEditor((s) => s.objects);
  const dirty = useEditor((s) => s.isDirty());
  const saver = useSaveAnnotations(jobId);

  const run = currentRun(runs.data ?? []);
  const active = isActive(run);
  const video = (workspace?.video ?? {}) as { frameCount?: number | null; fileName?: string };
  const objectCount = Object.keys(objects).length;
  const workflow = parseWorkflow(workspace?.workflow);

  const [modelId, setModelId] = useState<string | null>(null);
  const chosen = modelId ?? models.data?.find((m) => m.default)?.id ?? models.data?.[0]?.id ?? '-1';

  // One key per attempt: retrying a request that may or may not have arrived cannot start a second run.
  const attemptKey = useRef<string | null>(null);

  const start = useMutation({
    mutationFn: async () => {
      if (dirty) await saver.save({}); // track what is on screen, not what was last saved
      attemptKey.current ??= crypto.randomUUID();
      return (
        await api.POST('/api/v1/jobs/{job_id}/tracking-runs', {
          params: { path: { job_id: jobId }, header: { 'Idempotency-Key': attemptKey.current } },
          body: { modelId: chosen },
        })
      ).data!;
    },
    onSuccess: () => {
      attemptKey.current = null;
      void queryClient.invalidateQueries({ queryKey: trackingKeys.runs(jobId) });
      void queryClient.invalidateQueries({ queryKey: jobKeys.lists() });
    },
  });

  const cancel = useMutation({
    mutationFn: async (runId: string) =>
      (await api.POST('/api/v1/jobs/{job_id}/tracking-runs/{run_id}/cancel', { params: { path: { job_id: jobId, run_id: runId } } })).data,
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: trackingKeys.runs(jobId) }),
  });

  // When a run reaches an end state, what the job offers next has changed (steps unlock, cards update).
  const lastState = useRef<string | null>(null);
  useEffect(() => {
    const state = run?.state.toUpperCase() ?? null;
    if (lastState.current && isActive({ state: lastState.current }) && state && !isActive({ state })) {
      void queryClient.invalidateQueries({ queryKey: jobKeys.workspace(jobId) });
      void queryClient.invalidateQueries({ queryKey: jobKeys.lists() });
      if (state === 'COMPLETED') toast.success('Tracking finished.', `tracked-${run?.runId}`);
    }
    lastState.current = state;
  }, [run?.state, run?.runId, jobId, queryClient]);

  const blocker = !video.fileName
    ? 'Upload a video first.'
    : objectCount === 0
      ? 'Draw at least one box in the Annotate step.'
      : active
        ? 'A run is already in progress.'
        : null;
  const state = run?.state.toUpperCase();

  return (
    <section className={styles.page}>
      <h2>Track</h2>
      <p className={styles.lead}>
        {video.frameCount ? `${video.frameCount} frames` : 'The video'} and {objectCount} object{objectCount === 1 ? '' : 's'} will be tracked.
      </p>
      {workflow.trackingOutOfDate ? (
        <p role="status" className={styles.warn}>
          The boxes changed since the last tracking run. Track again to bring the results up to date.
        </p>
      ) : null}

      <div className={styles.controls}>
        <label>
          Model{' '}
          <select value={chosen} disabled={active} onChange={(event) => setModelId(event.target.value)}>
            {(models.data ?? []).map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        <Button variant="primary" busy={start.isPending} disabled={Boolean(blocker)} title={blocker ?? undefined} onClick={() => start.mutate()}>
          {state === 'COMPLETED' || state === 'FAILED' || state === 'CANCELLED' ? 'Track again' : 'Start tracking'}
        </Button>
        {blocker && !active ? <span className={styles.hint}>{blocker}</span> : null}
      </div>

      {run ? (
        <div className={styles.run} aria-label="Tracking run">
          <ProgressBar
            percent={run.progress ?? 0}
            label={runSummary(run)}
            done={state === 'COMPLETED'}
          />
          {state === 'FAILED' && run.error ? <p role="alert" className={styles.error}>{run.error}</p> : null}
          {active && state !== 'CANCELLING' ? (
            <Button busy={cancel.isPending} onClick={() => cancel.mutate(run.runId)}>
              Stop
            </Button>
          ) : null}
          {state === 'COMPLETED' ? (
            <p>
              <Link to="/jobs/$jobId/fix" params={{ jobId }}>
                Check the results in Fix
              </Link>
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
