import { useQuery } from '@tanstack/react-query';
import { useBlocker, useNavigate, useParams } from '@tanstack/react-router';
import { Ellipsis, Info, Save as SaveIcon, Hand, Maximize, Plus, Trash2, MousePointer2, Pause, Play, Redo2, SquareDashed, StepBack, StepForward, TriangleAlert, Undo2, X, ZoomIn, ZoomOut } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useServices } from '@/app/services.tsx';
import { onBeforeSignIn } from '@/features/auth/msalAuth.ts';
import { workspaceOptions } from '@/features/jobs/queries.ts';
import { usePreferences } from '@/features/settings/preferences.ts';
import { useHotkeys, type KeyEvent } from '@/shared/hooks/useHotkeys.ts';
import { nextPaletteColor } from '@/shared/lib/color.ts';
import { Button } from '@/shared/ui/Button.tsx';
import { IconButton } from '@/shared/ui/IconButton.tsx';
import { Menu } from '@/shared/ui/Menu.tsx';
import { PageLoader } from '@/shared/ui/PageLoader.tsx';
import { Select } from '@/shared/ui/Select.tsx';
import { useNextAction } from '@/features/workspace/nextAction.tsx';
import { Modal } from '@/shared/ui/Modal.tsx';
import { clearDraft, readDraft, writeDraft, type Draft } from './draftBackup.ts';
import { ContinueUpload } from '@/features/uploads/ContinueUpload.tsx';
import { AnnotationStage, type BoxChange, type StageBox } from './AnnotationStage.tsx';
import { useEditor, useEditorApi } from './EditorProvider.tsx';
import { addObject, anchorsAtFrame, removeAnchor, removeObjects, setAnchorBox, type Box, type ClassDef } from './editorModel.ts';
import { ObjectList } from './ObjectList.tsx';
import { ScrubTimeline } from './ScrubTimeline.tsx';
import { useAutosave, useSaveAnnotations } from './useSaveAnnotations.ts';
import { PlaybackChip } from './PlaybackChip.tsx';
import { readFullResolution, writeFullResolution } from './fullResolution.ts';
import { useFrameTable } from './useFrameTable.ts';
import { useSourceDetail } from './useSourceDetail.ts';
import { useVideoFrame } from './useVideoFrame.ts';
import { dropSourceLink, sourceLink, useVideoLink } from './useVideoLink.ts';
import { useRovingFocus } from '@/shared/a11y/rovingFocus.tsx';
import styles from './AnnotatePage.module.css';

const FRAME_STEP_BIG = 10;
const RATES = [0.5, 1, 1.5, 2] as const;
/** The id of the "no labels yet" hint, so the disabled Draw box can point at it with aria-describedby. */
const NO_LABELS_HINT_ID = 'annotate-no-labels-hint';
/** How often the workspace is read again while the server is still indexing the video. */
const PENDING_POLL_MS = 3000;
/** The same while the smooth copy is being made, which takes long: there is no hurry to hear that it is ready. */
const COPY_POLL_MS = 15_000;

/** 83.2 -> "1:23". */
function clock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
}

/** One frame back or forward: a triangle against a bar, so it does not look like Play (a lone triangle). */
interface VideoFacts {
  width: number;
  height: number;
  fps: number;
}

function videoFacts(video: unknown): VideoFacts | null {
  const v = (video ?? {}) as { width?: number | null; height?: number | null; fps?: number | null };
  return v.width && v.height && v.fps && v.fps > 0 ? { width: v.width, height: v.height, fps: v.fps } : null;
}

/**
 * The Annotate step: scrub the video, draw a box around each thing to track, label it, and
 * adjust. Everything is saved to the server by itself a moment after the last edit (and on
 * Ctrl+S); leaving with unsaved work asks first.
 */
