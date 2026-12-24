import { keepPreviousData, useInfiniteQuery, useMutation, useQueries, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { useBlocker, useParams, useSearch } from '@tanstack/react-router';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { useApi } from '@/app/services.tsx';
import { AnnotationStage, type BoxChange, type StageBox } from '@/features/annotate/AnnotationStage.tsx';
import { useEditor } from '@/features/annotate/EditorProvider.tsx';
import { onBeforeSignIn } from '@/features/auth/msalAuth.ts';
import { qualityKeys } from '@/features/fix/issues.ts';
import { workspaceOptions } from '@/features/jobs/queries.ts';
import { useHotkeys, type KeyEvent } from '@/shared/hooks/useHotkeys.ts';
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Maximize, Route, RotateCcw, SkipBack, SkipForward, ZoomIn, ZoomOut } from 'lucide-react';
import { IconButton } from '@/shared/ui/IconButton.tsx';
import { Switch } from '@/shared/ui/Switch.tsx';
import { frameNumber, issuesOptions } from '@/features/fix/issues.ts';
import { Button } from '@/shared/ui/Button.tsx';
import { Modal } from '@/shared/ui/Modal.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { FramePicture } from './FramePicture.tsx';
import { frameParam } from './frameParam.ts';
import { editedFrames, editsReducer, effectiveBox, padFrame, savePayload } from './overrides.ts';
import { usePictureCache } from './pictureCache.ts';
import { excludedFramesOptions, FRAME_WINDOW, reviewKeys, reviewWindowOptions, windowStart } from './queries.ts';

/** How long after the last edit the review is saved by itself. */
const REVIEW_AUTOSAVE_MS = 2500;
/** How many frames ahead of the current window the neighbouring one is asked for. */
const WINDOW_EDGE = 4;
const NO_FRAMES: ReadonlySet<number> = new Set();
/** The data of several windows; defined once, so the combined list only changes when the data does. */
const windowsData = <T,>(results: UseQueryResult<T>[]) => results.map((result) => result.data);

/**
 * The Review step: step through the tracked frames, correct any box that is still wrong, leave out
 * frames that should not be trained on. (Publishing, not a "finish" button, is what makes the result final.) Each frame is its own request, so the picture
 * and its boxes always match even when you scrub fast; edits are kept together and saved in one
 * request.
 */
