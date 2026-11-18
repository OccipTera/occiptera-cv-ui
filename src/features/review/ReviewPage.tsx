import { AuthedImage } from '@/shared/ui/AuthedImage.tsx';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useBlocker, useNavigate, useParams } from '@tanstack/react-router';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { AnnotationStage, type BoxChange, type StageBox } from '@/features/annotate/AnnotationStage.tsx';
import { useEditor } from '@/features/annotate/EditorProvider.tsx';
import { onBeforeSignIn } from '@/features/auth/msalAuth.ts';
import { qualityKeys } from '@/features/fix/issues.ts';
import { jobKeys, workspaceOptions } from '@/features/jobs/queries.ts';
import { isUnlocked, parseWorkflow } from '@/features/workspace/workflow.ts';
import { useHotkeys, type KeyEvent } from '@/shared/hooks/useHotkeys.ts';
import { Button } from '@/shared/ui/Button.tsx';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog.tsx';
import { Modal } from '@/shared/ui/Modal.tsx';
import { toast } from '@/shared/ui/toast.ts';
import { editedFrames, editsReducer, effectiveBox, padFrame, savePayload } from './overrides.ts';
import { excludedFramesOptions, reviewFrameOptions, reviewKeys } from './queries.ts';

/** How long after the last edit the review is saved by itself. */
const REVIEW_AUTOSAVE_MS = 2500;
const PREFETCH_AHEAD = 2;
const NO_FRAMES: ReadonlySet<number> = new Set();

/**
 * The Review step: step through the tracked frames, correct any box that is still wrong, leave out
 * frames that should not be trained on, and finish. Each frame is its own request, so the picture
 * and its boxes always match even when you scrub fast; edits are kept together and saved in one
 * request.
 */
