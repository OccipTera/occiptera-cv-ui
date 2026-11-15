import { clamp } from './geometry.ts';
import { MIN_BOX_SIZE, type Box } from './editorModel.ts';

/**
 * The keyboard maths of the box editor, kept free of React and the DOM so it can be tested with
 * plain numbers. All boxes and frames are in source-video pixels; one key press moves or resizes
 * by whole pixels, so the results are always integers.
 */

export interface FrameSize {
  width: number;
  height: number;
}

/** A box moved by (dx, dy) video pixels, kept inside the frame. A zero-sized frame is returned unchanged. */
export function moveBox(box: Box, dx: number, dy: number, frame: FrameSize): Box {
  if (!frame.width || !frame.height) return box;
  const w = box.x2 - box.x1;
  const h = box.y2 - box.y1;
  const x1 = clamp(box.x1 + dx, 0, Math.max(0, frame.width - w));
  const y1 = clamp(box.y1 + dy, 0, Math.max(0, frame.height - h));
  return { x1, y1, x2: x1 + w, y2: y1 + h };
}

/**
 * A box grown or shrunk by (dw, dh) video pixels from its bottom-right corner, kept inside the
 * frame and at least {@link MIN_BOX_SIZE} wide and tall. A zero-sized frame is returned unchanged.
 */
export function resizeBox(box: Box, dw: number, dh: number, frame: FrameSize): Box {
  if (!frame.width || !frame.height) return box;
  const w = clamp(box.x2 - box.x1 + dw, MIN_BOX_SIZE, frame.width - box.x1);
  const h = clamp(box.y2 - box.y1 + dh, MIN_BOX_SIZE, frame.height - box.y1);
  return { x1: box.x1, y1: box.y1, x2: box.x1 + w, y2: box.y1 + h };
}

/**
 * The box a keyboard draw starts with: centred on the frame, 15 % of the frame's width and height
 * (at least {@link MIN_BOX_SIZE}), and as small as the frame allows.
 */
export function defaultBox(frame: FrameSize): Box {
  if (!frame.width || !frame.height) return { x1: 0, y1: 0, x2: MIN_BOX_SIZE, y2: MIN_BOX_SIZE };
  const w = Math.max(MIN_BOX_SIZE, Math.min(0.15 * frame.width, frame.width));
  const h = Math.max(MIN_BOX_SIZE, Math.min(0.15 * frame.height, frame.height));
  const x1 = Math.max(0, Math.round((frame.width - w) / 2));
  const y1 = Math.max(0, Math.round((frame.height - h) / 2));
  return { x1, y1, x2: x1 + w, y2: y1 + h };
}

/** The announcement a screen reader gets after a keyboard move. */
export function describeMove(index: number, box: Box): string {
  return `Box ${index} moved to x ${Math.round(box.x1)}, y ${Math.round(box.y1)}`;
}

/** The announcement a screen reader gets after a keyboard resize. */
export function describeResize(index: number, box: Box): string {
  return `Box ${index} resized to ${Math.round(box.x2 - box.x1)} by ${Math.round(box.y2 - box.y1)}`;
}
