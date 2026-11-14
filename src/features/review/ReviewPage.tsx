import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useBlocker, useNavigate, useParams } from '@tanstack/react-router';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { AnnotationStage, type BoxChange, type StageBox } from '@/features/annotate/AnnotationStage.tsx';
import { useEditor } from '@/features/annotate/EditorProvider.tsx';
import { onBeforeSignIn } from '@/features/auth/msalAuth.ts';
import { qualityKeys } from '@/features/fix/issues.ts';
import { jobKeys, workspaceOptions } from '@/features/jobs/queries.ts';
import { useHotkeys, type KeyEvent } from '@/shared/hooks/useHotkeys.ts';
import { Button } from '@/shared/ui/Button.tsx';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog.tsx';
import { Modal } from '@/shared/ui/Modal.tsx';
import { toast } from '@/shared/ui/toast.ts';
import { editedFrames, editsReducer, effectiveBox, padFrame, savePayload } from './overrides.ts';
import { excludedFramesOptions, reviewFrameOptions, reviewKeys } from './queries.ts';
import styles from './ReviewPage.module.css';

/** How long after the last edit the review is saved by itself. */
export const REVIEW_AUTOSAVE_MS = 2500;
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

  return (
    <section ref={region} className={styles.page} tabIndex={0} aria-label="Review">
      <div className={styles.top}>
        <h2>Review</h2>
        <span className={styles.counter}>
          Frame {frame + 1} of {total}
        </span>
        <span className={styles.spacer} />
        <span role="status" className={styles.save}>
          {save.isPending ? 'Saving…' : dirty ? 'Unsaved edits' : 'All edits saved'}
        </span>
        <Button disabled={!dirty} busy={save.isPending} onClick={() => void saveNow().catch(() => undefined)}>
          Save
        </Button>
        <Button variant="primary" disabled={finish.isPending} onClick={() => setFinishing(true)}>
          Finish review
        </Button>
      </div>

      <div className={`${styles.picture} ${isExcluded || !showing ? styles.dim : ''}`} style={{ aspectRatio: `${width} / ${height}` }}>
        {data?.imageUrl ? (
          <img src={data.imageUrl} alt={`Frame ${frame + 1}`} onError={() => void queryClient.invalidateQueries({ queryKey: reviewKeys.frame(jobId, frame) })} />
        ) : (
          <span className={styles.loading}>Loading frame…</span>
        )}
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
        {isExcluded ? <div className={styles.banner}>Left out of training</div> : null}
      </div>

      <div className={styles.scrub}>
        <Button aria-label="Previous frame" onClick={() => go(frame - 1)} disabled={frame === 0}>
          ◀
        </Button>
        <input
          type="range"
          aria-label="Frame"
          min={0}
          max={total - 1}
          value={frame}
          onChange={(event) => go(Number(event.target.value))}
        />
        <Button aria-label="Next frame" onClick={() => go(frame + 1)} disabled={frame >= total - 1}>
          ▶
        </Button>
      </div>

      <div className={styles.actions}>
        <Button
          busy={toggleExcluded.isPending}
          onClick={() => toggleExcluded.mutate({ frame, exclude: !isExcluded })}
        >
          {isExcluded ? 'Put this frame back' : 'Leave this frame out'}
        </Button>
        <Button
          disabled={!edits[frame] || Object.keys(edits[frame] ?? {}).length === 0}
          onClick={() => dispatch({ type: 'undoFrame', frame })}
        >
          Undo my changes on this frame
        </Button>
        <Button
          disabled={!showing || data!.saved.size === 0}
          onClick={() => {
            for (const id of data!.saved.keys()) dispatch({ type: 'set', frame, objectId: id, box: null });
          }}
        >
          Use the tracked boxes
        </Button>
        <span className={styles.stats}>
          {excluded.size} frame{excluded.size === 1 ? '' : 's'} left out · {reviewedCount} looked at
        </span>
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