export function ReviewPage() {
  const { jobId } = useParams({ strict: false }) as { jobId: string };
  const api = useApi();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const workspace = useQuery(workspaceOptions(api, jobId)).data;
  const video = (workspace?.video ?? {}) as { width?: number | null; height?: number | null; frameCount?: number | null };
  const total = video.frameCount ?? 0;
  const width = video.width ?? 0;
  const height = video.height ?? 0;

  const objects = useEditor((s) => s.objects);
  const classes = useEditor((s) => s.classes);

  const [frame, setFrame] = useState(0);
  const [edits, dispatch] = useReducer(editsReducer, {});
  const [selected, setSelected] = useState<number[]>([]);
  const [finishing, setFinishing] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [visited, setVisited] = useState<ReadonlySet<number>>(() => new Set([0]));
  const region = useRef<HTMLDivElement>(null);

  const data = useQuery({ ...reviewFrameOptions(api, jobId, frame), placeholderData: keepPreviousData }).data;
  const showing = data && data.frame === frame; // placeholder data from the previous frame is dimmed, never edited
  const excluded = useQuery(excludedFramesOptions(api, jobId)).data ?? NO_FRAMES;
  const isExcluded = excluded.has(frame);

  // Warm the next frames so stepping forward is instant.
  useEffect(() => {
    for (let ahead = 1; ahead <= PREFETCH_AHEAD; ahead += 1) {
      if (total && frame + ahead >= total) break;
      void queryClient.prefetchQuery(reviewFrameOptions(api, jobId, frame + ahead));
    }
  }, [api, jobId, frame, total, queryClient]);

  const go = useCallback(
    (to: number) => {
      const target = Math.min(Math.max(0, to), Math.max(0, total - 1));
      setVisited((seen) => (seen.has(target) ? seen : new Set(seen).add(target)));
      setFrame(target);
      setSelected([]);
    },
    [total],
  );

  // -- boxes on screen ------------------------------------------------------------------
  const stageBoxes: StageBox[] = useMemo(() => {
    if (!data || data.frame !== frame) return [];
    return [...data.tracked.entries()].map(([id, tracked]) => {
      const shown = effectiveBox(tracked, data.saved.get(id), edits[frame]?.[id]);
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
  }, [data, frame, edits, classes, objects, selected]);

  function onBoxesChange(changes: BoxChange[]) {
    if (!data || data.frame !== frame) return;
    for (const change of changes) {
      const base = data.saved.get(change.objectId) ?? data.tracked.get(change.objectId)!;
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

  // -- finishing ---------------------------------------------------------------------------------
  const finish = useMutation({
    mutationFn: async () => {
      if (dirty) await saveNow();
      await api.POST('/api/v1/jobs/{job_id}/review/completion', {
        params: { path: { job_id: jobId } },
        body: { framesReviewed: visited.size, totalFrames: total },
      });
    },
    onSuccess: async () => {
      toast.success('Review finished.');
      // The Train step opens only once the server's workflow says so: read it before going there.
      await queryClient.invalidateQueries({ queryKey: jobKeys.workspace(jobId) });
      await queryClient.invalidateQueries({ queryKey: jobKeys.lists() });
      setFinishing(false);
      void navigate({ to: '/jobs/$jobId/dataset', params: { jobId } });
    },
    onError: () => setFinishing(false),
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
  const reviewedCount = visited.size;
  const includedCount = Math.max(0, total - excluded.size);
  const reviewOpen = isUnlocked(parseWorkflow(workspace.workflow), 'train');
  const rows = showing
    ? [...data.tracked.entries()].map(([id, tracked]) => {
        const shown = effectiveBox(tracked, data.saved.get(id), edits[frame]?.[id]);
        const klass = classes.find((c) => Number(c.id) === objects[id]?.classId);
        return { id, name: `${klass?.name ?? 'object'} #${id}`, box: shown.box, modified: shown.source !== 'tracked' };
      })
    : [];

  return (
    <section ref={region} className="view review-view" tabIndex={0} aria-label="Review">
      <div className="review-view-body">
        <div className="review-main-column">
          <section className="panel review-image-panel">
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
                {data?.imageUrl ? (
                  <AuthedImage
                    className="review-preview"
                    src={data.imageUrl}
                    alt={`Frame ${frame + 1}`}
                    draggable={false}
                    style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
                  />
                ) : (
                  <span className="muted" style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}>
                    Loading frame…
                  </span>
                )}
                <div style={{ position: 'absolute', inset: 0 }}>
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
            </div>
            <div className="review-zoom-controls">
              <Button className="btn-icon" title="Zoom out" aria-label="Zoom out" disabled={zoom <= 1} onClick={() => setZoom((z) => Math.max(1, z / 1.2))}>
                &minus;
              </Button>
              <span className="review-zoom-level" aria-label="Zoom level">
                {Math.round(zoom * 100)}%
              </span>
              <Button className="btn-icon" title="Zoom in" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(6, z * 1.2))}>
                +
              </Button>
              <Button className="btn-icon" title="Reset zoom" aria-label="Reset zoom" onClick={() => setZoom(1)}>
                &#11036;
              </Button>
            </div>
          </section>

          <div className="review-playback-bar">
            <div className="review-frame-nav">
              <Button className="btn-icon review-transport-btn" title="First frame" aria-label="First frame" disabled={frame === 0} onClick={() => go(0)}>
                &#9198;
              </Button>
              <Button className="btn-icon review-transport-btn" title="Back 10 frames" aria-label="Back 10 frames" disabled={frame === 0} onClick={() => go(frame - 10)}>
                &#171;
              </Button>
              <Button className="btn-icon review-transport-btn" title="Previous frame" aria-label="Previous frame" disabled={frame === 0} onClick={() => go(frame - 1)}>
                &#8249;
              </Button>
              <Button className="btn-icon review-transport-btn" title="Next frame" aria-label="Next frame" disabled={frame >= total - 1} onClick={() => go(frame + 1)}>
                &#8250;
              </Button>
              <Button className="btn-icon review-transport-btn" title="Forward 10 frames" aria-label="Forward 10 frames" disabled={frame >= total - 1} onClick={() => go(frame + 10)}>
                &#187;
              </Button>
              <Button className="btn-icon review-transport-btn" title="Last frame" aria-label="Last frame" disabled={frame >= total - 1} onClick={() => go(total - 1)}>
                &#9197;
              </Button>
              <input
                type="range"
                className="review-track"
                aria-label="Frame"
                min={0}
                max={total - 1}
                value={frame}
                style={{ flex: 1, accentColor: 'var(--accent)', cursor: 'pointer' }}
                onChange={(event) => go(Number(event.target.value))}
              />
              <span className="review-frame-counter" aria-live="polite">
                {frame + 1} / {total}
                <span className="visually-hidden">
                  {' '}
                  Frame {frame + 1} of {total}
                </span>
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
              <Button
                className="btn-icon review-exclude-btn"
                title={isExcluded ? 'Put this frame back in the dataset' : 'Exclude frame from dataset'}
                aria-label={isExcluded ? 'Put this frame back' : 'Leave this frame out'}
                busy={toggleExcluded.isPending}
                onClick={() => toggleExcluded.mutate({ frame, exclude: !isExcluded })}
              >
                &#128465;
              </Button>
              {isExcluded ? <span className="review-excluded-badge">Excluded</span> : null}
            </div>
          </div>
        </div>

        <div className="review-right-rail">
          <div className="panel review-rail-card">
            <div className="review-card-title">Dataset summary</div>
            <div className="review-stats">
              <div className="review-stat">
                <span className="review-stat-value">{total}</span>
                <span className="review-stat-label">Frames</span>
              </div>
              <div className="review-stat">
                <span className="review-stat-value review-stat-good">{includedCount}</span>
                <span className="review-stat-label">Included</span>
              </div>
              <div className="review-stat">
                <span className="review-stat-value">{excluded.size}</span>
                <span className="review-stat-label">Excluded</span>
              </div>
            </div>
            <p className="review-summary-hint">Step through frames and exclude any you do not want in the dataset.</p>
          </div>

          <div className="panel review-rail-card">
            <div className="review-card-title">Boxes on this frame</div>
            <div className="review-box-list">
              {!showing ? <p className="muted">Loading…</p> : rows.length === 0 ? <p className="muted">No boxes on this frame.</p> : null}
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
              <Button size="sm" disabled={!edits[frame] || Object.keys(edits[frame] ?? {}).length === 0} onClick={() => dispatch({ type: 'undoFrame', frame })}>
                Undo my changes on this frame
              </Button>
              <Button
                size="sm"
                disabled={!showing || data.saved.size === 0}
                onClick={() => {
                  for (const id of data!.saved.keys()) dispatch({ type: 'set', frame, objectId: id, box: null });
                }}
              >
                Use the tracked boxes
              </Button>
            </div>
          </div>

          <div className="review-save-group">
            <Button variant="primary" className="review-save-btn" title="Save box overrides to the backend" disabled={!dirty} busy={save.isPending} onClick={() => void saveNow().catch(() => undefined)}>
              Save
            </Button>
            <span className={`review-unsaved-badge${dirty || save.isPending ? '' : ' hidden'}`} aria-hidden="true">
              {save.isPending ? 'Saving…' : dirty ? '⚠ Unsaved changes' : ''}
            </span>
            <span className="visually-hidden" role="status">
              {save.isPending ? 'Saving…' : dirty ? 'Unsaved edits' : 'All edits saved'}
            </span>
          </div>
          <Button variant="primary" className="review-finish-btn" disabled={finish.isPending} onClick={() => setFinishing(true)}>
            Finish review
          </Button>
          <p className="muted review-finish-status">
            {excluded.size} frame{excluded.size === 1 ? '' : 's'} left out · {reviewedCount} looked at
          </p>
        </div>
      </div>

      <div className="step-nav">
        <Button className="next-button-back" onClick={() => void navigate({ to: '/jobs/$jobId/track', params: { jobId } })}>
          Back
        </Button>
        <Button variant="primary" className="next-button" title="Continue to Use dataset" disabled={!reviewOpen} onClick={() => void navigate({ to: '/jobs/$jobId/dataset', params: { jobId } })}>
          Continue to Use dataset
        </Button>
      </div>

      {finishing ? (
        <ConfirmDialog
          title="Finish the review?"
          confirmLabel="Finish review"
          busy={finish.isPending}
          onConfirm={() => finish.mutate()}
          onCancel={() => setFinishing(false)}
        >
          <p>
            You looked at {reviewedCount} of {total} frames and left out {excluded.size}. Training will use your edits.
          </p>
        </ConfirmDialog>
      ) : null}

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
