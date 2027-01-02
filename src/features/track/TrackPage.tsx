import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from '@tanstack/react-router';
import { ChevronDown, ChevronLeft, ChevronRight, Crosshair, CircleCheck, Ellipsis, Maximize, Pause, Play, RotateCw, SkipBack, SkipForward, Square, ZoomIn, ZoomOut } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { AnnotationStage, type StageBox } from '@/features/annotate/AnnotationStage.tsx';
import { useEditor } from '@/features/annotate/EditorProvider.tsx';
import { anchorsAtFrame } from '@/features/annotate/editorModel.ts';
import { ScrubTimeline } from '@/features/annotate/ScrubTimeline.tsx';
import { useFrameTable } from '@/features/annotate/useFrameTable.ts';
import { useSaveAnnotations } from '@/features/annotate/useSaveAnnotations.ts';
import { useVideoFrame } from '@/features/annotate/useVideoFrame.ts';
import { useVideoLink } from '@/features/annotate/useVideoLink.ts';
import { ComputeTargetPicker } from '@/features/compute/ComputeTargetPicker.tsx';
import { RunPlacementStatus } from '@/features/compute/RunPlacementStatus.tsx';
import { computeKeys, savedTargetsOptions, targetsOptions } from '@/features/compute/queries.ts';
import { DEVICE_REFUSAL_CODES, deviceRefusalLine } from '@/features/compute/deviceRefusal.ts';
import { parseTargetValue, shownTargetFor } from '@/features/compute/types.ts';
import { jobKeys, workspaceOptions } from '@/features/jobs/queries.ts';
import { isActiveRun, refreshRuns, useJobRuns } from '@/features/runs/jobRuns.ts';
import { trackingSession } from '@/features/runs/session.ts';
import { isUnlocked, parseWorkflow } from '@/features/workspace/workflow.ts';
import { useNextAction } from '@/features/workspace/nextAction.tsx';
import { DEFAULT_PALETTE } from '@/shared/lib/color.ts';
import { formatEta, relativeTime } from '@/shared/lib/format.ts';
import { useNow, waitingHint } from '@/shared/lib/coldStart.ts';
import { Button } from '@/shared/ui/Button.tsx';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog.tsx';
import { IconButton } from '@/shared/ui/IconButton.tsx';
import { Menu } from '@/shared/ui/Menu.tsx';
import { RunProgress } from '@/shared/ui/RunProgress.tsx';
import { Select } from '@/shared/ui/Select.tsx';
import { StatusBadge } from '@/shared/ui/StatusBadge.tsx';
import type { StatusKey } from '@/shared/ui/status.ts';
import { toast } from '@/shared/ui/toast.ts';
import { isActive, trackingModelsOptions, trackingRunDetailOptions, trackingRunFrom } from './runs.ts';
import { ModelPicker } from './ModelPicker.tsx';
import './TrackPage.css';

const RATES = [0.5, 1, 1.5, 2] as const;

/** 83.2 -> "1:23". */
function clock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
}

const RUN_STATUS: Record<string, StatusKey> = { COMPLETED: 'ready', FAILED: 'failed', CANCELLED: 'stopped', QUEUED: 'queued' };
const RUN_LABEL: Record<string, string> = { COMPLETED: 'Done', FAILED: 'Failed', CANCELLED: 'Stopped', QUEUED: 'Queued', RUNNING: 'Running' };

/** One object of the job, as the workspace sends it: what the panel counts and the picture draws. */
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
 * The Track step, inside the job frame: the picture with the drawn boxes on the left, the 320 px panel on the
 * right (objects by label, the model, where to run, past runs, and the one button of the state), and the docked
 * Output below. One run tracks only what changed (or everything, when asked) and shows as one progress bar through
 * the quality check that follows. What is on screen comes from the server's object list and the job's run list, so
 * refreshing in the middle of a run shows the same run.
 */
