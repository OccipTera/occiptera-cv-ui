import { clamp } from './geometry.ts';
import { MIN_BOX_SIZE, normalizeBox, type Box } from './editorModel.ts';

/**
 * The pointer maths of the box editor, kept free of the DOM so it can be tested with plain
 * numbers. All points and boxes are in source-video pixels.
 */

export interface Point {
  x: number;
  y: number;
}

export interface Bounds {
  width: number;
  height: number;
}

export type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
export const HANDLES: readonly Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

/** Where each handle sits on a box (corners and edge middles). */
export function handlePoint(box: Box, handle: Handle): Point {
  const cx = (box.x1 + box.x2) / 2;
  const cy = (box.y1 + box.y2) / 2;
  const x = handle.includes('w') ? box.x1 : handle.includes('e') ? box.x2 : cx;
  const y = handle.includes('n') ? box.y1 : handle.includes('s') ? box.y2 : cy;
  return { x, y };
}

export function clampPoint(point: Point, bounds: Bounds): Point {
  return { x: clamp(point.x, 0, bounds.width), y: clamp(point.y, 0, bounds.height) };
}

/** The box a drag from `start` to `end` draws, kept inside the video. */
export function boxFromDrag(start: Point, end: Point, bounds: Bounds): Box {
  const a = clampPoint(start, bounds);
  const b = clampPoint(end, bounds);
  return normalizeBox({ x1: a.x, y1: a.y, x2: b.x, y2: b.y });
}

/** A drag too small to be a box is a click, not a drawing. */
export function isDrawable(box: Box): boolean {
  return box.x2 - box.x1 >= MIN_BOX_SIZE * 2 && box.y2 - box.y1 >= MIN_BOX_SIZE * 2;
}

/**
 * Drag one handle to `point`. The edges the handle controls follow the pointer; the opposite
 * edges stay put. The result stays inside the video and keeps a minimum size, and dragging a
 * handle past the opposite side flips the box instead of inverting it.
 */
export function resizeBox(box: Box, handle: Handle, point: Point, bounds: Bounds): Box {
  const p = clampPoint(point, bounds);
  let { x1, y1, x2, y2 } = box;
  if (handle.includes('w')) x1 = p.x;
  if (handle.includes('e')) x2 = p.x;
  if (handle.includes('n')) y1 = p.y;
  if (handle.includes('s')) y2 = p.y;
  const next = normalizeBox({ x1, y1, x2, y2 });
  if (next.x2 - next.x1 < MIN_BOX_SIZE) {
    if (handle.includes('w')) next.x1 = Math.min(next.x1, next.x2 - MIN_BOX_SIZE);
    else next.x2 = Math.max(next.x2, next.x1 + MIN_BOX_SIZE);
  }
  if (next.y2 - next.y1 < MIN_BOX_SIZE) {
    if (handle.includes('n')) next.y1 = Math.min(next.y1, next.y2 - MIN_BOX_SIZE);
    else next.y2 = Math.max(next.y2, next.y1 + MIN_BOX_SIZE);
  }
  return next;
}

/** The same box moved by (dx, dy), kept inside the video. */
export function translateBox(box: Box, dx: number, dy: number, bounds: Bounds): Box {
  const w = box.x2 - box.x1;
  const h = box.y2 - box.y1;
  const x1 = clamp(box.x1 + dx, 0, Math.max(0, bounds.width - w));
  const y1 = clamp(box.y1 + dy, 0, Math.max(0, bounds.height - h));
  return { x1, y1, x2: x1 + w, y2: y1 + h };
}

export function pointInBox(point: Point, box: Box): boolean {
  return point.x >= box.x1 && point.x <= box.x2 && point.y >= box.y1 && point.y <= box.y2;
}

/** The topmost (last) box under `point`, or null. Later entries are drawn on top. */
export function hitBox<T extends { box: Box }>(entries: readonly T[], point: Point): T | null {
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    if (pointInBox(point, entries[i]!.box)) return entries[i]!;
  }
  return null;
}

/** Convert a pointer position on the on-screen overlay to source-video pixels. */
export function toSourcePoint(
  client: Point,
  rect: { left: number; top: number; width: number; height: number },
  source: Bounds,
): Point {
  if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 };
  return {
    x: ((client.x - rect.left) * source.width) / rect.width,
    y: ((client.y - rect.top) * source.height) / rect.height,
  };
}