export function AnnotatePage() {
  const { jobId } = useParams({ strict: false }) as { jobId: string };
  const { api, config } = useServices();
  const { data: workspace } = useQuery({
    ...workspaceOptions(api, jobId),
    refetchInterval: (query) => {
      const media = query.state.data?.media;
      return media?.frameTableState === 'pending' ? PENDING_POLL_MS : media?.playback?.state === 'pending' ? COPY_POLL_MS : false;
    },
  });
  const store = useEditorApi();
  const frame = useEditor((s) => s.frame);
  const tool = useEditor((s) => s.tool);
  const objects = useEditor((s) => s.objects);
  const classes = useEditor((s) => s.classes);
  const palette = usePreferences().classPalette;
  const selection = useEditor((s) => s.selection);
  const dirty = useEditor((s) => s.isDirty());
  const canUndo = useEditor((s) => s.canUndo());
  const canRedo = useEditor((s) => s.canRedo());

  const facts = videoFacts(workspace?.video);
  const media = workspace?.media;
  const videoUrl = media?.videoUrl;
  const scrubUrl = media?.scrubUrl ?? undefined;
  // Boxes are in the pixels of the picture as it is displayed (rotation applied).
  const width = media?.displayWidth ?? facts?.width ?? 0;
  const height = media?.displayHeight ?? facts?.height ?? 0;
  const frameTable = useFrameTable(jobId, media);

  const region = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const detail = useRef<HTMLVideoElement>(null);
  // The smooth copy plays once it is ready, the original until then. A copy the server will not give (or that will not load) is given up.
  const playbackState = media?.playback?.state;
  const [refusedJob, setRefusedJob] = useState<string | null>(null);
  const copyRefused = refusedJob === jobId;
  const wanted = playbackState === 'ready' && !copyRefused ? 'playback' : 'source';
  const { src: videoSrc, rendition, broken, retry: retryVideo, refused, switchReady, applySwitch } = useVideoLink(video, jobId, videoUrl, wanted);
  if (refused === 'playback' && !copyRefused) setRefusedJob(jobId);
  const [fullResolution, setFullResolution] = useState(readFullResolution);
  const [dismissedJob, setDismissedJob] = useState<string | null>(null);
  const noteDismissed = dismissedJob === jobId;
  const [activeClass, setActiveClass] = useState<number | null>(null);
  const [newLabel, setNewLabel] = useState('');
  const [addingLabel, setAddingLabel] = useState(false);
  const [pan, setPan] = useState(false);
  const [view, setView] = useState({ scale: 1, x: 0, y: 0 });
  const panStart = useRef<{ x: number; y: number } | null>(null);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const navigate = useNavigate();
  const onFrame = useCallback(
    (f: number) => {
      // The full-resolution picture belongs to one frame: it goes in the same breath as the frame changes.
      if (f !== store.getState().frame) detail.current?.setAttribute('data-shown', 'false');
      store.getState().setFrame(f);
    },
    [store],
  );
  const player = useVideoFrame(video, { fps: facts?.fps ?? 0, mode: frameTable.mode, table: frameTable.table, src: videoSrc, source: rendition, onFrame });
  // The copy takes over at the next pause, on the frame that is on screen. A copy that cannot be had is left at once.
  useEffect(() => {
    if (!switchReady) return;
    if (refused === 'playback' || (!player.playing && !player.seeking && player.mode === 'exact' && !broken)) applySwitch();
  }, [switchReady, refused, applySwitch, player.playing, player.seeking, player.mode, broken]);
  const detailStatus = useSourceDetail({
    video,
    detail,
    enabled: fullResolution && rendition === 'playback' && player.mode === 'exact' && !player.recalibrating,
    idle: !player.playing && !player.seeking && !broken,
    frame,
    table: frameTable.table,
    knownOrigin: () => player.originOf('source'),
    link: () => sourceLink(api, config.apiBaseUrl, jobId, videoUrl ?? ''),
    dropLink: () => dropSourceLink(jobId, videoUrl ?? ''),
  });
  // Until the frame in view is known for certain, nothing may be drawn, changed or stepped on it.
  // The same while the video has stopped loading: the picture is black.
  const indexing = player.mode === 'indexing' || broken;
  // Lining the new file up after a switch is not the server still preparing positions.
  const preparingPositions = player.mode === 'indexing' && !player.recalibrating;
  const [dragging, setDragging] = useState(false);
  // The timeline's preview sprite waits for the video's first picture, so it takes no bandwidth from it.
  const [shownJob, setShownJob] = useState<string | null>(null);
  /** Where the timeline was put, held until the picture gets there. */
  const [scrubTarget, setScrubTarget] = useState<number | null>(null);
  if (scrubTarget !== null && !dragging && !player.seeking) setScrubTarget(null);
  // A slider disabled while a key is held gets no key-up: the drag ends with it.
  if (dragging && broken) setDragging(false);
  // The logo shows until the video has told its length. If it never does (a broken file), stop waiting after a while.
  const [gaveUp, setGaveUp] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(() => setGaveUp(true), 20_000);
    return () => window.clearTimeout(id);
  }, []);
  const loadingVideo = Boolean(videoUrl) && player.duration === 0 && !gaveUp && !broken;
  const saver = useSaveAnnotations(jobId);

  useAutosave(() => saver.save({}), saver.saving, saver.conflict);

  // Save before the page leaves for the sign-in screen, so a session that ended costs nothing.
  useEffect(
    () =>
      onBeforeSignIn(async () => {
        if (!store.getState().isDirty()) return;
        await saver.save({}).catch(() => undefined);
        // The save may not have gone through (the session ended); keep a copy in this browser.
        const state = store.getState();
        if (state.isDirty()) writeDraft(jobId, state.objects, state.classes);
        else clearDraft(jobId);
      }),
    [store, saver, jobId],
  );

  // A copy kept from an earlier visit that could not save: offer it back, once.
  const [draft, setDraft] = useState<Draft | null>(() => readDraft(jobId));
  function restoreDraft() {
    if (!draft) return;
    store.setState({ classes: draft.classes });
    store.getState().apply(() => draft.objects);
    clearDraft(jobId);
    setDraft(null);
  }
  function discardDraft() {
    clearDraft(jobId);
    setDraft(null);
  }

  // Closing the tab with unsaved work.
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (store.getState().isDirty()) event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [store]);

  const blocker = useBlocker({ shouldBlockFn: () => store.getState().isDirty(), withResolver: true, enableBeforeUnload: false });

  const drawClass = activeClass ?? (classes[0] ? Number(classes[0].id) : null);

  const selectedOption = Math.max(0, classes.findIndex((c) => Number(c.id) === drawClass));

  const stageBoxes: StageBox[] = useMemo(
    () =>
      (indexing ? [] : anchorsAtFrame(objects, frame)).map(({ object, anchor }) => {
        const klass = classes.find((c) => Number(c.id) === object.classId);
        return {
          key: `${object.objectId}:${anchor.frame}`,
          objectId: object.objectId,
          frame: anchor.frame,
          box: anchor.box,
          color: klass?.color ?? '#2563eb',
          label: klass?.name ?? 'Unlabelled',
          selected: selection.includes(object.objectId),
        };
      }),
    [objects, classes, frame, selection, indexing],
  );

  const onKey = useCallback(
    (event: KeyEvent): boolean => {
      const s = store.getState();
      if (event.ctrl && event.key.toLowerCase() === 'z') {
        if (event.shift) s.redo();
        else s.undo();
        return true;
      }
      if (event.ctrl && event.key.toLowerCase() === 'y') {
        s.redo();
        return true;
      }
      if (event.ctrl && event.key.toLowerCase() === 's') {
        void saver.save({}).catch(() => undefined);
        return true;
      }
      if (event.ctrl && event.key.toLowerCase() === 'a') {
        if (indexing) return true;
        s.select(anchorsAtFrame(s.objects, s.frame).map((e) => e.object.objectId), false);
        return true;
      }
      if (event.ctrl || event.alt) return false;
      switch (event.key) {
        case 'Delete':
        case 'Backspace': {
          const ids = s.selection;
          if (indexing || player.correcting || ids.length === 0) return false;
          s.apply((o) => ids.reduce((acc, id) => removeAnchor(acc, id, s.frame), o));
          return true;
        }
        case ' ':
          if (!broken) player.toggle();
          return true;
        case 'ArrowLeft':
          if (!indexing) player.step(s.frame, event.shift ? -FRAME_STEP_BIG : -1, event.repeat);
          return true;
        case 'ArrowRight':
          if (!indexing) player.step(s.frame, event.shift ? FRAME_STEP_BIG : 1, event.repeat);
          return true;
        case 'v':
          s.setTool('select');
          return true;
        case 'b':
        case 'd':
          if (!indexing) s.setTool('draw');
          return true;
        case 'Escape':
          s.select([], false);
          return true;
        default: {
          const label = /^[1-9]$/.test(event.key) ? classes[Number(event.key) - 1] : undefined;
          if (!label) return false;
          setActiveClass(Number(label.id));
          return true;
        }
      }
    },
    [store, player, saver, classes, indexing, broken],
  );
  useHotkeys(region, onKey);

  function draw(box: Box) {
    if (drawClass === null || indexing || player.correcting) return;
    const f = store.getState().frame;
    store.getState().apply((o) => addObject(o, { classId: drawClass, frame: f, box }));
    const created = Math.max(...Object.keys(store.getState().objects).map(Number));
    store.getState().select([created], false);
    store.getState().setTool('select');
  }

  function changeBoxes(changes: BoxChange[]) {
    store.getState().updateGesture((o) => changes.reduce((acc, c) => setAnchorBox(acc, c.objectId, c.frame, c.box), o));
  }

  function addLabel() {
    const name = newLabel.trim();
    if (!name || classes.some((c) => c.name.toLowerCase() === name.toLowerCase())) return;
    const created = store.getState().addClass(name, nextPaletteColor(classes.length, palette));
    setActiveClass(Number(created.id));
    setNewLabel('');
    setAddingLabel(false);
  }

  useNextAction({
    label: 'Continue to Tracking',
    onClick: () => void navigate({ to: '/jobs/$jobId/track', params: { jobId } }),
    disabled: !workspace?.video || Object.keys(objects).length === 0 || dirty,
    reason: !workspace?.video ? 'Add the video first.' : Object.keys(objects).length === 0 ? 'Box at least one object first.' : dirty ? 'Save your changes first.' : '',
  });

  if (!workspace) return null;

  const trackStates: Record<number, string> = {};
  for (const item of (workspace.objects ?? []) as { object_id?: number; track_state?: string }[]) {
    if (typeof item.object_id === 'number' && item.track_state) trackStates[item.object_id] = item.track_state;
  }
  const hasObjects = Object.keys(objects).length > 0;
  const seconds = indexing ? player.time : player.table ? player.table.timeOf(frame) : facts ? frame / facts.fps : 0;
  // Some files report a length that stops at the last frame's start; the timeline must still reach inside that frame.
  const lastFrameAt = player.table ? Math.ceil(player.table.seekTimeFor(player.table.count - 1) * 100) / 100 : 0;
  const length = Math.max(player.duration || 0, lastFrameAt);
  const stageTool = indexing ? 'select' : tool;
  const mode: 'draw' | 'select' | 'pan' = pan ? 'pan' : stageTool;

  function chooseMode(next: 'draw' | 'select' | 'pan') {
    setPan(next === 'pan');
    if (next !== 'pan') store.getState().setTool(next);
  }

  function zoomBy(factor: number) {
    // Never smaller than the picture's own size: zooming out only undoes a zoom in.
    setView((v) => {
      const scale = Math.min(8, Math.max(1, v.scale * factor));
      return scale === 1 ? { scale, x: 0, y: 0 } : { ...v, scale };
    });
  }

  function setRate(next: number) {
    setPlaybackRate(next);
    const element = video.current;
    if (element) {
      // The browser's load algorithm puts the default rate back as the playback rate on every load (a reload, Q19),
      // so the chosen speed must be the default too; the temporary run-up rate never is.
      element.defaultPlaybackRate = next;
      element.playbackRate = next;
    }
  }

  return (
    <section ref={region} className="view annotate-view" tabIndex={0} aria-label="Annotation editor">
      {loadingVideo ? <PageLoader overlay label="Loading the video" /> : null}
      <div className="visually-hidden" role="status">
        {saver.saving ? 'Saving…' : dirty ? 'Unsaved changes' : 'All changes saved'}
      </div>
      <div className="annotate-main">
        <div className="canvas-column">
          <div className="panel annotate-canvas-card">
            <div className="canvas-toolbar annotate-canvas-toolbar" role="toolbar" aria-label="Tools">
              <div className="btn-group annotate-mode-group">
                <IconButton label="Draw box" shortcut="B" pressed={mode === 'draw'} disabled={drawClass === null || !facts || indexing} aria-describedby={drawClass === null ? NO_LABELS_HINT_ID : undefined} onClick={() => chooseMode('draw')}>
                  <SquareDashed />
                </IconButton>
                <IconButton label="Select" shortcut="V" pressed={mode === 'select'} onClick={() => chooseMode('select')}>
                  <MousePointer2 />
                </IconButton>
                <IconButton label="Pan" shortcut="H" pressed={mode === 'pan'} onClick={() => chooseMode('pan')}>
                  <Hand />
                </IconButton>
              </div>
              <div className="btn-group annotate-save-group">
                <IconButton label="Undo" shortcut="Ctrl+Z" disabled={!canUndo} onClick={() => store.getState().undo()}>
                  <Undo2 />
                </IconButton>
                <IconButton label="Redo" shortcut="Ctrl+Shift+Z" disabled={!canRedo} onClick={() => store.getState().redo()}>
                  <Redo2 />
                </IconButton>
                <span className={`annotate-save-state${dirty || saver.saving ? ' pending' : ''}`} aria-hidden="true">
                  {saver.saving || dirty ? 'Saving…' : 'Saved'}
                </span>
                <IconButton label="Save" shortcut="Ctrl+S" className={dirty ? 'save-dirty' : ''} disabled={!dirty || saver.saving} onClick={() => void saver.save({}).catch(() => undefined)}>
                  <SaveIcon />
                </IconButton>
              </div>
              <div className="btn-group annotate-zoom-group">
                <IconButton label="Zoom out" shortcut="−" disabled={view.scale <= 1} onClick={() => zoomBy(1 / 1.15)}>
                  <ZoomOut />
                </IconButton>
                <span className="annotate-zoom-level">{Math.round(view.scale * 100)}%</span>
                <IconButton label="Zoom in" shortcut="+" onClick={() => zoomBy(1.15)}>
                  <ZoomIn />
                </IconButton>
                <IconButton label="Reset zoom" shortcut="0" onClick={() => setView({ scale: 1, x: 0, y: 0 })}>
                  <Maximize />
                </IconButton>
              </div>
            </div>

            <div className="canvas-wrapper">
              <div
                className="canvas-host"
                style={{ containerType: 'size', display: 'grid', placeItems: 'center', cursor: pan ? 'grab' : undefined, overflow: 'hidden' }}
                onWheel={(event) => zoomBy(event.deltaY < 0 ? 1.15 : 1 / 1.15)}
                // A click keeps the keyboard shortcuts (frame stepping, undo) working by focusing the page itself, not the picture.
                onMouseDown={() => region.current?.focus({ preventScroll: true })}
                onPointerDown={(event) => {
                  if (!pan) return;
                  panStart.current = { x: event.clientX - view.x, y: event.clientY - view.y };
                }}
                onPointerMove={(event) => {
                  const start = panStart.current;
                  if (!pan || !start) return;
                  setView((v) => ({ ...v, x: event.clientX - start.x, y: event.clientY - start.y }));
                }}
                onPointerUp={() => (panStart.current = null)}
              >
                {!workspace?.video ? (
                  <ContinueUpload jobId={jobId} {...(typeof workspace?.job?.name === 'string' ? { jobName: workspace.job.name } : {})} />
                ) : !facts ? (
                  <p className="empty-hint" role="status">
                    The video details are not ready yet. Check back in a moment.
                  </p>
                ) : (
                  <div
                    className={styles.frame}
                    style={{
                      aspectRatio: `${width} / ${height}`,
                      width: `min(100cqw, calc(100cqh * ${width / height}))`,
                      transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
                      transformOrigin: 'center',
                    }}
                  >
                    <video ref={video} src={videoSrc} preload="metadata" playsInline muted aria-label="Video" onLoadedData={() => setShownJob(jobId)} />
                    <video ref={detail} className={styles.detail} data-shown="false" preload="none" playsInline muted aria-hidden="true" tabIndex={-1} />
                    <div style={pan || player.correcting ? { pointerEvents: 'none' } : undefined} className={styles.overlay}>
                      <AnnotationStage
                        width={width}
                        height={height}
                        boxes={stageBoxes}
                        tool={stageTool}
                        onDraw={draw}
                        onSelect={(ids, additive) => store.getState().select(ids, additive)}
                        onGestureStart={() => store.getState().beginGesture()}
                        onBoxesChange={changeBoxes}
                        onGestureEnd={() => store.getState().endGesture()}
                      />
                    </div>
                    {dragging ? <div className="player-seeking" role="progressbar" aria-label="Seeking" /> : null}
                  </div>
                )}
              </div>
            </div>
          </div>

          {broken ? (
            <div className="player-note warn" role="alert">
              <TriangleAlert aria-hidden="true" />
              <span>The video stopped loading. Trying again…</span>
              <Button size="sm" onClick={retryVideo}>
                Try again
              </Button>
            </div>
          ) : null}

          {player.mode === 'approximate' && media?.frameTableState && facts ? (
            <div className="player-note warn" role="status">
              <TriangleAlert aria-hidden="true" />
              <span>Frame positions are approximate for this video; check boxes on the Review step</span>
            </div>
          ) : null}

          {frameTable.failed ? (
            <div className="player-note warn" role="alert">
              <TriangleAlert aria-hidden="true" />
              <span>Frame positions could not be loaded</span>
              <Button size="sm" busy={frameTable.retrying} onClick={frameTable.retry}>
                Try again
              </Button>
            </div>
          ) : null}

          {playbackState === 'pending' && rendition === 'source' && !noteDismissed ? (
            <div className="player-note" role="status">
              <span className="mini-spin" aria-hidden="true" />
              <span>Showing the original video. A smoother copy for this {height >= 2000 ? '4K ' : ''}video is being prepared</span>
              <IconButton label="Dismiss" size="sm" onClick={() => setDismissedJob(jobId)}>
                <X />
              </IconButton>
            </div>
          ) : null}

          {(playbackState === 'failed' || copyRefused) && rendition === 'source' ? (
            <div className="player-note muted" role="status">
              <Info aria-hidden="true" />
              <span>{playbackState === 'failed' ? 'Showing the original video; the smoother copy could not be made.' : 'Showing the original video; the smoother copy could not be loaded.'}</span>
            </div>
          ) : null}

          <div className={`video-controls${player.playing ? ' playing' : ''}`}>
            <IconButton label="Previous frame" shortcut="," disabled={!facts || indexing} onClick={() => player.step(frame, -1)}>
              <StepBack />
            </IconButton>
            <IconButton label={player.playing ? 'Pause' : 'Play'} shortcut="Space" disabled={!facts || broken} onClick={player.toggle}>
              {player.playing ? <Pause /> : <Play />}
            </IconButton>
            <IconButton label="Next frame" shortcut="." disabled={!facts || indexing} onClick={() => player.step(frame, 1)}>
              <StepForward />
            </IconButton>
            <ScrubTimeline
              video={workspace?.video}
              scrubUrl={shownJob === jobId ? scrubUrl : undefined}
              max={length}
              value={Math.min(scrubTarget ?? seconds, length)}
              disabled={!facts || broken}
              clock={clock}
              onDragChange={(held) => {
                // The thumb was let go: the point it was left at is asked for now.
                if (!held) player.flushSeek();
                setDragging(held);
              }}
              onChange={(event) => {
                const to = Number(event.target.value);
                setScrubTarget(to);
                player.seekToTime(to, dragging);
              }}
            />
            <span className="video-time">
              {clock(seconds)} / {clock(player.duration)}
            </span>
            <span className="video-time" aria-live="polite">
              Frame {indexing ? '—' : frame}
            </span>
            {rendition === 'playback' ? (
              <PlaybackChip
                copyHeight={media?.playback?.height ?? null}
                status={fullResolution ? detailStatus : 'off'}
                width={width}
                height={height}
                fullResolution={fullResolution}
                onFullResolution={(on) => {
                  setFullResolution(on);
                  writeFullResolution(on);
                }}
              />
            ) : null}
            <div className="video-rates">
              <Select
                aria-label="Playback speed"
                value={String(playbackRate)}
                onChange={(value) => setRate(Number(value))}
                options={RATES.map((rate) => ({ value: String(rate), label: `${rate}x` }))}
              />
            </div>
          </div>
        </div>

        <div className="right-panel annotate-rail">
          <div className="panel annotate-rail-card">
            <div className="annotate-rail-head">
              <span className="trackfix-card-title">Labels</span>
              <IconButton label="Add label" size="sm" onClick={() => setAddingLabel(true)}>
                <Plus />
              </IconButton>
            </div>
            {preparingPositions && facts && !frameTable.failed ? (
              <p className="draw-wait" role="status">
                <span className="mini-spin" aria-hidden="true" />
                Preparing frame-exact positions…
              </p>
            ) : null}
            {classes.length === 0 ? (
              <p id={NO_LABELS_HINT_ID} className="empty-hint">
                No labels yet. Use Add label to create the first one.
              </p>
            ) : (
              <LabelListbox classes={classes} selected={drawClass} selectedOption={selectedOption} onSelect={(id) => setActiveClass(id)} />
            )}
            {addingLabel ? (
              <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
                <input aria-label="New label name" placeholder="New label" value={newLabel} autoFocus onChange={(e) => setNewLabel(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addLabel()} style={{ flex: 1, minWidth: 0 }} />
                <Button size="sm" onClick={addLabel} disabled={!newLabel.trim()}>
                  Add
                </Button>
              </div>
            ) : null}
          </div>

          <div className="objects-panel panel">
            <div className="annotate-rail-head">
              <span className="trackfix-card-title">{hasObjects ? `Objects (${Object.keys(objects).length})` : 'Objects'}</span>
              {hasObjects ? (
                <Menu
                  trigger={
                    <IconButton label="More actions for the objects" size="sm">
                      <Ellipsis />
                    </IconButton>
                  }
                  items={[{ label: 'Clear all objects', icon: <Trash2 />, danger: true, onSelect: () => store.getState().apply((o) => removeObjects(o, Object.keys(o).map(Number))) }]}
                />
              ) : null}
            </div>
            <ObjectList onGoToFrame={player.seekToFrame} trackStates={trackStates} />
          </div>

        </div>
      </div>

      {draft ? (
        <Modal
          title="Restore your unsaved boxes?"
          dismissible={false}
          footer={
            <>
              <Button onClick={discardDraft}>Discard them</Button>
              <Button variant="primary" onClick={restoreDraft}>
                Restore
              </Button>
            </>
          }
        >
          <p>Your last changes to this job could not be saved before you were asked to sign in again. They were kept in this browser.</p>
        </Modal>
      ) : null}

      {saver.conflict ? (
        <Modal
          title="Someone else changed this job"
          dismissible={false}
          footer={
            <>
              <Button onClick={() => void saver.reload()}>Load their version</Button>
              <Button variant="primary" onClick={() => void saver.overwrite().catch(() => undefined)}>
                Keep mine
              </Button>
            </>
          }
        >
          <p>The annotations on the server changed after you opened them. Load their version (your unsaved edits are dropped) or keep yours and overwrite theirs.</p>
        </Modal>
      ) : null}

      {blocker.status === 'blocked' ? (
        <Modal
          title="Leave with unsaved changes?"
          dismissible={false}
          footer={
            <>
              <Button onClick={() => blocker.reset()}>Stay</Button>
              <Button onClick={() => blocker.proceed()}>Leave without saving</Button>
              <Button
                variant="primary"
                onClick={() => void saver.save({}).then(() => blocker.proceed()).catch(() => blocker.reset())}
              >
                Save and leave
              </Button>
            </>
          }
        >
          <p>Your latest changes have not been saved yet.</p>
        </Modal>
      ) : null}
    </section>
  );
}

