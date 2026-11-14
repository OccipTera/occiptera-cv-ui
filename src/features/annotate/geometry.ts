/**
 * Pure coordinate-geometry helpers for the annotation canvas.
 *
 * These functions hold the coordinate contract: everything the user draws is
 * converted from on-screen (stage) space into source-video pixel coordinates
 * before it is ever sent to SAM 2. They are kept dependency-free (no DOM, no
 * store, no Konva) so the contract can be unit-tested directly.
 */

export interface SourceBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface FitResult {
  scale: number;
  x: number;
  y: number;
}

export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

/**
 * Convert a video timestamp (seconds) into a zero-based frame index at a
 * given frame rate. Non-finite times and non-positive frame rates yield 0
 * rather than NaN so a missing value can never corrupt a start frame.
 */
export function timeToFrame(timeSeconds: number, fps: number): number {
  if (!Number.isFinite(timeSeconds) || !Number.isFinite(fps) || fps <= 0) return 0;
  return Math.max(0, Math.round(timeSeconds * fps));
}

/**
 * Zero-based frame index for a media time. Same math as {@link timeToFrame};
 * exposed under this name for the per-frame box bucketing contract so callers
 * read as "the frame at this time" rather than a generic conversion.
 */
export function frameAtTime(time: number, fps: number): number {
  if (!Number.isFinite(time) || !Number.isFinite(fps) || fps <= 0) return 0;
  // Floor, not round: a seek to frame f aims half a frame past its start (so the browser lands on f, not f - 1),
  // and rounding f + 0.5 would call that frame f + 1. The small allowance absorbs floating point error on exact frame times.
  return Math.max(0, Math.floor(time * fps + 0.01));
}

/**
 * Canonical per-frame bucket key for a media time at a given frame rate.
 * Boxes drawn while the playhead is at `time` are stored under this key, so
 * each frame owns only the boxes drawn on it.
 */
export function frameKeyForTime(time: number, fps: number): string {
  return `frame_${frameAtTime(time, fps)}`;
}

/** Canonical per-frame bucket key for a zero-based frame index. */
export function frameKeyForIndex(frameIndex: number): string {
  return `frame_${Math.max(0, Math.round(frameIndex))}`;
}

/** True when a bucket key is a per-frame key produced by {@link frameKeyForIndex}. */
export function isFrameBucketKey(key: string): boolean {
  return key.startsWith('frame_');
}

/**
 * Convert a zero-based frame index into a video timestamp (seconds) at a given
 * frame rate. The inverse of {@link timeToFrame}. Non-positive frame rates
 * yield 0 so a missing fps can never produce a negative/NaN seek target.
 */
export function frameToTime(frameIndex: number, fps: number): number {
  if (!Number.isFinite(fps) || fps <= 0) return 0;
  return Math.max(0, frameIndex) / fps;
}

/** GAP visibility rule used by the worker for propagating masks after a seed. */
export function objectVisibleAtFrame(frameIndex: number, startFrame: number): boolean {
  return frameIndex >= startFrame;
}

/** True only on the frame where an object's seed box was drawn. */
export function objectSeededAtFrame(frameIndex: number, startFrame: number): boolean {
  return frameIndex === startFrame;
}

/**
 * Letterbox an image/video into a stage: uniform scale that fits both
 * dimensions, centered. Mirrors the math previously inlined in
 * `AnnotationCanvas.fitToContainer`.
 */
export function computeFitToContainer(
  stageWidth: number,
  stageHeight: number,
  imageWidth: number,
  imageHeight: number,
): FitResult {
  const scale = Math.min(stageWidth / imageWidth, stageHeight / imageHeight);
  return {
    scale,
    x: (stageWidth - imageWidth * scale) / 2,
    y: (stageHeight - imageHeight * scale) / 2,
  };
}

/**
 * Invert a stage transform (scale + position) to recover the source-video
 * pixel coordinate under a screen pointer. Mirrors the math previously
 * inlined in `AnnotationCanvas.getSourcePointerPosition`.
 */
export function sourcePointFromStage(
  pointer: { x: number; y: number },
  stageX: number,
  stageY: number,
  scaleX: number,
  scaleY: number,
): { x: number; y: number } {
  const sx = scaleX || 1;
  const sy = scaleY || 1;
  return {
    x: (pointer.x - stageX) / sx,
    y: (pointer.y - stageY) / sy,
  };
}

/**
 * Map a screen-space pointer (relative to an element's bounding rect) into the
 * element's natural pixel space. Used by the re-annotate overlay, which draws
 * at the image's natural resolution. Mirrors the math previously inlined in
 * `ReannotateView.canvasPoint`.
 */
export function naturalPointFromScreen(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number },
  naturalWidth: number,
  naturalHeight: number,
): { x: number; y: number } {
  return {
    x: (clientX - rect.left) * (naturalWidth / rect.width),
    y: (clientY - rect.top) * (naturalHeight / rect.height),
  };
}

/**
 * Convert a stage-space box (top-left + size) into clamped source-video pixel
 * bounds. When the source dimensions are unknown (0), the box's own extent is
 * used as the clamp bound so a box drawn before metadata loads is preserved.
 * Mirrors the math previously inlined in `AnnotationCanvas.toSourceBox`.
 */
export function toSourceBox(
  box: { x: number; y: number; width: number; height: number },
  videoWidth: number,
  videoHeight: number,
): SourceBox {
  const rawX2 = box.x + box.width;
  const rawY2 = box.y + box.height;
  const maxX = videoWidth || Math.max(box.x, rawX2, 1);
  const maxY = videoHeight || Math.max(box.y, rawY2, 1);

  return {
    x1: clamp(Math.min(box.x, rawX2), 0, maxX),
    y1: clamp(Math.min(box.y, rawY2), 0, maxY),
    x2: clamp(Math.max(box.x, rawX2), 0, maxX),
    y2: clamp(Math.max(box.y, rawY2), 0, maxY),
  };
}
