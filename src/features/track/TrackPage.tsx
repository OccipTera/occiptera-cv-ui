import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { useEditor } from '@/features/annotate/EditorProvider.tsx';
import { useSaveAnnotations } from '@/features/annotate/useSaveAnnotations.ts';
import { datasetImagePath } from '@/features/dataset/datasetImage.ts';
import { AuthedImage } from '@/shared/ui/AuthedImage.tsx';
import { parseIssues, parseSummary, type Issue } from '@/features/fix/issues.ts';
import { useQualityCheck } from '@/features/fix/useQualityCheck.ts';
import { shownPercent } from '@/features/jobs/model.ts';
import { jobKeys, workspaceOptions } from '@/features/jobs/queries.ts';
import { refreshRuns, useJobRuns } from '@/features/runs/jobRuns.ts';
import { isUnlocked, parseWorkflow } from '@/features/workspace/workflow.ts';
import { formatEta, relativeTime } from '@/shared/lib/format.ts';
import { useRovingFocus } from '@/shared/a11y/rovingFocus.tsx';
import { Button } from '@/shared/ui/Button.tsx';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog.tsx';
import { useDatasetPaths } from '@/features/dataset/datasetPaths.ts';
import { useNow, waitingHint } from '@/shared/lib/coldStart.ts';
import { toast } from '@/shared/ui/toast.ts';
import { isActive, runSummary, trackingModelsOptions, trackingRunFrom } from './runs.ts';

/** Rough frames per second for one object on a mid-range GPU, by model size; replaced by real numbers once a run reports them. */
const MODEL_BASE_FRAMES_PER_SEC: Array<[string, number]> = [
  ['tiny', 25],
  ['base_plus', 12],
  ['large', 5],
];

const modelKey = (jobId: string) => `cvf.trackModel.${jobId}`;
function readModel(jobId: string): string | null {
  try {
    return window.localStorage.getItem(modelKey(jobId));
  } catch {
    return null;
  }
}
function writeModel(jobId: string, id: string): void {
  try {
    window.localStorage.setItem(modelKey(jobId), id);
  } catch {
    /* the choice just is not remembered */
  }
}

function CheckCircleIcon() {
  return (
    <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="10" />
      <path d="M8 12.5l2.5 2.5L16 9.5" />
    </svg>
  );
}

function FlaggedThumb({ jobId, issue, onOpen }: { jobId: string; issue: Issue; onOpen: () => void }) {
  const count = issue.errors.length + issue.warnings.length;
  return (
    <button type="button" className={`issue-thumb${issue.status !== 'pending' ? ' reviewed' : ''}`} title={`${issue.fileName} — ${count} issue${count === 1 ? '' : 's'}`} onClick={onOpen}>
      <span className="issue-thumb-media"><AuthedImage className="issue-thumb-img" src={datasetImagePath(jobId, `previews/${issue.frameId}.jpg`)} alt={issue.fileName} decoding="async" /></span>
      <span className="issue-thumb-name">{issue.fileName}</span>
      <span className="issue-thumb-count">{count}</span>
    </button>
  );
}

/**
 * The Track & fix step, as in the first client: pick a tracking model, run it, and see the quality
 * check's verdict with the flagged frames. What is on screen comes from the server's run list and the
 * job's quality result, so refreshing in the middle of a run shows the same run.
 */
