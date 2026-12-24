/**
 * Pure coordinate-geometry helpers for the annotation canvas.
 *
 * These functions hold the coordinate contract: everything the user draws is
 * converted from on-screen (stage) space into source-video pixel coordinates
 * before it is ever sent to SAM 2. They are kept dependency-free (no DOM, no
 * store, no Konva) so the contract can be unit-tested directly.
 */

export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

/**
 * Zero-based frame index for a media time, for the per-frame box bucketing
 * contract: callers read as "the frame at this time" rather than a generic conversion.
 */
export function frameAtTime(time: number, fps: number): number {
  if (!Number.isFinite(time) || !Number.isFinite(fps) || fps <= 0) return 0;
  // Floor, not round: a seek to frame f aims half a frame past its start (so the browser lands on f, not f - 1),
  // and rounding f + 0.5 would call that frame f + 1. The small allowance absorbs floating point error on exact frame times.
  return Math.max(0, Math.floor(time * fps + 0.01));
}

/**
 * Convert a zero-based frame index into a video timestamp (seconds) at a given
 * frame rate. Non-positive frame rates yield 0 so a missing fps can never
 * produce a negative/NaN seek target.
 */
export function frameToTime(frameIndex: number, fps: number): number {
  if (!Number.isFinite(fps) || fps <= 0) return 0;
  return Math.max(0, frameIndex) / fps;
}
