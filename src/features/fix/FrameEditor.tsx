import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useApi } from '@/app/services.tsx';
import { AnnotationStage, type BoxChange, type StageBox } from '@/features/annotate/AnnotationStage.tsx';
import { useEditor } from '@/features/annotate/EditorProvider.tsx';
import type { Box } from '@/features/annotate/editorModel.ts';
import { jobKeys } from '@/features/jobs/queries.ts';
import { pollUntil } from '@/shared/lib/poll.ts';
import { Maximize, ZoomIn, ZoomOut } from 'lucide-react';
import { IconButton } from '@/shared/ui/IconButton.tsx';
import { Button } from '@/shared/ui/Button.tsx';
import { machinesOptions, targetsOptions, useSavedTargets } from '@/features/compute/queries.ts';
import { parseTargetValue, shownTargetFor, type ComputeTarget } from '@/features/compute/types.ts';
import { isApiError } from '@/shared/api/problem.ts';
import { toast } from '@/shared/ui/toast.ts';
import { FramePicture } from '@/features/review/FramePicture.tsx';
import { reviewFixFrameOptions, reviewKeys } from '@/features/review/queries.ts';
import { refreshRuns } from '@/features/runs/jobRuns.ts';
import { qualityKeys, type Issue } from './issues.ts';

/** How often the re-anchor is asked whether it has finished (tests shorten it). */
export const operationPolling = { ms: 3000 };
const TERMINAL = new Set(['COMPLETED', 'FAILED', 'CANCELLED']);

type ServerBox = { objectId: number; bbox: [number, number, number, number] };
const toBox = ({ bbox: [x, y, w, h] }: ServerBox): Box => ({ x1: x, y1: y, x2: x + w, y2: y + h });
const same = (a: Box, b: Box) => a.x1 === b.x1 && a.y1 === b.y1 && a.x2 === b.x2 && a.y2 === b.y2;

/** "obj1: large center jump" -> "Large center jump". */
function displayIssueMessage(message: string): string {
  const text = message.replace(/^obj\d+:\s*/i, '').trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : message;
}

/** What a frame that has been dealt with says on its picture. */
const MARKS: Record<string, string> = {
  accepted: '✓ Accepted',
  ignored: '⊘ Ignored',
  not_visible: '◌ Object not visible',
  reannotated: '✓ Re-annotated',
};

interface Props {
  jobId: string;
  issue: Issue;
  frame: number;
  /** The video's size in pixels (the space boxes are in). */
  width: number;
  height: number;
  /** How many frames the skip buttons apply to (one, or the whole selection). */
  selectedCount: number;
  /** True while a skip action is being sent. */
  acting: boolean;
  /** Ignore / not visible / restore / accept on the selected frames; `objectId` is the object chosen in the FIX card. */
  onSkip: (action: 'accept' | 'ignore' | 'mark-not-visible' | 'restore', objectId: number | null) => void;
  /** True while the job has a re-anchor queued or running (from the run list): a second one cannot be started. */
  reanchorActive?: boolean;
  /** The Flagged / All frames switch, shown over the picture. */
  lead?: ReactNode;
  /** How many frames the check flagged, of how many; shown as the first card beside the picture. */
  stats?: { flagged: number; total: number } | null;
}

/**
 * Look at one flagged frame, correct the boxes that are wrong, and re-anchor those objects from this
 * frame (the model tracks them again from here on). All the corrected objects go in one request. The
 * cards beside the picture are FRAME (what was found), FIX (which object, re-annotate) and OR SKIP THIS
 * FRAME (ignore, mark an object not visible, restore).
 */