/**
 * The label picker: a listbox with one tab stop. It mounts fresh each time it opens, so the active
 * option always starts on the label that is already selected, and the arrows move it from there.
 */
function LabelListbox({
  classes,
  selected,
  selectedOption,
  onSelect,
}: {
  classes: ClassDef[];
  selected: number | null;
  selectedOption: number;
  onSelect: (id: number) => void;
}) {
  const [activeOption, setActiveOption] = useState(selectedOption);
  const menuRef = useRef<HTMLDivElement>(null);
  const { setItemRef: setOptionRef, onKeyDown: onOptionKeyDown } = useRovingFocus({
    direction: 'vertical',
    count: classes.length,
    activeIndex: activeOption,
    onMove: setActiveOption,
  });
  useEffect(() => {
    const id = setTimeout(() => menuRef.current?.querySelectorAll<HTMLElement>('[role="option"]')[selectedOption]?.focus({ preventScroll: true }), 0);
    return () => clearTimeout(id);
  }, [selectedOption]);

  return (
    <div className="class-select">
      <div className="class-select-menu" ref={menuRef} role="listbox" aria-label="Label for new boxes" onKeyDown={onOptionKeyDown}>
        {classes.map((c, index) => (
          <div
            key={c.id}
            ref={setOptionRef(index)}
            role="option"
            aria-selected={selected === Number(c.id)}
            tabIndex={index === activeOption ? 0 : -1}
            className={`class-select-row${selected === Number(c.id) ? ' selected' : ''}`}
            onClick={() => onSelect(Number(c.id))}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onSelect(Number(c.id));
              }
            }}
          >
            <span className="class-select-swatch" style={{ background: c.color }} />
            <span className="class-select-label">{c.name}</span>
            {index < 9 ? <kbd className="class-select-key">{index + 1}</kbd> : null}
          </div>
        ))}
      </div>
    </div>
  );
}
