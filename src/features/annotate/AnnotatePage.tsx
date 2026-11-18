import { useQuery } from '@tanstack/react-query';
import { useBlocker, useNavigate, useParams } from '@tanstack/react-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { onBeforeSignIn } from '@/features/auth/msalAuth.ts';
import { workspaceOptions } from '@/features/jobs/queries.ts';
import { jobLabel } from '@/app/Topbar.tsx';
import { parseWorkflow } from '@/features/workspace/workflow.ts';
import { usePreferences } from '@/features/settings/preferences.ts';
import { useHotkeys, type KeyEvent } from '@/shared/hooks/useHotkeys.ts';
import { nextPaletteColor } from '@/shared/lib/color.ts';
import { Button } from '@/shared/ui/Button.tsx';
import { Modal } from '@/shared/ui/Modal.tsx';
import { clearDraft, readDraft, writeDraft, type Draft } from './draftBackup.ts';
import { ContinueUpload } from '@/features/uploads/ContinueUpload.tsx';
import { AnnotationStage, type BoxChange, type StageBox } from './AnnotationStage.tsx';
import { useEditor, useEditorApi } from './EditorProvider.tsx';
import { addObject, anchorsAtFrame, removeAnchor, removeObjects, setAnchorBox, type Box, type ClassDef } from './editorModel.ts';
import { ObjectList } from './ObjectList.tsx';
import { ScrubTimeline } from './ScrubTimeline.tsx';
import { useAutosave, useSaveAnnotations } from './useSaveAnnotations.ts';
import { useVideoFrame } from './useVideoFrame.ts';
import { useVideoLink } from './useVideoLink.ts';
import { useRovingFocus } from '@/shared/a11y/rovingFocus.tsx';
import styles from './AnnotatePage.module.css';

const FRAME_STEP_BIG = 10;
const RATES = [0.5, 1, 1.5, 2] as const;

/** 83.2 -> "1:23". */
function clock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
}

function PlayIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
      <path d="M8 5v14l11-7z" />
    </svg>
  );
}

function PauseIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
      <rect x="6" y="5" width="4" height="14" rx="1" />
      <rect x="14" y="5" width="4" height="14" rx="1" />
    </svg>
  );
}