export function FrameEditor({ jobId, issue, frame, width, height, selectedCount, acting, reanchorActive = false, onSkip, lead, stats }: Props) {
  const api = useApi();
  const queryClient = useQueryClient();
  const objects = useEditor((s) => s.objects);
  const classes = useEditor((s) => s.classes);
  const [edits, setEdits] = useState<Record<number, Box>>({});
  const [selected, setSelected] = useState<number[]>([]);
  const [chosenObject, setChosenObject] = useState<number | null>(null);
  const [zoom, setZoom] = useState(1);
  // The frame the frame-bound state belongs to: when the frame changes, the state is reset during
  // render, so the old frame's edits are never drawn on the new one.
  const [seenFrame, setSeenFrame] = useState(frame);
  if (frame !== seenFrame) {
    setSeenFrame(frame);
    setEdits({});
    setSelected([]);
    setChosenObject(null);
    setZoom(1);
  }
  // While the picture or the frame's data is pending or failed, the boxes overlay is held back.
  const [picturePending, setPicturePending] = useState(false);
  const [pictureFailed, setPictureFailed] = useState(false);

  const data = useQuery(reviewFixFrameOptions(api, jobId, frame));

  // Only objects the job still has can be re-annotated: the dataset keeps the boxes of an object deleted after tracking.
  const originals = new Map<number, Box>(
    ((data.data?.boxes ?? []) as unknown as ServerBox[]).filter((b) => String(b.objectId) in objects).map((b) => [b.objectId, toBox(b)]),
  );
  const current = (id: number): Box => edits[id] ?? originals.get(id)!;
  const changed = [...originals.keys()].filter((id) => edits[id] && !same(edits[id]!, originals.get(id)!));
  const ids = [...originals.keys()];
  // The object the FIX and SKIP cards are about: the one picked in the list, else one named in the findings, else the first.
  const named = [...issue.errors, ...issue.warnings].map((m) => /\bobj(\d+)\b/i.exec(m)?.[1]).find((id) => id !== undefined && ids.includes(Number(id)));
  const objectId = chosenObject !== null && ids.includes(chosenObject) ? chosenObject : named !== undefined ? Number(named) : (ids[0] ?? null);
  const nameOf = (id: number) => `${classes.find((c) => Number(c.id) === objects[id]?.classId)?.name ?? 'unknown'} #${id}`;

  const boxes: StageBox[] = ids.map((id) => {
    const klass = classes.find((c) => Number(c.id) === objects[id]?.classId);
    return {
      key: `${id}:${frame}`,
      objectId: id,
      frame,
      box: current(id),
      color: klass?.color ?? '#2563eb',
      label: klass?.name ?? `Object ${id}`,
      selected: selected.includes(id) || id === objectId,
    };
  });

  // One AbortController per frame: moving to the next frame (or leaving the page) ends the frame's
  // re-anchor polling, so a frame that is no longer in view is not followed.
  const leaving = useRef(new AbortController());
  const inView = useRef(frame);
  useEffect(() => {
    inView.current = frame;
    const controller = new AbortController();
    leaving.current = controller;
    return () => controller.abort();
  }, [frame]);

  // Re-anchors have no picker: they go where the user saved `reanchor.run` (the server falls
  // back to the tracking choice, then the cloud). The saved value is checked against the targets
  // list with the same rule as the pickers, so a machine that is gone falls back instead of
  // earning a 404. The result line names the machine, because the operation view does not carry
  // the placement.
  const savedTargets = useSavedTargets();
  const machines = useQuery(machinesOptions(api));
  const reanchorTargets = useQuery(targetsOptions(api, 'reanchor.run'));
  const remembered = savedTargets['reanchor.run'] ?? savedTargets['tracking.run'] ?? null;
  // The same rule as the pickers, once the list is there; until then the saved value as it is.
  const reanchorChoice = remembered && reanchorTargets.data ? shownTargetFor(reanchorTargets.data, remembered) : remembered;
  const reanchorTarget = reanchorChoice ? parseTargetValue(reanchorChoice) : null;
  // Re-anchors never pin a GPU: the target that is sent drops the device id (the server picks
  // the GPU); cloud and a bare machine go as they are.
  const reanchorSendTarget: ComputeTarget | null =
    reanchorTarget && reanchorTarget.type === 'machine'
      ? { type: 'machine', ...(reanchorTarget.machineId ? { machineId: reanchorTarget.machineId } : {}) }
      : reanchorTarget;
  const reanchorMachineName = (() => {
    if (!reanchorTarget || reanchorTarget.type === 'cloud') return null;
    if (!reanchorTarget.machineId) return 'your machine';
    return machines.data?.items.find((m) => m.machineId === reanchorTarget.machineId)?.name ?? 'your machine';
  })();

  // Start the re-anchor and follow it until it ends. The variables carry the frame it was started
  // from, so the callbacks act on that frame, not on whatever is in view when the answer lands.
  const start = useMutation({
    mutationFn: async ({ frame: startFrame, frameId }: { frame: number; frameId: string }) => {
      // Taken before the first wait: leaving the frame while the start is being sent ends this follow-up too.
      const { signal } = leaving.current;
      const { data: operation } = await api.POST('/api/v1/jobs/{job_id}/reanchors', {
        params: { path: { job_id: jobId } },
        body: {
          items: changed.map((id) => ({ objectId: id, startFrame, bbox: current(id) })),
          ...(reanchorSendTarget ? { target: reanchorSendTarget } : {}),
        },
      });
      // The run list shows the new run at once, not after its next poll.
      refreshRuns(queryClient, jobId);
      const finished = await pollUntil(
        async () =>
          (await api.GET('/api/v1/jobs/{job_id}/reanchors/{operation_id}', { params: { path: { job_id: jobId, operation_id: operation!.operationId } } })).data!,
        (op) => TERMINAL.has(op.status.toUpperCase()),
        { intervalMs: operationPolling.ms, signal },
      );
      // A frame that has been re-annotated is dealt with: it leaves the "to check" list.
      if (finished.status.toUpperCase() === 'COMPLETED') {
        await api.PATCH('/api/v1/jobs/{job_id}/quality-issues', { params: { path: { job_id: jobId } }, body: { action: 'mark-reannotated', frameIds: [frameId] } });
      }
      return finished;
    },
    // A refused start (404, 409, ...) says why; the app-wide handler stays quiet about 404s.
    onError: (error) => {
      // A 409 means one is already running: it is shown above the picture, so the message points at it.
      const running = isApiError(error) && error.status === 409;
      toast.error(running ? 'A re-anchor is already running for this job. Its progress is shown above the frames.' : isApiError(error) ? error.message : 'The re-anchor could not be started. Try again.', 'reanchor-start-failed');
      refreshRuns(queryClient, jobId);
    },
    onSuccess: (op, started) => {
      // The run has ended: the list says so now, not at its next poll.
      refreshRuns(queryClient, jobId);
      // The masks changed on the server, so everything derived from them is stale.
      // Boxes dragged on another frame since then are not this re-anchor's to clear.
      if (inView.current === started.frame) setEdits({});
      void queryClient.invalidateQueries({ queryKey: ['review-frame', jobId] });
      void queryClient.invalidateQueries({ queryKey: qualityKeys.all(jobId) });
      void queryClient.invalidateQueries({ queryKey: jobKeys.workspace(jobId) });
      if (op.status.toUpperCase() === 'COMPLETED') {
        // The result line names the machine when the re-anchor went to one (the operation view has no placement).
        toast.success(reanchorMachineName ? `Re-anchored on ${reanchorMachineName}. Run the quality check again to see the effect.` : 'Re-anchored. Run the quality check again to see the effect.', `reanchor-${op.operationId}`);
      }
      else toast.error('The re-anchor did not finish. Try again.', `reanchor-failed-${op.operationId}`);
    },
  });
  // "Re-tracking" is shown only while the re-anchor that is running is the frame in view.
  const busy = start.isPending && start.variables?.frame === frame;
  const bulk = (single: string, plural: string) => (selectedCount > 1 ? plural.replace('{n}', String(selectedCount)) : single);

  function onBoxesChange(changes: BoxChange[]) {
    setEdits((all) => ({ ...all, ...Object.fromEntries(changes.map((c) => [c.objectId, c.box])) }));
  }

  const skip = issue.status;
  return (
    <div className="trackfix-flagged-layout">
      <div className="panel reannotate-image-panel">
        {lead ? <div className="review-lead">{lead}</div> : null}
        <div
          className="reannotate-image-stage"
          style={{ containerType: 'size', overflow: 'hidden' }}
          onWheel={(event) => setZoom((z) => Math.min(6, Math.max(1, event.deltaY < 0 ? z * 1.2 : z / 1.2)))}
        >
          <div
            className="reannotate-image-box"
            aria-label={`Frame ${frame}`}
            role="group"
            style={{
              aspectRatio: `${width} / ${height}`,
              width: `min(100cqw, calc(100cqh * ${width / height}))`,
              transform: `scale(${zoom})`,
            }}
          >
            {MARKS[issue.status] ? (
              <span className={`frame-mark frame-mark-${issue.status}`} role="status">
                {MARKS[issue.status]}
              </span>
            ) : null}
            <FramePicture
              src={data.data?.imageUrl}
              className="issue-preview"
              alt={`Frame ${frame}`}
              dataFailed={data.isError}
              dataLoading={data.isPending}
              onRetryData={() => void queryClient.refetchQueries({ queryKey: reviewKeys.fixFrame(jobId, frame) })}
              onPending={setPicturePending}
              onFailed={setPictureFailed}
              style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
            />
            <div style={{ position: 'absolute', inset: 0, display: picturePending || pictureFailed ? 'none' : undefined }}>
              <AnnotationStage
                width={width}
                height={height}
                boxes={boxes}
                tool="select"
                onDraw={() => undefined}
                onSelect={(picked, additive) => setSelected((cur) => (additive ? [...new Set([...cur, ...picked])] : picked))}
                onGestureStart={() => undefined}
                onBoxesChange={onBoxesChange}
                onGestureEnd={() => undefined}
              />
            </div>
          </div>
          {zoom > 1 ? (
            <span className="frame-detail-chip" role="status">
              Full resolution
            </span>
          ) : null}
          <div className="reannotate-zoom-controls">
            <IconButton label="Zoom out" shortcut="−" onClick={() => setZoom((z) => Math.max(1, z / 1.2))} disabled={zoom <= 1}>
              <ZoomOut />
            </IconButton>
            <span className="reannotate-zoom-level" aria-label="Zoom level">
              {Math.round(zoom * 100)}%
            </span>
            <IconButton label="Zoom in" shortcut="+" onClick={() => setZoom((z) => Math.min(6, z * 1.2))}>
              <ZoomIn />
            </IconButton>
            <IconButton label="Reset zoom" shortcut="0" onClick={() => setZoom(1)}>
              <Maximize />
            </IconButton>
          </div>
        </div>
        <div className="reannotate-help-row">
          <p className="muted reannotate-help">Drag a wrong box into place, then re-annotate from this frame.</p>
          {busy ? (
            <span className="muted" role="status">Re-tracking from frame {frame}…</span>
          ) : reanchorActive ? (
            <span className="muted" role="status">A re-anchor is already running for this job.</span>
          ) : null}
        </div>
      </div>

      <div className="trackfix-flagged-cards">
        {stats ? (
          <div className="panel trackfix-frame-card">
            <div className="trackfix-card-title">Flagged frames</div>
            <span className="review-figures" aria-label="Flagged frames summary">
              <span>
                <b>{stats.flagged}</b> flagged
              </span>
              <span>
                <b>{stats.total}</b> frames in all
              </span>
            </span>
          </div>
        ) : null}
        <div className="panel trackfix-frame-card">
          <div className="trackfix-card-title">Frame <span className="mono">{issue.fileName}</span></div>
          <div className="issue-findings">
            {issue.errors.map((text) => (
              <span key={`e-${text}`} className="issue-chip issue-error-chip" title={text}>
                ✕ {displayIssueMessage(text)}
              </span>
            ))}
            {issue.warnings.map((text) => (
              <span key={`w-${text}`} className="issue-chip issue-warning-chip" title={text}>
                ! {displayIssueMessage(text)}
              </span>
            ))}
          </div>
          <p className="trackfix-frame-guidance">Draw a box around the object, then re-annotate from this frame.</p>
        </div>

        <div className="panel trackfix-fix-card">
          <div className="trackfix-card-title">Fix the box</div>
          <div className="trackfix-object-row">
            <select className="reannotate-object-select" aria-label="Object to re-anchor" value={objectId ?? ''} onChange={(event) => setChosenObject(Number(event.target.value))}>
              {ids.map((id) => (
                <option key={id} value={id}>
                  {nameOf(id)}
                </option>
              ))}
            </select>
          </div>
          <Button variant="primary" busy={busy} disabled={changed.length === 0 || reanchorActive} onClick={() => start.mutate({ frame, frameId: issue.frameId })}>
            Re-annotate from this frame{changed.length > 1 ? ` (${changed.length} objects)` : ''}
          </Button>
          <Button
            disabled={busy || objectId === null || !edits[objectId]}
            onClick={() =>
              setEdits((all) => {
                const rest = { ...all };
                if (objectId !== null) delete rest[objectId];
                return rest;
              })
            }
          >
            Clear box
          </Button>
        </div>

        <div className="panel trackfix-skip-card">
          <div className="trackfix-card-title">Or decide without a fix</div>
          {skip === 'ignored' ? (
            <>
              <Button disabled={acting || objectId === null} onClick={() => onSkip('mark-not-visible', objectId)}>
                {bulk('Object not visible', 'Object not visible on {n} frames')}
              </Button>
              <Button disabled={acting} onClick={() => onSkip('restore', null)}>
                {bulk('Restore frame', 'Restore {n} frames')}
              </Button>
            </>
          ) : skip === 'not_visible' ? (
            <>
              <Button disabled={acting} onClick={() => onSkip('ignore', null)}>
                {bulk('Ignore frame', 'Ignore {n} frames')}
              </Button>
              <Button disabled={acting || objectId === null} onClick={() => onSkip('restore', objectId)}>
                {bulk('Restore object', 'Restore object on {n} frames')}
              </Button>
            </>
          ) : (
            <>
              <Button disabled={acting} onClick={() => onSkip('ignore', null)}>
                {bulk('Ignore frame', 'Ignore {n} frames')}
              </Button>
              <Button disabled={acting || objectId === null} onClick={() => onSkip('mark-not-visible', objectId)}>
                {bulk('Object not visible', 'Object not visible on {n} frames')}
              </Button>
              <Button disabled={acting} onClick={() => onSkip('accept', null)}>
                {bulk('Accept frame', 'Accept {n} frames')}
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
