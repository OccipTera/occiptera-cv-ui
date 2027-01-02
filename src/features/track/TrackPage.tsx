import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { useEditor } from '@/features/annotate/EditorProvider.tsx';
import { useSaveAnnotations } from '@/features/annotate/useSaveAnnotations.ts';
import { jobKeys, workspaceOptions } from '@/features/jobs/queries.ts';
import { isActiveRun, refreshRuns, useJobRuns } from '@/features/runs/jobRuns.ts';
import { trackingSession } from '@/features/runs/session.ts';
import { isUnlocked, parseWorkflow } from '@/features/workspace/workflow.ts';
import { formatEta } from '@/shared/lib/format.ts';
import { CircleStop, Ellipsis, RotateCw } from 'lucide-react';
import { relativeTime } from '@/shared/lib/format.ts';
import { Field } from '@/shared/ui/Field.tsx';
import { IconButton } from '@/shared/ui/IconButton.tsx';
import { Menu } from '@/shared/ui/Menu.tsx';
import { Select } from '@/shared/ui/Select.tsx';
import { StatusBadge } from '@/shared/ui/StatusBadge.tsx';
import type { StatusKey } from '@/shared/ui/status.ts';
import { useNextAction } from '@/features/workspace/nextAction.tsx';
import { Button } from '@/shared/ui/Button.tsx';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog.tsx';
import { RunProgress } from '@/shared/ui/RunProgress.tsx';
import { useNow, waitingHint } from '@/shared/lib/coldStart.ts';
import { toast } from '@/shared/ui/toast.ts';
import { usePreferences } from '@/features/settings/preferences.ts';
import { firstPlaceFor } from '@/features/settings/runFirst.ts';
import { ComputeTargetPicker } from '@/features/compute/ComputeTargetPicker.tsx';
import { RunPlacementStatus } from '@/features/compute/RunPlacementStatus.tsx';
import { computeKeys, savedTargetsOptions, targetsOptions } from '@/features/compute/queries.ts';
import { DEVICE_REFUSAL_CODES, deviceRefusalLine } from '@/features/compute/deviceRefusal.ts';
import { parseTargetValue, shownTargetFor } from '@/features/compute/types.ts';
import { isActive, trackingModelsOptions, trackingRunDetailOptions, trackingRunFrom } from './runs.ts';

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

const RUN_STATUS: Record<string, StatusKey> = { COMPLETED: 'ready', FAILED: 'failed', CANCELLED: 'stopped', QUEUED: 'queued' };
const RUN_LABEL: Record<string, string> = { COMPLETED: 'Done', FAILED: 'Failed', CANCELLED: 'Stopped', QUEUED: 'Queued', RUNNING: 'Running' };

/** One object of the job, as the workspace sends it: what the table shows. */
type WorkspaceObject = {
  object_id?: number;
  class_id?: number | string;
  class_name?: string;
  start_frame?: number;
  track_state?: string;
  end_frame?: number | null;
};

/** Where an object is in tracking, as the server reports it: its label and the badge tone. */
const TRACK_STATES: Record<string, { label: string; status: StatusKey }> = {
  new: { label: 'New', status: 'draft' },
  tracking: { label: 'Tracking', status: 'running' },
  tracked: { label: 'Tracked', status: 'ready' },
  stale: { label: 'Stale', status: 'needs-you' },
};

/**
 * The Track step: every object with its state, a model, and one run that tracks only what changed
 * (or everything, when asked) and shows as one progress bar through the quality check that follows.
 * What is on screen comes from the server's object list and the job's run list, so refreshing in the
 * middle of a run shows the same run.
 */