export function TrackPage() {
  const { jobId } = useParams({ strict: false }) as { jobId: string };
  const api = useApi();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const workspace = useQuery(workspaceOptions(api, jobId)).data;
  const { runs, latestOf } = useJobRuns(jobId);
  const models = useQuery(trackingModelsOptions(api));
  const editorObjects = useEditor((s) => s.objects);
  const dirty = useEditor((s) => s.isDirty());
  const saver = useSaveAnnotations(jobId);

  const workflow = parseWorkflow(workspace?.workflow);
  const video = (workspace?.video ?? {}) as { frameCount?: number | null; fileName?: string; fps?: number | null; width?: number | null; height?: number | null };
  const frames = video.frameCount ?? 0;
  const classes = useMemo(() => (workspace?.classes ?? []) as Array<{ id: number | string; name: string; color: string }>, [workspace?.classes]);
  const objects = useMemo(() => (workspace?.objects ?? []) as WorkspaceObject[], [workspace?.objects]);
  const colorOf = (classId: number | string | undefined) => classes.find((c) => String(c.id) === String(classId))?.color;

  // The objects a plain "Track" run would take: the new and the stale ones.
  const toTrack = objects.filter((o) => {
    const state = (o.track_state ?? '').toLowerCase();
    return state === 'new' || state === 'stale';
  }).length;
  // The objects that changed since they were tracked: listed with their state when the count by label does not explain N.
  const changed = objects.filter((o) => (o.track_state ?? '').toLowerCase() === 'stale');

  const trackingRun = trackingRunFrom(latestOf('tracking'));
  const trackingActive = isActive(trackingRun);
  const session = trackingSession(runs);
  const history = [...runs].filter((run) => run.kind === 'tracking').sort((a, b) => b.runId.localeCompare(a.runId)).slice(0, 8);
  const sessionActive = session ? isActiveRun(session) : false;
  const state = trackingRun?.state.toUpperCase();

  // A run waiting for a worker: after a while say why (a GPU worker from idle takes a few minutes to start).
  const waiting = state === 'QUEUED' || state === 'STARTING' || state === 'RETRYING';
  const waitingNow = useNow(waiting);
  // The card over the picture carries the progress once the run is on a worker; until then the panel says where it waits.
  const showCard = trackingActive && state !== 'QUEUED' && state !== 'RETRYING' && state !== 'CANCELLING';

  // The model picked for this job is remembered, so coming back to the step shows it rather than the first one.
  const [modelId, pickModel] = useState<string | null>(() => readModel(jobId));
  const setModelId = (id: string) => {
    pickModel(id);
    writeModel(jobId, id);
  };
  const chosen = modelId ?? models.data?.find((m) => m.default)?.id ?? models.data?.[0]?.id ?? '-1';
  const modelList = models.data ?? [];

  // Where to run: the saved choice for tracking, else the server's default. The picker is hidden
  // entirely when the user has no machines (a link under the run button leads to Linked Resources).
  const targets = useQuery(targetsOptions(api, 'tracking.run'));
  const saved = useQuery(savedTargetsOptions(api));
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
  const targetValueNow = shownTargetFor(targets.data, targetChoice ?? savedTargets['tracking.run'] ?? targets.data?.default ?? 'cloud');
  // The place the run goes to, in words: the summary line and the running card name it.
  const whereNow = (() => {
    if (targetValueNow === 'cloud') return 'Cloud GPU';
    const parsed = parseTargetValue(targetValueNow);
    const machineId = parsed.type === 'machine' ? parsed.machineId : undefined;
    const machine = (targets.data?.targets ?? []).find((t) => t.type === 'machine' && t.machineId === machineId);
    return machine?.name ?? machine?.machineId ?? 'your machine';
  })();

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
  // What "Track everything again" would do, as the server counts it: nothing is dropped until the answer is given.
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

  // The line above the picture, and the one in the footer, say where the step stands (the mock's three sentences).
  const trkHead = trackingActive ? 'Masks appear as frames are tracked' : retrack ? 'The tracked result. Check it in Review.' : 'These boxes will be tracked through the video';
  const summary = `${frames} frames, ${modelList.find((m) => m.id === chosen)?.name ?? '-'}, ${whereNow}`;

  // The run's own view carries the placement and waiting fields the run list does not.
  const detail = useQuery(trackingRunDetailOptions(api, jobId, trackingRun?.runId ?? '', trackingActive));

  // -- the picture: the video, the drawn boxes on the frame in view, and the running card over it
  const videoRef = useRef<HTMLVideoElement>(null);
  const media = workspace?.media;
  const videoUrl = media?.videoUrl;
  const frameTable = useFrameTable(jobId, media);
  const { src: videoSrc, rendition, broken, retry: retryVideo } = useVideoLink(videoRef, jobId, videoUrl, 'source');
  const [frame, setFrame] = useState(0);
  const onFrame = useCallback((f: number) => setFrame(f), []);
  const player = useVideoFrame(videoRef, { fps: video.fps ?? 0, mode: frameTable.mode, table: frameTable.table, src: videoSrc, source: rendition, onFrame });
  const [zoom, setZoom] = useState(1);
  const width = media?.displayWidth ?? video.width ?? 0;
  const height = media?.displayHeight ?? video.height ?? 0;

  const stageBoxes: StageBox[] = useMemo(
    () =>
      anchorsAtFrame(editorObjects, frame).map(({ object, anchor }) => {
        const klass = classes.find((c) => Number(c.id) === object.classId);
        return {
          key: `${object.objectId}:${anchor.frame}`,
          objectId: object.objectId,
          frame: anchor.frame,
          box: anchor.box,
          color: klass?.color ?? DEFAULT_PALETTE[0]!,
          label: klass?.name ?? 'Unlabelled',
          selected: false,
        };
      }),
    [editorObjects, classes, frame],
  );

  // The diamonds over the timeline: one per frame an object starts on.
  const seedMarks = useMemo(() => [...new Set(objects.map((o) => o.start_frame).filter((f): f is number => typeof f === 'number'))].sort((a, b) => a - b), [objects]);

  const reviewOpen = isUnlocked(workflow, 'review');
  useNextAction({
    label: 'Continue to Review',
    onClick: () => void navigate({ to: '/jobs/$jobId/review', params: { jobId } }),
    disabled: !reviewOpen,
    reason: 'Track the objects first.',
  });

  const [pastOpen, setPastOpen] = useState(false);
  const [rate, setRate] = useState<number>(1);
  useEffect(() => {
    const element = videoRef.current;
    if (element) element.defaultPlaybackRate = rate;
  }, [rate]);

  if (!workspace) return null;

  return (
    <section className="view trackfix-view track-view" tabIndex={0} aria-label="Tracking">
      <div className="trackfix-content">
        <div className="trackfix-main">
          <div className="canvas-column track-stage-column">
            <div className="canvas-toolbar track-toolbar">
              <span className="track-head-line">{trkHead}</span>
              <div className="btn-group annotate-zoom-group">
                <IconButton label="Zoom out" shortcut="−" disabled={zoom <= 1} onClick={() => setZoom((z) => Math.max(1, z / 1.15))}>
                  <ZoomOut />
                </IconButton>
                <span className="annotate-zoom-level">{Math.round(zoom * 100)}%</span>
                <IconButton label="Zoom in" shortcut="+" onClick={() => setZoom((z) => Math.min(8, z * 1.15))}>
                  <ZoomIn />
                </IconButton>
                <IconButton label="Fit the picture" shortcut="0" onClick={() => setZoom(1)}>
                  <Maximize />
                </IconButton>
              </div>
            </div>

            <div className="canvas-wrapper">
              <div className="canvas-host" style={{ containerType: 'size', display: 'grid', placeItems: 'center', overflow: 'hidden' }}>
                {!video.fileName ? (
                  <p className="empty-hint" role="status">
                    There is no video to track yet.
                  </p>
                ) : !width || !height ? (
                  <p className="empty-hint" role="status">
                    The video details are not ready yet. Check back in a moment.
                  </p>
                ) : (
                  <div
                    className="track-frame"
                    style={{
                      aspectRatio: `${width} / ${height}`,
                      width: `min(100cqw, calc(100cqh * ${width / height}))`,
                      transform: `scale(${zoom})`,
                    }}
                  >
                    <video ref={videoRef} src={videoSrc} preload="metadata" playsInline muted aria-label="Video" />
                    <div className="track-overlay">
                      <AnnotationStage
                        width={width}
                        height={height}
                        boxes={stageBoxes}
                        tool="select"
                        onDraw={() => undefined}
                        onSelect={() => undefined}
                        onGestureStart={() => undefined}
                        onBoxesChange={() => undefined}
                        onGestureEnd={() => undefined}
                      />
                    </div>
                  </div>
                )}
              </div>
              {showCard ? (
                <div role="status" className="track-running-card">
                  <div className="track-running-head">
                    <span className="track-running-dot" aria-hidden="true" />
                    <b>Tracking {objects.length} object{objects.length === 1 ? '' : 's'}</b>
                    <span className="track-running-pct">{Math.round(Math.max(0, Math.min(99, trackingRun?.progress ?? 0)))}%</span>
                  </div>
                  <div className="track-running-track" role="progressbar" aria-label="Tracking" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(Math.max(0, Math.min(99, trackingRun?.progress ?? 0)))}>
                    <div style={{ width: `${Math.max(0, Math.min(99, trackingRun?.progress ?? 0))}%` }} />
                  </div>
                  <span className="track-running-sub">
                    Frame {trackingRun?.currentFrame ?? frame} of {trackingRun?.totalFrames ?? frames}, about{' '}
                    {trackingRun?.etaSeconds != null ? formatEta(trackingRun.etaSeconds) : `${Math.max(1, Math.round((100 - (trackingRun?.progress ?? 0)) / 36))} min left`}, {whereNow}
                  </span>
                </div>
              ) : null}
              {broken ? (
                <div className="player-note warn" role="alert">
                  <span>The video stopped loading. Trying again…</span>
                  <Button size="sm" onClick={retryVideo}>
                    Try again
                  </Button>
                </div>
              ) : null}
            </div>

            <div className="video-controls">
              <IconButton label="First frame" disabled={!width || frame <= 0} onClick={() => player.seekToFrame(0)}>
                <SkipBack />
              </IconButton>
              <IconButton label="Previous frame" disabled={!width || frame <= 0} onClick={() => player.step(frame, -1)}>
                <ChevronLeft />
              </IconButton>
              <IconButton label={player.playing ? 'Pause' : 'Play'} disabled={!width || broken} onClick={player.toggle}>
                {player.playing ? <Pause /> : <Play />}
              </IconButton>
              <IconButton label="Next frame" disabled={!width || frame >= frames - 1} onClick={() => player.step(frame, 1)}>
                <ChevronRight />
              </IconButton>
              <IconButton label="Last frame" disabled={!width || frame >= frames - 1} onClick={() => player.seekToFrame(frames - 1)}>
                <SkipForward />
              </IconButton>
              <ScrubTimeline
                video={workspace.video}
                scrubUrl={undefined}
                max={Math.max(0, frames - 1)}
                value={Math.min(frame, Math.max(0, frames - 1))}
                disabled={!width || broken}
                clock={clock}
                marks={seedMarks}
                onChange={(event) => player.seekToFrame(Number(event.target.value))}
              />
              <span className="video-time">
                {clock(player.table ? player.table.timeOf(frame) : frame / (video.fps || 1))} / {clock(player.duration)}
              </span>
              <label className="video-time track-frame-label">
                Frame
                <input
                  className="track-frame-input"
                  type="number"
                  min={0}
                  max={Math.max(0, frames - 1)}
                  value={frame}
                  aria-label="Go to frame number"
                  onChange={(event) => {
                    const value = Number(event.target.value);
                    if (Number.isInteger(value) && value >= 0 && value <= frames - 1) player.seekToFrame(value);
                  }}
                />
                of {Math.max(0, frames - 1)}
              </label>
              <div className="video-rates">
                <Select
                  aria-label="Playback speed"
                  value={String(rate)}
                  onChange={(value) => setRate(Number(value))}
                  options={RATES.map((r) => ({ value: String(r), label: `${r}x` }))}
                />
              </div>
            </div>
          </div>

          <div className="track-rail">
            <div className="panel track-rail-card">
              <div className="track-rail-head">
                <h2>Tracking</h2>
              </div>
              <div className={`track-rail-body${trackingActive ? ' track-locked' : ''}`}>
                <div className="track-section">
                  <div className="track-section-head">
                    <span className="track-section-label">Objects</span>
                    <span className="track-section-count">{trackingActive ? `${objects.length} tracking` : retrack ? 'All tracked' : `${toTrack} to track`}</span>
                  </div>
                  {objects.length === 0 ? (
                    <p className="empty-hint">No objects yet. Draw at least one box in the Annotate step.</p>
                  ) : (
                    <ul className="track-labels" aria-label="Objects by label">
                      {byLabel(objects, classes).map((group) => (
                        <li key={group.name}>
                          <span className="object-swatch" style={{ background: group.color ?? 'var(--text-muted)' }} aria-hidden="true" />
                          <span className="track-label-name">{group.name}</span>
                          <span className="track-label-count">{group.count}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {changed.length > 0 ? (
                    <table className="track-objects-table">
                      <thead>
                        <tr>
                          <th scope="col">Object</th>
                          <th scope="col">State</th>
                        </tr>
                      </thead>
                      <tbody>
                        {changed.map((object) => {
                          const stateInfo = TRACK_STATES[(object.track_state ?? '').toLowerCase()] ?? TRACK_STATES.new!;
                          return (
                            <tr key={object.object_id}>
                              <td>
                                <span className="track-object-name">
                                  <span className="object-swatch" style={{ background: colorOf(object.class_id) ?? 'var(--text-muted)' }} aria-hidden="true" />#{object.object_id} {object.class_name ?? '—'}
                                </span>
                              </td>
                              <td>
                                <StatusBadge status={stateInfo.status} label={stateInfo.label} />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  ) : null}
                </div>

                <div className="track-section">
                  <span className="track-section-label">Model</span>
                  <ModelPicker models={modelList} value={chosen} onChange={setModelId} disabled={trackingActive} />
                </div>

                <div className="track-section">
                  {hasMachines ? (
                    <ComputeTargetPicker kind="tracking.run" value={targetValueNow} onChange={pickTarget} disabled={trackingActive} startError={startError} />
                  ) : targets.isSuccess ? (
                    <Link to="/settings/machines" className="compute-run-own-gpu">
                      Run on your own GPU
                    </Link>
                  ) : null}
                </div>

                <div className="track-past">
                  <button type="button" className="track-past-head" aria-expanded={pastOpen} onClick={() => setPastOpen((open) => !open)}>
                    <span className="track-section-label">Past runs</span>
                    <span className="track-section-count">{history.length}</span>
                    <ChevronDown className={`track-past-turn${pastOpen ? ' open' : ''}`} aria-hidden="true" />
                  </button>
                  {pastOpen ? (
                    <div className="track-past-body">
                      {history.length === 0 ? (
                        <p className="muted">Nothing has been tracked yet.</p>
                      ) : (
                        history.map((run) => (
                          <div key={run.runId} className="track-past-row">
                            <StatusBadge status={RUN_STATUS[run.state.toUpperCase()] ?? 'running'} label={RUN_LABEL[run.state.toUpperCase()] ?? run.state} />
                            <span className="muted">{run.startedAt ? relativeTime(run.startedAt) : run.queuedAt ? relativeTime(run.queuedAt) : ''}</span>
                            {run.error ? <span className="track-past-error">{run.error}</span> : null}
                          </div>
                        ))
                      )}
                      <Link to="/runs" className="track-past-link">
                        All runs
                      </Link>
                    </div>
                  ) : null}
                </div>
              </div>

              <div className="track-rail-foot">
                {session && !session.ended && !showCard ? <RunProgress run={session} variant="full" title="Tracking" /> : null}
                {trackingActive ? (
                  <>
                    <p className="track-foot-note">You can leave this page. The run is listed in Runs.</p>
                    <RunPlacementStatus
                      jobId={jobId}
                      run={{
                        runId: trackingRun?.runId ?? '',
                        state: trackingRun?.state ?? '',
                        placement: detail.data?.placement ?? null,
                        waiting: detail.data?.waiting ?? null,
                        queuePosition: trackingRun?.queuePosition,
                      }}
                      title="Tracking"
                      onCancel={(runId) => cancel.mutate(runId)}
                      cancelling={cancel.isPending}
                    />
                    {waitingHint({ waiting, since: trackingRun?.queuedAt, nowMs: waitingNow, place: trackingRun?.queuePosition }) ? (
                      <p className="track-foot-note" role="status">
                        {waitingHint({ waiting, since: trackingRun?.queuedAt, nowMs: waitingNow, place: trackingRun?.queuePosition }) ?? ''}
                      </p>
                    ) : null}
                    <div className="trackfix-run-actions">
                      <Button icon={<Square />} disabled={!trackingActive || state === 'CANCELLING' || !trackingRun} busy={cancel.isPending} onClick={() => trackingRun && cancel.mutate(trackingRun.runId)}>
                        Stop tracking
                      </Button>
                    </div>
                  </>
                ) : (
                  <>
                    {trackingRun?.error && state === 'FAILED' ? (
                      <p role="alert" className="track-foot-error">
                        {trackingRun.error}
                      </p>
                    ) : null}
                    {blocker && !sessionActive ? (
                      <p className="track-foot-note">{blocker}</p>
                    ) : null}
                    {placeUnknown && !placeLoading && !blocker ? (
                      <p className="track-foot-note" role="status">
                        Could not check where to run. Trying again.
                      </p>
                    ) : null}
                    {retrack ? (
                      <p className="track-done-line" role="status">
                        <CircleCheck aria-hidden="true" /> Everything is tracked
                      </p>
                    ) : null}
                    <p className="trackfix-run-estimate">{summary}</p>
                    <div className="trackfix-run-actions">
                      <Button
                        variant={retrack ? undefined : 'primary'}
                        busy={start.isPending}
                        disabled={retrack ? placeLoading || placeUnknown : Boolean(blocker) || toTrack === 0 || placeLoading || placeUnknown}
                        title={retrack ? undefined : blocker ?? (toTrack === 0 ? 'Nothing to track' : undefined)}
                        icon={<Crosshair />}
                        onClick={() => (retrack ? setConfirmRetrack(true) : start.mutate({ scope: 'changed' }))}
                      >
                        {retrack ? 'Track everything again' : `Track ${toTrack} object${toTrack === 1 ? '' : 's'}`}
                      </Button>
                      <Menu
                        trigger={
                          <IconButton label="More ways to track" bordered disabled={Boolean(blocker) || objects.length === 0 || placeLoading || placeUnknown}>
                            <Ellipsis />
                          </IconButton>
                        }
                        items={[{ label: 'Track everything again…', icon: <RotateCw />, onSelect: () => setConfirmRetrack(true) }]}
                      />
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {confirmRetrack ? (
        <ConfirmDialog
          title="Track everything again?"
          confirmLabel="Track everything again"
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

/** The objects grouped by their label, in the order the labels first appear. */
function byLabel(objects: WorkspaceObject[], classes: Array<{ id: number | string; name: string; color: string }>): Array<{ name: string; color: string | undefined; count: number }> {
  const groups: Array<{ name: string; color: string | undefined; count: number }> = [];
  for (const object of objects) {
    const name = object.class_name ?? '—';
    const group = groups.find((g) => g.name === name);
    if (group) group.count += 1;
    else groups.push({ name, color: classes.find((c) => String(c.id) === String(object.class_id))?.color, count: 1 });
  }
  return groups;
}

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