export function FrameReview({ lead }: { lead?: ReactNode } = {}) {
  const { jobId } = useParams({ strict: false }) as { jobId: string };
  const api = useApi();
  const queryClient = useQueryClient();
  const workspace = useQuery(workspaceOptions(api, jobId)).data;
  // Where the quality check wants a decision, shown on the timeline.
  const flagged = useInfiniteQuery(issuesOptions(api, jobId, 'pending'));
  const flagFrames = (flagged.data?.pages.flatMap((page) => page.items) ?? []).map((issue) => frameNumber(issue.frameId));
  const video = (workspace?.video ?? {}) as { width?: number | null; height?: number | null; frameCount?: number | null };
  const total = video.frameCount ?? 0;
  const width = video.width ?? 0;
  const height = video.height ?? 0;

  const objects = useEditor((s) => s.objects);
  const classes = useEditor((s) => s.classes);

  // A link from the health report names the frame to open on (?frame=); without one the review starts at the first.
  const startFrame = frameParam((useSearch({ strict: false }) as { frame?: unknown }).frame) ?? 0;
  const [wantedFrame, setFrame] = useState(startFrame);
  // A frame past the end of the video (a stale link) opens on the last one.
  const frame = total > 0 ? Math.min(wantedFrame, total - 1) : wantedFrame;
  const [edits, dispatch] = useReducer(editsReducer, {});
  const [selected, setSelected] = useState<number[]>([]);
  const [zoom, setZoom] = useState(1);
  const [visited, setVisited] = useState<ReadonlySet<number>>(() => new Set());
  const region = useRef<HTMLDivElement>(null);

  // The frames come in aligned windows of 32, so stepping within a window is one request for the whole run.
  const from = windowStart(frame);
  const windowQuery = useQuery({ ...reviewWindowOptions(api, jobId, from), placeholderData: keepPreviousData });
  const windowData = windowQuery.data;
  const frameData = windowData?.get(frame);
  const showing = frameData !== undefined && frameData.frame === frame; // placeholder data from the previous window is dimmed, never edited
  const excluded = useQuery(excludedFramesOptions(api, jobId)).data ?? NO_FRAMES;
  const isExcluded = excluded.has(frame);
  // The window answered but has no such frame (the dataset is shorter than the video): that is a failure, not a wait.
  const missing = windowQuery.isSuccess && !windowQuery.isPlaceholderData && !frameData;
  const cache = usePictureCache();
  // While the next picture is on its way the one on screen stays, dimmed; the boxes wait for it.
  const [picturePending, setPicturePending] = useState<boolean | undefined>(undefined);
  // A picture or the frame's data that failed: the boxes overlay is held back with it.
  const [pictureFailed, setPictureFailed] = useState(false);

  // Warm the frames around the current one: the neighbouring window when the current frame is near an edge,
  // and the pictures of the frames ahead and behind, the current one first so it is the last to be evicted.
  const neighbourStarts: number[] = [];
  if (total) {
    if (frame - from <= WINDOW_EDGE && from > 0) neighbourStarts.push(from - FRAME_WINDOW);
    if (from + FRAME_WINDOW - 1 - frame <= WINDOW_EDGE && from + FRAME_WINDOW < total) neighbourStarts.push(from + FRAME_WINDOW);
  }
  const neighbourWindows = useQueries({
    queries: neighbourStarts.map((start) => reviewWindowOptions(api, jobId, start)),
    combine: windowsData,
  });

  useEffect(() => {
    const paths: string[] = [];
    const current = frameData?.imageUrl;
    if (current) paths.push(current);
    // A frame across the window's edge is in the neighbouring window's data.
    const urlOf = (n: number) => [windowData, ...neighbourWindows].map((frames) => frames?.get(n)?.imageUrl).find(Boolean);
    for (const n of [frame + 1, frame + 2, frame + 3, frame - 1]) {
      const url = urlOf(n);
      if (url) paths.push(url);
    }
    if (paths.length > 0) cache.prefetch(paths);
  }, [cache, frameData, windowData, neighbourWindows, frame]);

  const go = useCallback(
    (to: number) => {
      const target = Math.min(Math.max(0, to), Math.max(0, total - 1));
      setVisited((seen) => new Set(seen).add(frame).add(target));
      setFrame(target);
      setSelected([]);
    },
    [total, frame],
  );

  // -- boxes on screen ------------------------------------------------------------------
  const stageBoxes: StageBox[] = useMemo(() => {
    if (!frameData || frameData.frame !== frame) return [];
    return [...frameData.tracked.entries()].map(([id, tracked]) => {
      const shown = effectiveBox(tracked, frameData.saved.get(id), edits[frame]?.[id]);
      const klass = classes.find((c) => Number(c.id) === objects[id]?.classId);
      return {
        key: `${id}:${frame}`,
        objectId: id,
        frame,
        box: shown.box,
        color: klass?.color ?? '#2563eb',
        label: `${klass?.name ?? `Object ${id}`}${shown.source === 'tracked' ? '' : ' ✎'}`,
        selected: selected.includes(id),
      };
    });
  }, [frameData, frame, edits, classes, objects, selected]);

  function onBoxesChange(changes: BoxChange[]) {
    if (!frameData || frameData.frame !== frame) return;
    for (const change of changes) {
      const base = frameData.saved.get(change.objectId) ?? frameData.tracked.get(change.objectId)!;
      dispatch({ type: 'set', frame, objectId: change.objectId, box: { box: change.box, base } });
    }
  }

  // -- saving -----------------------------------------------------------------------------
  const payload = savePayload(edits);
  const dirty = Object.keys(payload).length > 0;

  const save = useMutation({
    mutationFn: async () => {
      const sent = savePayload(edits);
      const sentFrames = editedFrames(edits);
      if (Object.keys(sent).length === 0) return { sentFrames, cleared: true };
      await api.PUT('/api/v1/jobs/{job_id}/review/overrides', { params: { path: { job_id: jobId } }, body: { frames: sent } });
      return { sentFrames, cleared: false };
    },
    onSuccess: ({ sentFrames }) => {
      dispatch({ type: 'clear', frames: sentFrames });
      void queryClient.invalidateQueries({ queryKey: reviewKeys.frames(jobId) });
    },
  });
  const saveNow = save.mutateAsync;

  useEffect(() => {
    if (!dirty || save.isPending) return;
    const timer = setTimeout(() => void saveNow().catch(() => undefined), REVIEW_AUTOSAVE_MS);
    return () => clearTimeout(timer);
  }, [edits, dirty, save.isPending, saveNow]);

  useEffect(
    () =>
      onBeforeSignIn(async () => {
        if (dirty) await saveNow().catch(() => undefined);
      }),
    [dirty, saveNow],
  );

  const blocker = useBlocker({ shouldBlockFn: () => dirty, withResolver: true, enableBeforeUnload: dirty });

  // -- leaving frames out ----------------------------------------------------------------------
  const toggleExcluded = useMutation({
    mutationFn: async (input: { frame: number; exclude: boolean }) =>
      (
        await api.PATCH('/api/v1/jobs/{job_id}/quality-issues', {
          params: { path: { job_id: jobId } },
          body: { action: input.exclude ? 'ignore' : 'restore', frameIds: [padFrame(input.frame)] },
        })
      ).data!,
    onSuccess: (_result, input) => {
      queryClient.setQueryData<Set<number>>(reviewKeys.excluded(jobId), (set) => {
        const next = new Set(set ?? []);
        if (input.exclude) next.add(input.frame);
        else next.delete(input.frame);
        return next;
      });
      void queryClient.invalidateQueries({ queryKey: qualityKeys.all(jobId) });
      // Having left a frame out, move on to the next one still in (the old screen stayed put).
      if (input.exclude && input.frame === frame) {
        const set = queryClient.getQueryData<Set<number>>(reviewKeys.excluded(jobId)) ?? new Set<number>();
        let next = frame + 1;
        while (next < total && set.has(next)) next += 1;
        go(next < total ? next : frame);
      }
    },
  });

  const onKey = useCallback(
    (event: KeyEvent): boolean => {
      if (event.ctrl && event.key.toLowerCase() === 's') {
        void saveNow().catch(() => undefined);
        return true;
      }
      if (event.ctrl || event.alt) return false;
      if (event.key === 'ArrowLeft') return go(frame - (event.shift ? 10 : 1)), true;
      if (event.key === 'ArrowRight') return go(frame + (event.shift ? 10 : 1)), true;
      if (event.key.toLowerCase() === 'e') {
        toggleExcluded.mutate({ frame, exclude: !excluded.has(frame) });
        return true;
      }
      return false;
    },
    [frame, go, saveNow, toggleExcluded, excluded],
  );
  useHotkeys(region, onKey);

  if (!workspace) return null;
  if (!total || !width || !height) {
    return <p role="status">The video details are not ready yet. Check back in a moment.</p>;
  }
  // The frame on show counts as seen: the clamped one, when the address named a frame past the end.
  const reviewedCount = visited.has(frame) ? visited.size : visited.size + 1;
  const includedCount = Math.max(0, total - excluded.size);
  const rows =
    showing && frameData
      ? [...frameData.tracked.entries()].map(([id, tracked]) => {
          const shown = effectiveBox(tracked, frameData.saved.get(id), edits[frame]?.[id]);
          const klass = classes.find((c) => Number(c.id) === objects[id]?.classId);
          return { id, name: `${klass?.name ?? 'object'} #${id}`, box: shown.box, modified: shown.source !== 'tracked' };
        })
      : [];

  return (
    <section ref={region} className="view review-view" tabIndex={0} aria-label="Review">
      <div className="review-view-body">
        <div className="review-main-column">
          <section className="panel review-image-panel">
            {lead ? <div className="review-lead">{lead}</div> : null}
            <div
              className="review-image-stage"
              style={{ containerType: 'size', overflow: 'hidden' }}
              onWheel={(event) => setZoom((z) => Math.min(6, Math.max(1, event.deltaY < 0 ? z * 1.2 : z / 1.2)))}
            >
              <div
                className="review-image-box"
                style={{
                  position: 'relative',
                  aspectRatio: `${width} / ${height}`,
                  width: `min(100cqw, calc(100cqh * ${width / height}))`,
                  transform: `scale(${zoom})`,
                  opacity: isExcluded || !showing ? 0.45 : 1,
                }}
              >
                <FramePicture
                  src={frameData?.imageUrl}
                  className="review-preview"
                  alt={`Frame ${frame + 1}`}
                  dataFailed={windowQuery.isError || missing}
                  dataLoading={!showing && !missing}
                  onRetryData={() => void queryClient.refetchQueries({ queryKey: reviewKeys.window(jobId, from) })}
                  onPending={setPicturePending}
                  onFailed={setPictureFailed}
                  style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
                />
                <div style={{ position: 'absolute', inset: 0, display: picturePending || pictureFailed ? 'none' : undefined }}>
                  <AnnotationStage
                    width={width}
                    height={height}
                    boxes={stageBoxes}
                    tool="select"
                    onDraw={() => undefined}
                    onSelect={(ids, additive) => setSelected((cur) => (additive ? [...new Set([...cur, ...ids])] : ids))}
                    onGestureStart={() => undefined}
                    onBoxesChange={onBoxesChange}
                    onGestureEnd={() => undefined}
                  />
                </div>
                {isExcluded ? (
                  <div className="review-excluded-badge" style={{ position: 'absolute', top: 10, left: 10 }}>
                    Left out of training
                  </div>
                ) : null}
              </div>
              {zoom > 1 ? (
                <span className="frame-detail-chip" role="status">
                  Full resolution
                </span>
              ) : null}
            </div>
            <div className="review-zoom-controls">
              <IconButton label="Zoom out" shortcut="−" disabled={zoom <= 1} onClick={() => setZoom((z) => Math.max(1, z / 1.2))}>
                <ZoomOut />
              </IconButton>
              <span className="review-zoom-level" aria-label="Zoom level">
                {Math.round(zoom * 100)}%
              </span>
              <IconButton label="Zoom in" shortcut="+" onClick={() => setZoom((z) => Math.min(6, z * 1.2))}>
                <ZoomIn />
              </IconButton>
              <IconButton label="Reset zoom" shortcut="0" onClick={() => setZoom(1)}>
                <Maximize />
              </IconButton>
            </div>
          </section>

          <div className="review-playback-bar">
            <div className="review-frame-nav">
              <IconButton label="First frame" shortcut="Home" disabled={frame === 0} onClick={() => go(0)}>
                <SkipBack />
              </IconButton>
              <IconButton label="Back 10 frames" disabled={frame === 0} onClick={() => go(frame - 10)}>
                <ChevronsLeft />
              </IconButton>
              <IconButton label="Previous frame" shortcut="," disabled={frame === 0} onClick={() => go(frame - 1)}>
                <ChevronLeft />
              </IconButton>
              <IconButton label="Next frame" shortcut="." disabled={frame >= total - 1} onClick={() => go(frame + 1)}>
                <ChevronRight />
              </IconButton>
              <IconButton label="Forward 10 frames" disabled={frame >= total - 1} onClick={() => go(frame + 10)}>
                <ChevronsRight />
              </IconButton>
              <IconButton label="Last frame" shortcut="End" disabled={frame >= total - 1} onClick={() => go(total - 1)}>
                <SkipForward />
              </IconButton>
              <span className="review-track-wrap">
                <input
                  type="range"
                  className="review-track"
                  aria-label="Frame"
                  min={0}
                  max={total - 1}
                  value={frame}
                  style={{ width: '100%', accentColor: 'var(--accent)', cursor: 'pointer' }}
                  onChange={(event) => go(Number(event.target.value))}
                />
                <span className="review-flag-marks" aria-hidden="true">
                  {flagFrames.map((n) => (
                    <i key={n} className={n === frame ? 'here' : ''} style={{ left: `calc(8px + (100% - 16px) * ${total > 1 ? n / (total - 1) : 0})` }} />
                  ))}
                </span>
              </span>
              <span className="review-frame-counter" aria-live="polite">
                {frame + 1} / {total}
                <span className="visually-hidden">
                  {' '}
                  Frame {frame + 1} of {total}, id {padFrame(frame)}
                </span>
              </span>
              <span className="review-frame-id" title={`Frame id ${padFrame(frame)} (the number the Health report uses)`}>
                {padFrame(frame)}
              </span>
              <input
                className="review-frame-input"
                type="number"
                min={1}
                max={total}
                value={frame + 1}
                aria-label="Go to frame number"
                onChange={(event) => {
                  const value = Number(event.target.value);
                  if (Number.isInteger(value) && value >= 1 && value <= total) go(value - 1);
                }}
              />
              {isExcluded ? <span className="review-excluded-badge">Excluded</span> : null}
            </div>
          </div>
        </div>

        <div className="review-right-rail">
          <div className="panel review-rail-card">
            <div className="review-card-title">Dataset</div>
            <span className="review-figures" aria-label="Dataset summary">
              <span>
                <b>{total}</b> frames
              </span>
              <span>
                <b className="good">{includedCount}</b> included
              </span>
              <span>
                <b>{excluded.size}</b> left out
              </span>
              <span>
                <b>{reviewedCount}</b> looked at
              </span>
            </span>
          </div>

          <div className="panel review-rail-card">
            <div className="review-card-title">This frame</div>
            <div className="review-include">
              <span>
                <label htmlFor="review-include-switch">Include in dataset</label>
                <small className="muted">Off leaves it out of every version.</small>
              </span>
              <Switch id="review-include-switch" checked={!isExcluded} onChange={(on) => toggleExcluded.mutate({ frame, exclude: !on })} disabled={toggleExcluded.isPending} />
            </div>
          </div>

          <div className="panel review-rail-card">
            <div className="review-card-title">Boxes on this frame</div>
            <div className="review-box-list">
              {!showing ? <Skeleton shape="lines" count={2} label="Loading boxes" /> : rows.length === 0 ? <p className="muted">No boxes on this frame.</p> : null}
              {rows.map((row) => (
                <button key={row.id} type="button" className={`review-box-row${selected.includes(row.id) ? ' selected' : ''}`} aria-pressed={selected.includes(row.id)} onClick={() => setSelected([row.id])}>
                  <span className="review-box-row-name">{row.name}</span>
                  <span className="muted review-box-row-bbox">
                    {Math.round(row.box.x1)}, {Math.round(row.box.y1)} · {Math.round(row.box.x2 - row.box.x1)}×{Math.round(row.box.y2 - row.box.y1)}
                  </span>
                  {row.modified ? <span className="review-box-row-modified">modified</span> : null}
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
              <IconButton label="Undo my changes on this frame" bordered disabled={!edits[frame] || Object.keys(edits[frame] ?? {}).length === 0} onClick={() => dispatch({ type: 'undoFrame', frame })}>
                <RotateCcw />
              </IconButton>
              <IconButton
                label="Use the tracked boxes"
                bordered
                disabled={!showing || !frameData || frameData.saved.size === 0}
                onClick={() => {
                  if (!frameData || frameData.frame !== frame) return;
                  for (const id of frameData.saved.keys()) dispatch({ type: 'set', frame, objectId: id, box: null });
                }}
              >
                <Route />
              </IconButton>
              <span className="review-save">
                <span className={`review-unsaved-badge${dirty || save.isPending ? '' : ' hidden'}`} aria-hidden="true">
                  {save.isPending ? 'Saving…' : dirty ? 'Unsaved' : ''}
                </span>
                <span className="visually-hidden" role="status">
                  {save.isPending ? 'Saving…' : dirty ? 'Unsaved edits' : 'All edits saved'}
                </span>
                <Button variant="primary" size="sm" className="review-save-btn" title="Save box overrides (Ctrl+S)" disabled={!dirty} busy={save.isPending} onClick={() => void saveNow().catch(() => undefined)}>
                  Save
                </Button>
              </span>
            </div>
          </div>

        </div>
      </div>

      {blocker.status === 'blocked' ? (
        <Modal
          title="Leave with unsaved edits?"
          dismissible={false}
          footer={
            <>
              <Button onClick={() => blocker.reset()}>Stay</Button>
              <Button onClick={() => blocker.proceed()}>Leave without saving</Button>
              <Button variant="primary" onClick={() => void saveNow().then(() => blocker.proceed()).catch(() => blocker.reset())}>
                Save and leave
              </Button>
            </>
          }
        >
          <p>Your latest box edits have not been saved yet.</p>
        </Modal>
      ) : null}
    </section>
  );
}