export function TrackPage() {
  const { jobId } = useParams({ strict: false }) as { jobId: string };
  const api = useApi();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const workspace = useQuery(workspaceOptions(api, jobId)).data;
  const { runs, latestOf } = useJobRuns(jobId);
  const models = useQuery(trackingModelsOptions(api));
  const dirty = useEditor((s) => s.isDirty());
  const saver = useSaveAnnotations(jobId);

  const workflow = parseWorkflow(workspace?.workflow);
  const video = (workspace?.video ?? {}) as { frameCount?: number | null; fileName?: string };
  const frames = video.frameCount ?? 0;
  const classes = (workspace?.classes ?? []) as Array<{ id: number | string; name: string; color: string }>;
  const objects = (workspace?.objects ?? []) as WorkspaceObject[];
  const colorOf = (classId: number | string | undefined) => classes.find((c) => String(c.id) === String(classId))?.color;

  // The objects a plain "Track" run would take: the new and the stale ones.
  const toTrack = objects.filter((o) => {
    const state = (o.track_state ?? '').toLowerCase();
    return state === 'new' || state === 'stale';
  }).length;

  const trackingRun = trackingRunFrom(latestOf('tracking'));
  const trackingActive = isActive(trackingRun);
  const session = trackingSession(runs);
  const history = [...runs].filter((run) => run.kind === 'tracking').sort((a, b) => b.runId.localeCompare(a.runId)).slice(0, 8);
  const sessionActive = session ? isActiveRun(session) : false;
  const state = trackingRun?.state.toUpperCase();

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

  // Where to run: the saved choice for tracking, else the server's default. The picker is hidden
  // entirely when the user has no machines (a link under the run button leads to Linked Resources).
  const targets = useQuery(targetsOptions(api, 'tracking.run'));
  const saved = useQuery(savedTargetsOptions(api));
  const preferences = usePreferences();
  const savedTargets = saved.data ?? {};
  const [targetChoice, setTargetChoice] = useState<string | null>(null);
  // The refusal the server sent for the pinned GPU, shown under the picker; it goes as soon as
  // the person picks anything, because the new choice is the answer to it.
  const [startError, setStartError] = useState<string | null>(null);
  const pickTarget = (next: string) => {
    setStartError(null);
    setTargetChoice(next);
  };
  const hasMachines = (targets.data?.targets ?? []).some((t) => t.type === 'machine');
  // Loading means the first try: a later try after a failure puts the query back to pending, and that must not change the buttons.
  const placeLoading = (targets.isPending && targets.errorUpdateCount === 0) || (saved.isPending && saved.errorUpdateCount === 0);
  // Without the targets list the picker is not shown, so only a saved cloud (or nothing saved) may be sent.
  const placeUnknown = !targets.data && (!saved.data || (savedTargets['tracking.run'] ?? 'cloud') !== 'cloud');
  // The value that is shown and sent: the remembered one while it is valid, else a valid fallback.
  const targetValueNow = shownTargetFor(targets.data, targetChoice ?? firstPlaceFor(preferences.runFirst, targets.data) ?? savedTargets['tracking.run'] ?? targets.data?.default ?? 'cloud');

  // One key per attempt: retrying a request that may or may not have arrived cannot start a second run.
  const attemptKey = useRef<string | null>(null);

  const start = useMutation({
    mutationFn: async ({ scope }: { scope: 'changed' | 'all' }) => {
      if (dirty) await saver.save({}); // track what is on screen, not what was last saved
      attemptKey.current ??= crypto.randomUUID();
      return (
        await api.POST('/api/v1/jobs/{job_id}/tracking-runs', {
          params: { path: { job_id: jobId }, header: { 'Idempotency-Key': attemptKey.current } },
          body: { modelId: chosen, scope, target: parseTargetValue(targetValueNow) },
        })
      ).data!;
    },
    // A refusal for the pinned GPU is shown under the picker, not as the generic toast.
    meta: { inlineCodes: DEVICE_REFUSAL_CODES },
    onMutate: () => setStartError(null),
    onError: (error) => {
      const line = deviceRefusalLine(error, targets.data, targetValueNow);
      if (line) {
        setStartError(line);
        // The refusal is final for that choice: the next try (another GPU) is a new attempt, so a new key.
        attemptKey.current = null;
        // The list may show the GPU's new state (busy, turned off, gone) once it is read again.
        void queryClient.invalidateQueries({ queryKey: computeKeys.targets('tracking.run') });
      }
    },
    onSuccess: () => {
      attemptKey.current = null;
      setStartError(null);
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
    const now = trackingRun?.state.toUpperCase() ?? null;
    if (lastState.current && isActive({ state: lastState.current }) && now && !isActive({ state: now })) {
      void queryClient.invalidateQueries({ queryKey: jobKeys.workspace(jobId) });
      void queryClient.invalidateQueries({ queryKey: jobKeys.lists() });
      if (now === 'COMPLETED') toast.success('Tracking finished.', `tracked-${trackingRun?.runId}`);
    }
    lastState.current = now;
  }, [trackingRun?.state, trackingRun?.runId, jobId, queryClient]);

  const [confirmRetrack, setConfirmRetrack] = useState(false);
  // What "Re-track everything" would do, as the server counts it: nothing is dropped until the answer is given.
  const preview = useQuery({
    queryKey: ['tracking-preview', jobId, 'all'],
    enabled: confirmRetrack,
    queryFn: async ({ signal }) => {
      const raw = (await api.GET('/api/v1/jobs/{job_id}/tracking-runs/preview', { params: { path: { job_id: jobId }, query: { scope: 'all' } }, signal })).data;
      return {
        objectIds: Array.isArray(raw?.objectIds) ? (raw.objectIds as number[]).length : objects.length,
        droppedCorrections: typeof raw?.droppedCorrections === 'number' ? raw.droppedCorrections : 0,
      };
    },
  });

  const blocker = !video.fileName
    ? 'Upload a video first.'
    : objects.length === 0
      ? 'Draw at least one box in the Annotate step.'
      : sessionActive
        ? 'A run is already in progress.'
        : null;

  // When everything is tracked and nothing blocks, the primary button offers to track again instead of a disabled "Track 0 objects".
  const retrack = toTrack === 0 && objects.length > 0 && !blocker;

  const estimateBase = MODEL_BASE_FRAMES_PER_SEC.find(([key]) => chosen.includes(key))?.[1];
  const estimate = estimateBase && frames && objects.length ? `Est. ~${formatEta((frames / (estimateBase / objects.length)))} — ${frames} frames, ${objects.length} object${objects.length === 1 ? '' : 's'} (${chosen})` : '';

  // The run's own view carries the placement and waiting fields the run list does not.
  const detail = useQuery(trackingRunDetailOptions(api, jobId, trackingRun?.runId ?? '', trackingActive));
  const placementMachine = detail.data?.placement?.type === 'machine' ? (detail.data?.placement?.machineName ?? null) : null;
  // The estimate line names the place the run goes to: the running run's placement, else the picker's choice.
  // The cloud time is not shown for a machine (it would be wrong for an unknown GPU).
  const goesToMachine = placementMachine !== null || (targetValueNow !== 'cloud' && hasMachines);
  const estimateLine = goesToMachine ? `Runs on ${placementMachine ?? 'your machine'}` : estimate;
  const reviewOpen = isUnlocked(workflow, 'review');
  useNextAction({
    label: 'Continue to Review',
    onClick: () => void navigate({ to: '/jobs/$jobId/review', params: { jobId } }),
    disabled: !reviewOpen,
    reason: 'Track the objects first.',
  });

  return (
    <section className="view trackfix-view">
      <div className="trackfix-content">
        <div className="trackfix-main">
        <div className="track-col">
          <div className="panel trackfix-card">
            <div className="trackfix-card-title">Objects</div>
            {objects.length > 0 ? (
              <p className="track-figures">
                <span>
                  <b>{objects.length}</b> object{objects.length === 1 ? '' : 's'}
                </span>
                {frames > 0 ? (
                  <span>
                    <b>{frames}</b> frames in the video
                  </span>
                ) : null}
                <span>
                  <b>{toTrack}</b> to track
                </span>
              </p>
            ) : null}
            {objects.length === 0 ? (
              <div className="empty-hint">No objects yet. Draw at least one box in the Annotate step.</div>
            ) : (
              <table className="track-objects-table">
                <thead>
                  <tr>
                    <th scope="col">Object</th>
                    <th scope="col">Class</th>
                    <th scope="col">Seed frame</th>
                    <th scope="col">State</th>
                    <th scope="col">Frames tracked</th>
                  </tr>
                </thead>
                <tbody>
                  {objects.map((object) => {
                    const stateInfo = TRACK_STATES[(object.track_state ?? '').toLowerCase()] ?? TRACK_STATES.new!;
                    const tracked =
                      object.end_frame != null && typeof object.start_frame === 'number' ? object.end_frame - object.start_frame + 1 : null;
                    return (
                      <tr key={object.object_id}>
                        <td>
                          <span className="track-object-name">
                            <span className="object-swatch" style={{ background: colorOf(object.class_id) ?? 'var(--text-muted)' }} aria-hidden="true" />
                            #{object.object_id}
                          </span>
                        </td>
                        <td>{object.class_name ?? '—'}</td>
                        <td>{typeof object.start_frame === 'number' ? object.start_frame : '—'}</td>
                        <td>
                          <StatusBadge status={stateInfo.status} label={stateInfo.label} />
                        </td>
                        <td>
                          {frames > 0 && typeof object.start_frame === 'number' && tracked ? (
                            <span className="track-range" title={`Frames ${object.start_frame} to ${object.end_frame} of ${frames}`}>
                              <span className="track-range-bar" aria-hidden="true">
                                <i style={{ left: `${(object.start_frame / frames) * 100}%`, width: `${Math.max(2, (tracked / frames) * 100)}%` }} />
                              </span>
                              <span className="track-range-count">{tracked}</span>
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

          <div className="panel trackfix-card" aria-label="Tracking runs so far">
            <div className="trackfix-card-title">Runs so far</div>
            {history.length === 0 ? (
              <p className="muted">Nothing has been tracked yet.</p>
            ) : (
              <ul className="track-history">
                {history.map((run) => (
                  <li key={run.runId}>
                    <StatusBadge status={RUN_STATUS[run.state.toUpperCase()] ?? 'running'} label={RUN_LABEL[run.state.toUpperCase()] ?? run.state} />
                    <span className="muted">{run.startedAt ? relativeTime(run.startedAt) : run.queuedAt ? relativeTime(run.queuedAt) : ''}</span>
                    {run.error ? <span className="track-history-error">{run.error}</span> : null}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="track-col">
          <div className="panel trackfix-card" aria-label="Tracking run">
            <div className="trackfix-card-title">Run tracking</div>
            <Field label="Model" hint={modelList.find((m) => m.id === chosen)?.description ?? undefined}>
              <Select
                value={chosen}
                onChange={setModelId}
                disabled={sessionActive}
                options={modelList.map((model) => ({ value: model.id, label: model.name, ...(model.description ? { description: model.description } : {}) }))}
              />
            </Field>
            {hasMachines ? (
              <ComputeTargetPicker kind="tracking.run" value={targetValueNow} onChange={pickTarget} disabled={sessionActive} startError={startError} />
            ) : targets.isSuccess ? (
              <Link to="/settings/machines" className="compute-run-own-gpu">
                Run on your own GPU
              </Link>
            ) : null}
            <div className="track-divider" />
            {session ? (
              <RunProgress run={session} variant="full" title="Tracking" />
            ) : (
              <div className="trackfix-run-estimate" role="status">
                {estimateLine}
              </div>
            )}
            {trackingRun?.error && state === 'FAILED' ? (
              <p role="alert" style={{ color: 'var(--danger)', margin: 0 }}>
                {trackingRun.error}
              </p>
            ) : null}
            {trackingRun ? (
              <RunPlacementStatus
                jobId={jobId}
                run={{
                  runId: trackingRun.runId,
                  state: trackingRun.state,
                  placement: detail.data?.placement ?? null,
                  waiting: detail.data?.waiting ?? null,
                  queuePosition: trackingRun.queuePosition,
                }}
                title="Tracking"
                onCancel={(runId) => cancel.mutate(runId)}
                cancelling={cancel.isPending}
              />
            ) : null}
            <div className="trackfix-run-estimate" role="status">
              {sessionActive && placementMachine === null ? waitingHint({ waiting, since: trackingRun?.queuedAt, nowMs: waitingNow, place: trackingRun?.queuePosition }) ?? '' : ''}
            </div>
            <div className="trackfix-run-actions">
              <Button variant="primary" busy={start.isPending} disabled={retrack ? placeLoading || placeUnknown : Boolean(blocker) || toTrack === 0 || placeLoading || placeUnknown} title={retrack ? undefined : blocker ?? (toTrack === 0 ? 'Nothing to track' : undefined)} onClick={() => (retrack ? setConfirmRetrack(true) : start.mutate({ scope: 'changed' }))}>
                {retrack ? 'Re-track' : `Track ${toTrack} object${toTrack === 1 ? '' : 's'}`}
              </Button>
              <Menu
                trigger={
                  <IconButton label="More ways to track" bordered disabled={Boolean(blocker) || objects.length === 0 || placeLoading || placeUnknown}>
                    <Ellipsis />
                  </IconButton>
                }
                items={[{ label: 'Re-track everything…', icon: <RotateCw />, onSelect: () => setConfirmRetrack(true) }]}
              />
              <Button
                icon={<CircleStop />}
                disabled={!trackingActive || state === 'CANCELLING' || !trackingRun}
                busy={cancel.isPending}
                onClick={() => trackingRun && cancel.mutate(trackingRun.runId)}
              >
                Stop
              </Button>
              {blocker && !sessionActive ? <span className="muted" style={{ alignSelf: 'center', fontSize: 13 }}>{blocker}</span> : null}
              {placeUnknown && !placeLoading && !blocker ? (
                <span className="muted" role="status" style={{ alignSelf: 'center', fontSize: 13 }}>
                  Could not check where to run. Trying again.
                </span>
              ) : null}
            </div>
          </div>
        </div>
        </div>
      </div>

      {confirmRetrack ? (
        <ConfirmDialog
          title="Re-track everything?"
          confirmLabel="Re-track everything"
          danger
          busy={start.isPending || preview.isPending}
          onConfirm={() => {
            // The message goes away as the answer is given; the run it asked about starts behind it, not under it.
            setConfirmRetrack(false);
            start.mutate({ scope: 'all' });
          }}
          onCancel={() => setConfirmRetrack(false)}
        >
          {preview.data ? (
            <p>
              All {preview.data.objectIds} objects track again. {preview.data.droppedCorrections} corrections will be dropped. Published versions are not
              affected.
            </p>
          ) : (
            <p className="muted" role="status">
              Checking what would be dropped…
            </p>
          )}
        </ConfirmDialog>
      ) : null}
    </section>
  );
}