/** One frame back or forward: a triangle against a bar, so it does not look like Play (a lone triangle). */
function StepIcon({ direction }: { direction: 'back' | 'forward' }) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
      {direction === 'back' ? (
        <>
          <rect x="5" y="5" width="2.5" height="14" rx="1" />
          <path d="M19 5v14L9 12z" />
        </>
      ) : (
        <>
          <rect x="16.5" y="5" width="2.5" height="14" rx="1" />
          <path d="M5 5v14l10-7z" />
        </>
      )}
    </svg>
  );
}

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
  const api = useApi();
  const { data: workspace } = useQuery(workspaceOptions(api, jobId));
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
  const videoUrl = (workspace?.media as { videoUrl?: string } | null | undefined)?.videoUrl;
  const scrubUrl = (workspace?.media as { scrubUrl?: string } | null | undefined)?.scrubUrl;

  const region = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const videoSrc = useVideoLink(video, jobId, videoUrl);
  const [activeClass, setActiveClass] = useState<number | null>(null);
  const [newLabel, setNewLabel] = useState('');
  const [addingLabel, setAddingLabel] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [pan, setPan] = useState(false);
  const [view, setView] = useState({ scale: 1, x: 0, y: 0 });
  const panStart = useRef<{ x: number; y: number } | null>(null);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const navigate = useNavigate();
  const onFrame = useCallback((f: number) => store.getState().setFrame(f), [store]);
  const player = useVideoFrame(video, facts?.fps ?? 0, onFrame);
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
      anchorsAtFrame(objects, frame).map(({ object, anchor }) => {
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
    [objects, classes, frame, selection],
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
        s.select(anchorsAtFrame(s.objects, s.frame).map((e) => e.object.objectId), false);
        return true;
      }
      if (event.ctrl || event.alt) return false;
      switch (event.key) {
        case 'Delete':
        case 'Backspace': {
          const ids = s.selection;
          if (ids.length === 0) return false;
          s.apply((o) => ids.reduce((acc, id) => removeAnchor(acc, id, s.frame), o));
          return true;
        }
        case ' ':
          player.toggle();
          return true;
        case 'ArrowLeft':
          player.seekToFrame(s.frame - (event.shift ? FRAME_STEP_BIG : 1));
          return true;
        case 'ArrowRight':
          player.seekToFrame(s.frame + (event.shift ? FRAME_STEP_BIG : 1));
          return true;
        case 'v':
          s.setTool('select');
          return true;
        case 'b':
        case 'd':
          s.setTool('draw');
          return true;
        case 'Escape':
          s.select([], false);
          return true;
        default:
          return false;
      }
    },
    [store, player, saver],
  );
  useHotkeys(region, onKey);

  function draw(box: Box) {
    if (drawClass === null) return;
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

  if (!workspace) return null;

  const hasVideo = Boolean(workspace?.video);
  const hasObjects = Object.keys(objects).length > 0;
  const activeLabel = classes.find((c) => Number(c.id) === drawClass);
  const trackingOutOfDate = parseWorkflow(workspace.workflow).trackingOutOfDate;
  const seconds = facts ? frame / facts.fps : 0;
  const mode: 'draw' | 'select' | 'pan' = pan ? 'pan' : tool;
  const goToTracking = () => void navigate({ to: '/jobs/$jobId/track', params: { jobId } });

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
    if (video.current) video.current.playbackRate = next;
  }

  return (
    <section ref={region} className="view annotate-view" tabIndex={0} aria-label="Annotation editor">
      <div className="visually-hidden" role="status">
        {saver.saving ? 'Saving…' : dirty ? 'Unsaved changes' : 'All changes saved'}
      </div>
      <div className="annotate-main">
        <div className="canvas-column">
          <div className="panel annotate-canvas-card">
            <div className="canvas-toolbar annotate-canvas-toolbar" role="toolbar" aria-label="Tools">
              <div className="btn-group annotate-mode-group">
                <Button size="sm" className={`btn-toggle${mode === 'draw' ? ' active' : ''}`} aria-pressed={mode === 'draw'} title="Draw a new object with the selected label; multiple objects may share one label" disabled={drawClass === null || !facts} onClick={() => chooseMode('draw')}>
                  Draw box
                </Button>
                <Button size="sm" className={`btn-toggle${mode === 'select' ? ' active' : ''}`} aria-pressed={mode === 'select'} title="Select / move box" onClick={() => chooseMode('select')}>
                  Select
                </Button>
                <Button size="sm" className={`btn-toggle${mode === 'pan' ? ' active' : ''}`} aria-pressed={mode === 'pan'} title="Pan canvas" onClick={() => chooseMode('pan')}>
                  Pan
                </Button>
              </div>
              <div className="btn-group annotate-save-group">
                <Button className="btn-icon" title="Undo" aria-label="Undo" disabled={!canUndo} onClick={() => store.getState().undo()}>
                  &#8617;
                </Button>
                <Button className="btn-icon" title="Redo" aria-label="Redo" disabled={!canRedo} onClick={() => store.getState().redo()}>
                  &#8618;
                </Button>
                <Button variant="primary" size="sm" className="annotate-save-btn" title="Save annotations to the backend" busy={saver.saving} disabled={!dirty} onClick={() => void saver.save({}).catch(() => undefined)}>
                  Save
                </Button>
              </div>
              <div className="btn-group annotate-zoom-group">
                <Button className="btn-icon" title="Zoom out" aria-label="Zoom out" disabled={view.scale <= 1} onClick={() => zoomBy(1 / 1.15)}>
                  &minus;
                </Button>
                <span className="annotate-zoom-level">{Math.round(view.scale * 100)}%</span>
                <Button className="btn-icon" title="Zoom in" aria-label="Zoom in" onClick={() => zoomBy(1.15)}>
                  +
                </Button>
                <Button className="btn-icon" title="Reset zoom" aria-label="Reset zoom" onClick={() => setView({ scale: 1, x: 0, y: 0 })}>
                  &#11036;
                </Button>
              </div>
            </div>

            <div className="canvas-wrapper">
              {/* Messages float over the picture, so showing or hiding one never resizes the video or its neighbours. */}
              {dirty ? (
                <div className="unsaved-changes-banner" aria-hidden="true">
                  <span className="unsaved-changes-banner-icon">&#9888;</span>
                  <span>Unsaved changes. Click Save to keep them.</span>
                </div>
              ) : null}
              {trackingOutOfDate && !bannerDismissed ? (
                <div className="tracked-job-banner">
                  <div className="tracked-job-banner-body">
                    <span className="tracked-job-banner-icon">&#9888; </span>
                    <span>
                      This job (<strong>{jobLabel(jobId)}</strong>) has annotation changes since it was tracked. Re-run SAM2 tracking to regenerate the dataset from your latest boxes.
                    </span>
                  </div>
                  <button type="button" className="tracked-job-banner-link" disabled={!hasVideo || !hasObjects || dirty} title="Continue to Tracking" onClick={goToTracking}>
                    Go to Tracking
                  </button>
                  <button type="button" className="tracked-job-banner-dismiss" title="Dismiss" aria-label="Dismiss warning" onClick={() => setBannerDismissed(true)}>
                    &times;
                  </button>
                </div>
              ) : null}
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
                  <ContinueUpload jobId={jobId} />
                ) : !facts ? (
                  <p className="empty-hint" role="status">
                    The video details are not ready yet. Check back in a moment.
                  </p>
                ) : (
                  <div
                    className={styles.frame}
                    style={{
                      aspectRatio: `${facts.width} / ${facts.height}`,
                      width: `min(100cqw, calc(100cqh * ${facts.width / facts.height}))`,
                      transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
                      transformOrigin: 'center',
                    }}
                  >
                    <video ref={video} src={videoSrc} preload="auto" playsInline muted aria-label="Video" />
                    <div style={pan ? { pointerEvents: 'none' } : undefined} className={styles.overlay}>
                      <AnnotationStage
                        width={facts.width}
                        height={facts.height}
                        boxes={stageBoxes}
                        tool={tool}
                        onDraw={draw}
                        onSelect={(ids, additive) => store.getState().select(ids, additive)}
                        onGestureStart={() => store.getState().beginGesture()}
                        onBoxesChange={changeBoxes}
                        onGestureEnd={() => store.getState().endGesture()}
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className={`video-controls${player.playing ? ' playing' : ''}`}>
            <Button className="btn-icon" title="Previous frame" aria-label="Previous frame" disabled={!facts} onClick={() => player.seekToFrame(frame - 1)}>
              <StepIcon direction="back" />
            </Button>
            <Button className="btn-icon play-button" title={player.playing ? 'Pause video' : 'Play video'} aria-label={player.playing ? 'Pause' : 'Play'} disabled={!facts} onClick={player.toggle}>
              {player.playing ? <PauseIcon /> : <PlayIcon />}
            </Button>
            <Button className="btn-icon" title="Next frame" aria-label="Next frame" disabled={!facts} onClick={() => player.seekToFrame(frame + 1)}>
              <StepIcon direction="forward" />
            </Button>
            <ScrubTimeline
              video={workspace?.video}
              scrubUrl={scrubUrl}
              max={player.duration || 0}
              value={Math.min(seconds, player.duration || 0)}
              disabled={!facts}
              clock={clock}
              onChange={(event) => facts && player.seekToFrame(Math.round(Number(event.target.value) * facts.fps))}
            />
            <span className="video-time">
              {clock(seconds)} / {clock(player.duration)}
            </span>
            <span className="video-time" aria-live="polite">
              Frame {frame}
            </span>
            <div className="video-rates">
              {RATES.map((rate) => (
                <Button key={rate} size="sm" className={rate === playbackRate ? 'active' : ''} aria-pressed={rate === playbackRate} onClick={() => setRate(rate)}>
                  {rate}x
                </Button>
              ))}
            </div>
          </div>
        </div>

        <div className="right-panel annotate-rail">
          <div className="panel annotate-rail-card">
            <div className="trackfix-card-title">LABEL</div>
            <div className="annotate-label-row">
              <span className="class-select-swatch" style={{ background: activeLabel?.color ?? 'transparent' }} />
              <span className="annotate-label-name">{activeLabel?.name ?? 'Choose a label…'}</span>
              <Button variant="ghost" size="sm" title="Change the active label" aria-expanded={menuOpen} onClick={() => setMenuOpen((open) => !open)}>
                Change
              </Button>
            </div>
            {menuOpen ? (
              <LabelListbox
                classes={classes}
                selected={drawClass}
                selectedOption={selectedOption}
                onSelect={(id) => {
                  setActiveClass(id);
                  setMenuOpen(false);
                }}
              />
            ) : null}
            {addingLabel ? (
              <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
                <input aria-label="New label name" placeholder="New label" value={newLabel} autoFocus onChange={(e) => setNewLabel(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addLabel()} style={{ flex: 1, minWidth: 0 }} />
                <Button size="sm" onClick={addLabel} disabled={!newLabel.trim()}>
                  Add
                </Button>
              </div>
            ) : (
              <Button size="sm" className="annotate-add-label" title="Add a new label to this job" onClick={() => setAddingLabel(true)}>
                + Add label
              </Button>
            )}
          </div>

          <div className="objects-panel panel">
            <div className="panel-heading">{hasObjects ? `Objects (${Object.keys(objects).length})` : 'Objects'}</div>
            <ObjectList onGoToFrame={player.seekToFrame} />
            {hasObjects ? (
              <Button size="sm" onClick={() => store.getState().apply((o) => removeObjects(o, Object.keys(o).map(Number)))}>
                Clear all objects
              </Button>
            ) : null}
          </div>

          <div className="panel annotate-rail-card annotate-next-up">
            <div className="annotate-next-up-title">Next up</div>
            <p className="annotate-next-up-text">Box every object on this frame, then continue to run SAM 2 tracking.</p>
          </div>
        </div>
      </div>

      <div className="step-nav annotate-footer">
        <Button variant="primary" className="next-button" title="Continue to Tracking" disabled={!hasVideo || !hasObjects || dirty} onClick={goToTracking}>
          Continue to Tracking
        </Button>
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
            {selected === Number(c.id) ? <span className="class-select-check">&#10003;</span> : null}
          </div>
        ))}
      </div>
    </div>
  );
}
