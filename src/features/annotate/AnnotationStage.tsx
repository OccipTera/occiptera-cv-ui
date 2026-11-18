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
import { defaultBox, describeMove, describeResize, moveBox, resizeBox as resizeBoxByKeys } from './keyboardBoxes.ts';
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
 *
 * The stage and every box are keyboard-operable (the pointer keeps working exactly as before):
 * Tab reaches the stage, `[` and `]` move between boxes, the arrow keys move a selected box by one
 * video pixel (Shift: ten), Alt+arrow resizes it from the bottom-right, and Enter in the draw tool
 * creates a box in the middle of the frame. Each key press is one change through the same
 * onBoxesChange path a drag uses, so undo, autosave and the dirty check work unchanged.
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
  const boxRefs = useRef<Array<SVGRectElement | null>>([]);
  const [gesture, setGesture] = useState<Gesture | null>(null);
  const [focusIndex, setFocusIndex] = useState(0);
  const [announcement, setAnnouncement] = useState('');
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

  // -- keyboard ---------------------------------------------------------------------------

  /** The box the arrow keys act on: the focused one, else the selected one, else the first. */
  function targetIndex(): number {
    if (document.activeElement instanceof SVGRectElement) {
      const index = boxes.findIndex((_, i) => boxRefs.current[i] === document.activeElement);
      if (index >= 0) return index;
    }
    const selected = boxes.findIndex((b) => b.selected);
    if (selected >= 0) return selected;
    return Math.min(focusIndex, Math.max(0, boxes.length - 1));
  }

  function focusBox(index: number) {
    const clamped = ((index % boxes.length) + boxes.length) % boxes.length;
    setFocusIndex(clamped);
    boxRefs.current[clamped]?.focus();
  }

  /** One key press is one change through the same path a drag uses, so undo and autosave work. */
  function changeBox(index: number, box: Box) {
    const entry = boxes[index];
    if (!entry) return;
    onGestureStart();
    onBoxesChange([{ objectId: entry.objectId, frame: entry.frame, box }]);
    onGestureEnd();
  }

  function onBoxKeyDown(event: KeyboardEvent, index: number): boolean {
    if (event.key === 'Enter' || event.key === ' ') {
      onSelect([boxes[index]!.objectId], false);
      return true;
    }
    return onStageKeyDown(event, index);
  }

  function onStageKeyDown(event: KeyboardEvent, index?: number): boolean {
    if (boxes.length === 0) return false;
    const isArrow = event.key.startsWith('Arrow');
    // The arrow keys belong to a box only while the box itself has keyboard focus (reached with Tab or [ and ]). With the stage
    // (or anything else) focused they pass through to the page, which steps frames with them: clicking the video must not
    // stop the arrow keys from stepping.
    if (isArrow && index === undefined) return false;
    const target = index ?? targetIndex();
    const entry = boxes[target];
    if (!entry) return false;
    const step = event.shiftKey ? 10 : 1;
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowRight':
      case 'ArrowUp':
      case 'ArrowDown': {
        if (tool === 'draw') return false; // the page's shortcuts own the arrows while drawing
        const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
        const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0;
        if (event.altKey) {
          const box = resizeBoxByKeys(entry.box, dx, dy, bounds);
          if (box !== entry.box) {
            changeBox(target, box);
            setAnnouncement(describeResize(target + 1, box));
          }
        } else {
          const box = moveBox(entry.box, dx, dy, bounds);
          if (box !== entry.box) {
            changeBox(target, box);
            setAnnouncement(describeMove(target + 1, box));
          }
        }
        return true;
      }
      case '[':
      case ']': {
        focusBox(target + (event.key === '[' ? -1 : 1));
        return true;
      }
      case 'Enter': {
        if (tool === 'draw') {
          onDraw(defaultBox(bounds));
          return true;
        }
        return false;
      }
      default:
        return false;
    }
  }

  /**
   * The keys are handled with a native capture listener on the stage, not with React's onKeyDown:
   * the page's shortcuts listen natively on an ancestor, and React dispatches synthetic events at
   * the root, so a synthetic stopPropagation would let the arrow keys reach the page's frame
   * stepping too. In the capture phase the stage can still stop the native event.
   */
  const keyHandlers = useRef({ onBoxKeyDown, onStageKeyDown });
  useEffect(() => {
    keyHandlers.current = { onBoxKeyDown, onStageKeyDown };
  });
  useEffect(() => {
    const element = svg.current;
    if (!element) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as Element | null;
      const index = target instanceof SVGRectElement ? boxRefs.current.findIndex((node) => node === target) : undefined;
      const { onBoxKeyDown, onStageKeyDown } = keyHandlers.current;
      const handled = index !== undefined ? onBoxKeyDown(event, index) : onStageKeyDown(event);
      if (handled) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    element.addEventListener('keydown', onKeyDown, true);
    return () => element.removeEventListener('keydown', onKeyDown, true);
  }, []);

  const selectedAlone = boxes.filter((b) => b.selected);
  const handleOwner = selectedAlone.length === 1 && tool === 'select' ? selectedAlone[0]! : null;
  const preview = gesture?.kind === 'draw' ? boxFromDrag(gesture.start, gesture.current, bounds) : null;
  const tabIndexFor = (index: number) => (index === Math.min(focusIndex, Math.max(0, boxes.length - 1)) ? 0 : -1);

  return (
    <svg
      ref={svg}
      className={`${styles.stage} ${tool === 'draw' ? styles.drawing : ''}`}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      role="group"
      tabIndex={0}
      aria-label="Boxes on the current frame"
      aria-describedby="stage-keyboard-help"
      // A mouse click draws or selects but does not move keyboard focus onto the stage (the browser would draw its focus ring around the
      // whole picture); Tab still reaches it.
      onMouseDown={(event) => event.preventDefault()}
      onPointerDown={onBackgroundDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
    >
      {boxes.map((entry, index) => (
        <g key={entry.key} className={entry.selected ? styles.selected : undefined}>
          <rect
            role="button"
            aria-label={`${entry.label} box`}
            aria-pressed={entry.selected}
            tabIndex={tool === 'draw' ? -1 : tabIndexFor(index)}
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
            ref={(node) => {
              boxRefs.current[index] = node;
            }}
            onFocus={() => setFocusIndex(index)}
            // A mouse click selects the box but does not move keyboard focus onto it, so a pointer user's arrow keys keep stepping frames.
            onMouseDown={(event) => event.preventDefault()}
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

      <foreignObject x={0} y={0} width={1} height={1} style={{ overflow: 'hidden' }}>
        <div role="status" data-testid="stage-announcement" className={styles.announcement}>
          {announcement}
        </div>
      </foreignObject>
      <desc id="stage-keyboard-help">
        [ and ] move between boxes; the arrow keys move a selected box by one pixel, Shift for ten, Alt plus an arrow resizes it from the bottom-right, and Enter draws a box in the middle of the frame.
      </desc>
    </svg>
  );
}