export function TrackPage() {
  const { jobId } = useParams({ strict: false }) as { jobId: string };
  const api = useApi();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const workspace = useQuery(workspaceOptions(api, jobId)).data;
  const { latestOf } = useJobRuns(jobId);
  const models = useQuery(trackingModelsOptions(api));
  const objects = useEditor((s) => s.objects);
  const dirty = useEditor((s) => s.isDirty());
  const saver = useSaveAnnotations(jobId);
  const quality = useQualityCheck(jobId);

  const run = trackingRunFrom(latestOf('tracking'));
  const active = isActive(run);
  const video = (workspace?.video ?? {}) as { frameCount?: number | null; fileName?: string };
  const objectCount = Object.keys(objects).length;
  const workflow = parseWorkflow(workspace?.workflow);
  const frames = video.frameCount ?? 0;
  const state = run?.state.toUpperCase();
  // A run waiting for a worker: after a while say why (a GPU worker from idle takes a few minutes to start).
  const waiting = state === 'QUEUED' || state === 'STARTING' || state === 'RETRYING';
  const waitingNow = useNow(waiting);

  // The model picked for this job is remembered, so coming back to the step shows it rather than the first one.
  const [modelId, pickModel] = useState<string | null>(() => readModel(jobId));
  const setModelId = (id: string) => {
    pickModel(id);
    writeModel(jobId, id);
  };
  const chosen = modelId ?? models.data?.find((m) => m.default)?.id ?? models.data?.[0]?.id ?? '-1';

  // Radio pattern: one tab stop on the checked card; the arrows move the checked state.
  const modelList = models.data ?? [];
  const modelIndex = Math.max(0, modelList.findIndex((m) => m.id === chosen));
  const { setItemRef: setModelRef, onKeyDown: onModelKeyDown } = useRovingFocus({
    direction: 'horizontal',
    count: modelList.length,
    activeIndex: modelIndex,
    onMove: (index) => setModelId(modelList[index]!.id),
    disabled: active ? modelList.map((_, i) => i) : [],
  });

  // One key per attempt: retrying a request that may or may not have arrived cannot start a second run.
  const attemptKey = useRef<string | null>(null);

  const start = useMutation({
    mutationFn: async () => {
      if (dirty) await saver.save({}); // track what is on screen, not what was last saved
      attemptKey.current ??= crypto.randomUUID();
      return (
        await api.POST('/api/v1/jobs/{job_id}/tracking-runs', {
          params: { path: { job_id: jobId }, header: { 'Idempotency-Key': attemptKey.current } },
          body: { modelId: chosen, scope: 'changed' },
        })
      ).data!;
    },
    onSuccess: () => {
      attemptKey.current = null;
      // The old results belong to the old tracking; they are not shown while the new run replaces them.
      void queryClient.invalidateQueries({ queryKey: jobKeys.workspace(jobId) });
      refreshRuns(queryClient, jobId);
      void queryClient.invalidateQueries({ queryKey: jobKeys.lists() });
    },
  });

  const cancel = useMutation({
    mutationFn: async (runId: string) =>
      (await api.POST('/api/v1/jobs/{job_id}/tracking-runs/{run_id}/cancel', { params: { path: { job_id: jobId, run_id: runId } } })).data,
    onSuccess: () => refreshRuns(queryClient, jobId),
  });

  // When a run reaches an end state, what the job offers next has changed (steps unlock, cards update).
  const lastState = useRef<string | null>(null);
  useEffect(() => {
    const now = run?.state.toUpperCase() ?? null;
    if (lastState.current && isActive({ state: lastState.current }) && now && !isActive({ state: now })) {
      void queryClient.invalidateQueries({ queryKey: jobKeys.workspace(jobId) });
      void queryClient.invalidateQueries({ queryKey: jobKeys.lists() });
      if (now === 'COMPLETED') toast.success('Tracking finished.', `tracked-${run?.runId}`);
    }
    lastState.current = now;
  }, [run?.state, run?.runId, jobId, queryClient]);

  const blocker = !video.fileName
    ? 'Upload a video first.'
    : objectCount === 0
      ? 'Draw at least one box in the Annotate step.'
      : active
        ? 'A run is already in progress.'
        : null;

  // The quality result the job already carries.
  const result = (workspace?.quality ?? {}) as { summary?: unknown; issues?: unknown };
  // While a run is in progress it is replacing the dataset these results describe, so they are not shown.
  const summary = active ? null : parseSummary(result.summary);
  const issues = active ? [] : parseIssues(result.issues);
  const reviewed = issues.filter((i) => i.status !== 'pending').length;
  // Frames still waiting for a decision (re-annotated, accepted, ignored ones are dealt with).
  const attention = issues.filter((i) => i.status === 'pending').length;

  const [resetting, setResetting] = useState(false);
  const [confirmRetrack, setConfirmRetrack] = useState(false);
  const lockedPaths = useDatasetPaths((s) => s.locked[jobId]) ?? [];
  const unlockPath = useDatasetPaths((s) => s.unlock);
  // Tracking again replaces the dataset, so everything built on the old one (the check, the review, Use dataset paths) starts over.
  const hasResults = state === 'COMPLETED' || isUnlocked(workflow, 'fix');
  const estimateBase = MODEL_BASE_FRAMES_PER_SEC.find(([key]) => chosen.includes(key))?.[1];
  const estimate = estimateBase && frames && objectCount ? `Est. ~${formatEta((frames / (estimateBase / objectCount)))} — ${frames} frames, ${objectCount} object${objectCount === 1 ? '' : 's'} (${chosen})` : '';
  // Only a run that is going, or finished, has progress to show; a stopped or failed one starts again from 0.
  const percent = Math.round(state === 'COMPLETED' ? 100 : active ? shownPercent(run?.progress ?? 0, false) : 0);
  const title = run && (active || state === 'COMPLETED' || state === 'FAILED' || state === 'CANCELLED') ? runSummary(run) : `Tracking ${frames} frames from ${objectCount} seed box(es)`;
  const reviewOpen = isUnlocked(workflow, 'review');
  const goFix = () => void navigate({ to: '/jobs/$jobId/fix', params: { jobId } });

  return (
    <section className="view trackfix-view">
      <div className="trackfix-content">
        <div className="trackfix-main">
          {workflow.trackingOutOfDate ? (
            <div className="tracked-job-banner" role="status">
              <div className="tracked-job-banner-body">
                <span className="tracked-job-banner-icon">&#9888; </span>
                <span>The boxes changed since the last tracking run. Track again to bring the results up to date.</span>
              </div>
            </div>
          ) : null}
          <div className="trackfix-layout">
            <div className="trackfix-left">
              <div className="panel trackfix-card">
                <div className="trackfix-card-title">1 · TRACKING MODEL</div>
                <div className="model-cards" role="radiogroup" aria-label="Tracking model" onKeyDown={onModelKeyDown}>
                  {modelList.map((model, index) => (
                    <button
                      key={model.id}
                      ref={setModelRef(index)}
                      type="button"
                      role="radio"
                      aria-checked={model.id === chosen}
                      tabIndex={index === modelIndex ? 0 : -1}
                      disabled={active}
                      className={`model-card${model.id === chosen ? ' selected' : ''}`}
                      onClick={() => setModelId(model.id)}
                    >
                      <span className="model-card-name">{model.name}</span>
                      <span className="model-card-desc">{model.description ?? ''}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="panel trackfix-card" aria-label="Tracking run">
                <div className="trackfix-card-title">2 · RUN</div>
                <div className="trackfix-run-head">
                  <div className="trackfix-run-title">{title}</div>
                  <span className="trackfix-run-percent">{percent}%</span>
                </div>
                <div className="trackfix-progress-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label={run ? runSummary(run) : 'Tracking progress'}>
                  <div className="trackfix-progress-fill" style={{ width: `${percent}%` }} />
                </div>
                {run?.error && state === 'FAILED' ? (
                  <p role="alert" style={{ color: 'var(--danger)', margin: 0 }}>
                    {run.error}
                  </p>
                ) : null}
                <div className="trackfix-run-estimate" role="status">
                  {!active ? estimate : (waitingHint({ waiting, since: run?.queuedAt, nowMs: waitingNow, place: run?.queuePosition }) ?? '')}
                </div>
                <div className="trackfix-run-actions">
                  <Button variant="primary" busy={start.isPending} disabled={Boolean(blocker)} title={blocker ?? undefined} onClick={() => (hasResults ? setConfirmRetrack(true) : start.mutate())}>
                    {state === 'COMPLETED' || state === 'FAILED' || state === 'CANCELLED' ? 'Track again' : 'Start tracking'}
                  </Button>
                  <Button disabled={!active || state === 'CANCELLING' || !run} busy={cancel.isPending} onClick={() => run && cancel.mutate(run.runId)}>
                    Stop
                  </Button>
                  {blocker && !active ? <span className="muted" style={{ alignSelf: 'center', fontSize: 13 }}>{blocker}</span> : null}
                </div>
              </div>

              <div className="panel trackfix-card">
                <div className="trackfix-card-title">3 · FIX FLAGGED FRAMES</div>
                <div className="trackfix-flagged">
                  {quality.checking ? (
                    <div className="trackfix-state trackfix-state-running">
                      <div className="trackfix-running-head">
                        <span className="qc-spinner trackfix-running-spinner" aria-hidden="true" />
                        <span className="trackfix-state-title">Running the quality check…</span>
                      </div>
                      <div className="qc-progress" role="progressbar" aria-label="Quality check progress" aria-valuenow={Math.round(quality.progress)}>
                        <div className="qc-progress-fill" />
                      </div>
                      <div className="trackfix-state-note">Scanning every frame for segmentation issues — flagged frames will appear here.</div>
                    </div>
                  ) : active ? (
                    <div className="trackfix-state trackfix-state-muted">Tracking is running — the quality check starts when it finishes and flagged frames appear here.</div>
                  ) : !summary && state === 'COMPLETED' ? (
                    <div className="trackfix-state trackfix-state-muted">
                      <div>The quality check has not been run on this dataset. Run it before reviewing.</div>
                      <Button size="sm" variant="primary" busy={quality.checking} disabled={!video.fileName} onClick={() => quality.run.mutate()}>
                        Run the quality check
                      </Button>
                    </div>
                  ) : !summary ? (
                    <div className="trackfix-state trackfix-state-muted">Run tracking to generate the dataset — a quality check runs automatically afterwards.</div>
                  ) : attention > 0 ? (
                    <div className="trackfix-state trackfix-state-flagged">
                      <div className="trackfix-state-head">
                        <span className="trackfix-state-title">
                          {attention} of {summary.totalFrames} frames need attention ({summary.totalFrames - attention} clean).
                        </span>
                        <Button size="sm" onClick={goFix}>
                          Review flagged frames
                        </Button>
                      </div>
                      <div className="issue-strip trackfix-flagged-strip">
                        {issues.map((issue) => (
                          <FlaggedThumb key={issue.frameId} jobId={jobId} issue={issue} onOpen={goFix} />
                        ))}
                      </div>
                      <div className="trackfix-state-note">
                        Reviewed {reviewed} of {issues.length} · Each frame shows why it was flagged.
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="trackfix-state trackfix-state-clean">
                        <span className="trackfix-state-icon">
                          <CheckCircleIcon />
                        </span>
                        <div>
                          <div className="trackfix-state-title">
                            {issues.length === 0 ? `All ${summary.totalFrames} frames passed the quality check` : `All ${issues.length} flagged frames have been dealt with`}
                          </div>
                          <div className="trackfix-state-sub">{issues.length === 0 ? 'No re-annotation needed. You can continue to Review.' : 'Run the check again to be sure, then continue to Review.'}</div>
                        </div>
                      </div>
                      <div className="trackfix-state-note">Want to be sure? Run the check again, or reset to start over.</div>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="trackfix-rail">
              <div className="panel trackfix-rail-card">
                <div className="trackfix-card-title">QUALITY CHECK</div>
                <div className="qc-stats">
                  <div className="qc-stat">
                    <span className="qc-stat-value">{summary ? summary.totalFrames : '—'}</span>
                    <span className="qc-stat-label">Reviewed</span>
                  </div>
                  <div className="qc-stat">
                    <span className="qc-stat-value qc-stat-good">{summary ? summary.goodFrames : '—'}</span>
                    <span className="qc-stat-label">Good</span>
                  </div>
                  <div className="qc-stat">
                    <span className="qc-stat-value">{summary ? attention : '—'}</span>
                    <span className="qc-stat-label">Flagged</span>
                  </div>
                </div>
                {summary && (workspace?.job as { reannotation?: { updatedAt?: string } } | undefined)?.reannotation?.updatedAt ? (
                  <div className="qc-last-check">Last check {relativeTime((workspace!.job as { reannotation: { updatedAt: string } }).reannotation.updatedAt).toLowerCase()}</div>
                ) : null}
                <div className="qc-actions">
                  <Button size="sm" busy={quality.checking} disabled={!video.fileName || active} onClick={() => quality.run.mutate()}>
                    {summary ? 'Run check again' : 'Run the quality check'}
                  </Button>
                  <Button size="sm" disabled={quality.checking || !summary} onClick={() => setResetting(true)}>
                    Reset
                  </Button>
                </div>
              </div>
              <div className="panel trackfix-rail-card trackfix-why">
                <div className="trackfix-why-title">Why one step?</div>
                <p className="trackfix-why-text">Tracking, quality check and re-annotation are one loop: run, see what failed, fix, repeat.</p>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="step-nav">
        <Button className="next-button-back" onClick={() => void navigate({ to: '/jobs/$jobId/annotate', params: { jobId } })}>
          Back
        </Button>
        <Button variant="primary" className="next-button" title="Continue to Review" disabled={!reviewOpen} onClick={() => void navigate({ to: '/jobs/$jobId/review', params: { jobId } })}>
          Continue to Review
        </Button>
      </div>

      {confirmRetrack ? (
        <ConfirmDialog
          title="Track this job again?"
          confirmLabel="Track again"
          danger
          busy={start.isPending}
          onConfirm={() => {
            lockedPaths.forEach((id) => unlockPath(jobId, id));
            // The message goes away as the answer is given; the run it asked about starts behind it, not under it.
            setConfirmRetrack(false);
            start.mutate();
          }}
          onCancel={() => setConfirmRetrack(false)}
        >
          <p>
            Everything already done after tracking will be reset: the quality check, your fixes and review marks, and the Use dataset steps. A new job is
            usually the better choice than changing one that is already complete.
          </p>
        </ConfirmDialog>
      ) : null}

      {resetting ? (
        <ConfirmDialog
          title="Reset the quality check?"
          confirmLabel="Reset the check"
          danger
          busy={quality.act.isPending}
          onConfirm={() => quality.act.mutate({ action: 'reset', frameIds: [] }, { onSuccess: () => setResetting(false) })}
          onCancel={() => setResetting(false)}
        >
          <p>Every frame goes back to &ldquo;To check&rdquo;, and frames you left out are put back in. Your box corrections are kept.</p>
        </ConfirmDialog>
      ) : null}
    </section>
  );
}
