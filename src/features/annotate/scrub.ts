/**
 * Timeline previews: while you hover or drag the video timeline, a small picture of that moment shows above it. The media
 * worker cuts one sprite (a grid of pictures, spread evenly over the video) when it checks an upload; this is the maths
 * that picks the right picture. Older videos have no sprite and simply show no preview.
 */

export interface ScrubLayout {
  cols: number;
  rows: number;
  count: number;
  tileWidth: number;
  tileHeight: number;
  intervalSeconds: number;
}

const positive = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;

/** The sprite layout from the workspace's `video.scrub`, or null when it is absent or not usable. */
export function parseScrub(video: unknown): ScrubLayout | null {
  const raw = (video as { scrub?: Record<string, unknown> } | null | undefined)?.scrub;
  if (!raw || typeof raw !== 'object') return null;
  const { cols, rows, count, tileWidth, tileHeight, intervalSeconds } = raw;
  if (![cols, rows, count, tileWidth, tileHeight, intervalSeconds].every(positive)) return null;
  const layout = { cols, rows, count, tileWidth, tileHeight, intervalSeconds } as ScrubLayout;
  // The picture must be able to hold every tile the layout promises.
  return layout.cols * layout.rows >= layout.count ? layout : null;
}

/** Which picture covers this moment, and where it sits in the sprite (pixels from the top-left corner). */
export function tileAt(layout: ScrubLayout, seconds: number): { index: number; x: number; y: number } {
  const wanted = Math.floor(Math.max(0, seconds) / layout.intervalSeconds);
  const index = Math.min(layout.count - 1, wanted);
  return { index, x: (index % layout.cols) * layout.tileWidth, y: Math.floor(index / layout.cols) * layout.tileHeight };
}

/** The moment under the pointer: its position along the timeline as a share of the video's length. */
export function secondsAtPointer(clientX: number, box: { left: number; width: number }, duration: number): number {
  if (!(box.width > 0) || !(duration > 0)) return 0;
  const share = Math.min(1, Math.max(0, (clientX - box.left) / box.width));
  return share * duration;
}

/** Where the preview's left edge goes so it follows the pointer but never leaves the timeline. */
export function previewLeft(clientX: number, box: { left: number; width: number }, tileWidth: number): number {
  const centred = clientX - box.left - tileWidth / 2;
  return Math.min(Math.max(0, centred), Math.max(0, box.width - tileWidth));
}
