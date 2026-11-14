import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { AnnotationStage, type BoxChange, type StageBox } from '@/features/annotate/AnnotationStage.tsx';
import { useEditor } from '@/features/annotate/EditorProvider.tsx';
import { jobKeys } from '@/features/jobs/queries.ts';
import { Button } from '@/shared/ui/Button.tsx';
import { pollUntil } from '@/shared/lib/poll.ts';
import { toast } from '@/shared/ui/toast.ts';
import type { Box } from '@/features/annotate/editorModel.ts';
import { qualityKeys, type Issue } from './issues.ts';
import styles from './FrameEditor.module.css';

interface ServerBox {
  objectId: number;
  bbox: [number, number, number, number];
}

const TERMINAL = new Set(['COMPLETED', 'FAILED', 'CANCELLED']);
export const operationPolling = { ms: 1500 };

function toBox(b: ServerBox): Box {
  return { x1: b.bbox[0], y1: b.bbox[1], x2: b.bbox[0] + b.bbox[2], y2: b.bbox[1] + b.bbox[3] };
}

const same = (a: Box, b: Box) => a.x1 === b.x1 && a.y1 === b.y1 && a.x2 === b.x2 && a.y2 === b.y2;

interface Props {
  jobId: string;
  issue: Issue;
  frame: number;
  /** The video's size in pixels (the space boxes are in). */
  width: number;
  height: number;
}

/**
 * Look at one flagged frame, correct the boxes that are wrong, and re-anchor those objects from
 * this frame: the model tracks them again from here on. All the corrected objects go in one
 * request (the old screen sent one request per object, one after another).
 */
export function FrameEditor({ jobId, issue, frame, width, height }: Props) {
  const api = useApi();
  const queryClient = useQueryClient();
  const objects = useEditor((s) => s.objects);
  const classes = useEditor((s) => s.classes);
  const [edits, setEdits] = useState<Record<number, Box>>({});
  const [selected, setSelected] = useState<number[]>([]);

  const data = useQuery({
    queryKey: ['review-frame', jobId, frame],
    queryFn: async ({ signal }) =>
      (await api.GET('/api/v1/jobs/{job_id}/review/frames/{frame_index}', { params: { path: { job_id: jobId, frame_index: frame } }, signal })).data!,
  });

  const originals = new Map<number, Box>(((data.data?.boxes ?? []) as unknown as ServerBox[]).map((b) => [b.objectId, toBox(b)]));
  const current = (id: number): Box => edits[id] ?? originals.get(id)!;
  const changed = [...originals.keys()].filter((id) => edits[id] && !same(edits[id]!, originals.get(id)!));

  const boxes: StageBox[] = [...originals.keys()].map((id) => {
    const klass = classes.find((c) => Number(c.id) === objects[id]?.classId);
    return {
      key: `${id}:${frame}`,
      objectId: id,
      frame,
      box: current(id),
      color: klass?.color ?? '#2563eb',
      label: klass?.name ?? `Object ${id}`,
      selected: selected.includes(id),
    };
  });

  const leaving = useRef(new AbortController());
  useEffect(() => {
    const controller = leaving.current;
    return () => controller.abort();
  }, []);

  // Start the re-anchor and follow it until it ends.
  const start = useMutation({
    mutationFn: async () => {
      const { data: operation } = await api.POST('/api/v1/jobs/{job_id}/reanchors', {
        params: { path: { job_id: jobId } },
        body: { items: changed.map((id) => ({ objectId: id, startFrame: frame, bbox: current(id) })) },
      });
      return pollUntil(
        async () =>
          (await api.GET('/api/v1/jobs/{job_id}/reanchors/{operation_id}', { params: { path: { job_id: jobId, operation_id: operation!.operationId } } })).data!,
        (op) => TERMINAL.has(op.status.toUpperCase()),
        { intervalMs: operationPolling.ms, signal: leaving.current.signal },
      );
    },
    onSuccess: (op) => {
      // The masks changed on the server, so everything derived from them is stale.
      setEdits({});
      void queryClient.invalidateQueries({ queryKey: ['review-frame', jobId] });
      void queryClient.invalidateQueries({ queryKey: qualityKeys.all(jobId) });
      void queryClient.invalidateQueries({ queryKey: jobKeys.workspace(jobId) });
      if (op.status.toUpperCase() === 'COMPLETED') toast.success('Re-anchored. Run the quality check again to see the effect.', `reanchor-${op.operationId}`);
      else toast.error('The re-anchor did not finish. Try again.', `reanchor-failed-${op.operationId}`);
    },
  });
  const busy = start.isPending;

  function onBoxesChange(changes: BoxChange[]) {
    setEdits((all) => ({ ...all, ...Object.fromEntries(changes.map((c) => [c.objectId, c.box])) }));
  }

  return (
    <section className={styles.editor} aria-label={`Frame ${frame}`}>
      <div className={styles.picture} style={{ aspectRatio: `${width} / ${height}` }}>
        {data.data?.imageUrl ? (
          <img src={data.data.imageUrl} alt={`Frame ${frame}`} onError={() => void data.refetch()} />
        ) : (
          <span className={styles.loading}>{data.isError ? 'This frame could not be loaded.' : 'Loading frame…'}</span>
        )}
        <AnnotationStage
          width={width}
          height={height}
          boxes={boxes}
          tool="select"
          onDraw={() => undefined}
          onSelect={(ids, additive) => setSelected((cur) => (additive ? [...new Set([...cur, ...ids])] : ids))}
          onGestureStart={() => undefined}
          onBoxesChange={onBoxesChange}
          onGestureEnd={() => undefined}
        />
      </div>

      <div className={styles.side}>
        <h3>What was found</h3>
        <ul>
          {issue.errors.map((text) => (
            <li key={`e-${text}`}>{text}</li>
          ))}
          {issue.warnings.map((text) => (
            <li key={`w-${text}`} className={styles.warning}>
              {text}
            </li>
          ))}
        </ul>
        <p className={styles.hint}>Drag a wrong box into place, then re-anchor it from this frame.</p>
        <div className={styles.actions}>
          <Button variant="primary" busy={busy} disabled={changed.length === 0} onClick={() => start.mutate()}>
            Re-anchor {changed.length} object{changed.length === 1 ? '' : 's'}
          </Button>
          <Button disabled={changed.length === 0 || busy} onClick={() => setEdits({})}>
            Reset boxes
          </Button>
        </div>
        {busy ? <p role="status">Re-tracking from frame {frame}…</p> : null}
      </div>
    </section>
  );
}
