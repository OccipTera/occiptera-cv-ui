import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { contrastText } from '@/shared/lib/color.ts';
import {
  HANDLES,
  boxFromDrag,
  handlePoint,
  isDrawable,
  resizeBox,
  toSourcePoint,
  translateBox,
  type Handle,
  type Point,
} from './canvasMath.ts';
import type { Box } from './editorModel.ts';
import type { Tool } from './editorStore.ts';
import styles from './AnnotationStage.module.css';

export interface StageBox {
  /** Stable React key: `objectId:frame`. */
  key: string;
  objectId: number;
  frame: number;
  box: Box;
  color: string;
  label: string;
  selected: boolean;
}

export interface BoxChange {
  objectId: number;
  frame: number;
  box: Box;
}

interface Props {
  /** The video's size in pixels: boxes and pointer positions are all in this space. */
  width: number;
  height: number;
  boxes: StageBox[];
  tool: Tool;
  onDraw: (box: Box) => void;
  onSelect: (ids: number[], additive: boolean) => void;
  onGestureStart: () => void;
  onBoxesChange: (changes: BoxChange[]) => void;
  onGestureEnd: () => void;
}

type Gesture =
  | { kind: 'draw'; start: Point; current: Point }
  | { kind: 'move'; start: Point; originals: StageBox[] }
  | { kind: 'resize'; handle: Handle; original: StageBox };

/**
 * The boxes over the video, as SVG in source-pixel space. Boxes are keyed React elements, so a
 * change redraws only the boxes that changed (the old canvas destroyed and rebuilt every box on
 * every video frame). While drawing, existing boxes ignore the pointer, so a new box can be drawn
 * on top of an old one.
 */
export function AnnotationStage({
  width,
  height,
  boxes,
  tool,
  onDraw,
  onSelect,
  onGestureStart,
  onBoxesChange,
  onGestureEnd,
}: Props) {
  const svg = useRef<SVGSVGElement>(null);
  const [gesture, setGesture] = useState<Gesture | null>(null);
  const bounds = { width, height };

  function sourcePoint(event: ReactPointerEvent): Point {
    const rect = svg.current?.getBoundingClientRect() ?? { left: 0, top: 0, width, height };
    return toSourcePoint({ x: event.clientX, y: event.clientY }, rect, bounds);
  }

  /** Source pixels per screen pixel, so handles and strokes keep a constant on-screen size. */
  const [u, setU] = useState(1);
  useEffect(() => {
    const element = svg.current;
    if (!element) return;
    const measure = () => {
      const rect = element.getBoundingClientRect();
      setU(rect.width > 0 ? width / rect.width : 1);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [width]);

  function capture(event: ReactPointerEvent) {
    svg.current?.setPointerCapture?.(event.pointerId);
  }

  function onBackgroundDown(event: ReactPointerEvent) {
    capture(event);
    const point = sourcePoint(event);
    if (tool === 'draw') {
      setGesture({ kind: 'draw', start: point, current: point });
    } else if (!event.ctrlKey && !event.metaKey) {
      onSelect([], false);
    }
  }

  function onBoxDown(event: ReactPointerEvent, entry: StageBox) {
    if (tool === 'draw') return; // drawing wins over what is underneath
    event.stopPropagation();
    capture(event);
    if (event.ctrlKey || event.metaKey || event.shiftKey) {
      onSelect([entry.objectId], true); // Ctrl/Shift+click toggles it in the selection
      return;
    }
    // Pressing a box that is already selected keeps the whole group, so it moves together.
    if (!entry.selected) onSelect([entry.objectId], false);
    const moving = entry.selected ? boxes.filter((b) => b.selected) : [entry];
    onGestureStart();
    setGesture({ kind: 'move', start: sourcePoint(event), originals: moving });
  }

  function onHandleDown(event: ReactPointerEvent, entry: StageBox, handle: Handle) {
    event.stopPropagation();
    capture(event);
    onGestureStart();
    setGesture({ kind: 'resize', handle, original: entry });
  }

  function onMove(event: ReactPointerEvent) {
    if (!gesture) return;
    const point = sourcePoint(event);
    if (gesture.kind === 'draw') {
      setGesture({ ...gesture, current: point });
    } else if (gesture.kind === 'move') {
      const dx = point.x - gesture.start.x;
      const dy = point.y - gesture.start.y;
      onBoxesChange(
        gesture.originals.map((o) => ({ objectId: o.objectId, frame: o.frame, box: translateBox(o.box, dx, dy, bounds) })),
      );
    } else {
      const { original } = gesture;
      onBoxesChange([
        { objectId: original.objectId, frame: original.frame, box: resizeBox(original.box, gesture.handle, point, bounds) },
      ]);
    }
  }

  function onUp() {
    if (!gesture) return;
    if (gesture.kind === 'draw') {
      const box = boxFromDrag(gesture.start, gesture.current, bounds);
      if (isDrawable(box)) onDraw(box);
    } else {
      onGestureEnd();
    }
    setGesture(null);
  }

  const selectedAlone = boxes.filter((b) => b.selected);
  const handleOwner = selectedAlone.length === 1 && tool === 'select' ? selectedAlone[0]! : null;
  const preview = gesture?.kind === 'draw' ? boxFromDrag(gesture.start, gesture.current, bounds) : null;

  return (
    <svg
      ref={svg}
      className={`${styles.stage} ${tool === 'draw' ? styles.drawing : ''}`}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      role="group"
      aria-label="Boxes on the current frame"
      onPointerDown={onBackgroundDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
    >
      {boxes.map((entry) => (
        <g key={entry.key} className={entry.selected ? styles.selected : undefined}>
          <rect
            role="img"
            aria-label={`${entry.label} box`}
            data-object-id={entry.objectId}
            data-selected={entry.selected}
            className={styles.box}
            x={entry.box.x1}
            y={entry.box.y1}
            width={entry.box.x2 - entry.box.x1}
            height={entry.box.y2 - entry.box.y1}
            stroke={entry.color}
            fill={entry.color}
            fillOpacity={entry.selected ? 0.22 : 0.1}
            strokeWidth={(entry.selected ? 3 : 2) * u}
            pointerEvents={tool === 'draw' ? 'none' : 'all'}
            onPointerDown={(event) => onBoxDown(event, entry)}
          />
          <g transform={`translate(${entry.box.x1} ${Math.max(0, entry.box.y1 - 18 * u)})`} pointerEvents="none">
            <rect width={(entry.label.length * 7 + 10) * u} height={16 * u} fill={entry.color} rx={3 * u} />
            <text x={5 * u} y={12 * u} fontSize={12 * u} fill={contrastText(entry.color)}>
              {entry.label}
            </text>
          </g>
        </g>
      ))}

      {handleOwner
        ? HANDLES.map((handle) => {
            const p = handlePoint(handleOwner.box, handle);
            const size = 9 * u;
            return (
              <rect
                key={handle}
                role="presentation"
                data-handle={handle}
                className={styles.handle}
                x={p.x - size / 2}
                y={p.y - size / 2}
                width={size}
                height={size}
                onPointerDown={(event) => onHandleDown(event, handleOwner, handle)}
              />
            );
          })
        : null}

      {preview ? (
        <rect
          data-testid="draw-preview"
          className={styles.preview}
          x={preview.x1}
          y={preview.y1}
          width={preview.x2 - preview.x1}
          height={preview.y2 - preview.y1}
          strokeWidth={2 * u}
        />
      ) : null}
    </svg>
  );
}
