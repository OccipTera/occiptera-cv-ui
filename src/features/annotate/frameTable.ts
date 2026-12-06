/**
 * The frame table: the time of every frame of a video (design 74). Frame `n` is the n-th decoded frame in presentation order,
 * the same index tracking and export use. The server's format is `cvf_core.domain.frame_table`.
 *
 * The browser's timeline can be shifted against the table's, so the table carries an `offset` (browser time minus table
 * time), found from the first frame the browser presents. Every time taken in or given out here is the browser's.
 */

import { z } from 'zod';

/** Chrome reports media times in whole microseconds. */
const TOLERANCE = 1e-6;
/** Four hours at 240 fps; a larger table is not one this app can have been sent. */
const MAX_FRAMES = 3_500_000;

const positiveInt = z.number().int().positive();
const tableSchema = z.object({
  v: z.literal(1),
  timescale: positiveInt,
  firstPts: z.number().int(),
  count: positiveInt.max(MAX_FRAMES),
  runs: z.array(z.tuple([positiveInt, positiveInt])).min(1),
  /** The frames a decoder can start from, in order. */
  keyframes: z.array(z.number().int().nonnegative()).optional(),
});

export class FrameTable {
  private readonly times: Float64Array;
  private readonly lastDuration: number;
  private readonly offset: number;
  private readonly keyframes: readonly number[];

  constructor(times: Float64Array, lastDuration: number, offset = 0, keyframes: readonly number[] = []) {
    this.keyframes = keyframes;
    this.times = times;
    this.lastDuration = lastDuration;
    this.offset = offset;
  }

  get count(): number {
    return this.times.length;
  }

  /** The same table lined up with the browser, from the media time it reports for frame 0. */
  calibrate(firstPresentedMediaTime: number): FrameTable {
    return new FrameTable(this.times, this.lastDuration, firstPresentedMediaTime - this.times[0]!, this.keyframes);
  }

  /** The first keyframe later than frame `n`, if the table knows one. */
  keyframeAfter(frame: number): number | undefined {
    return this.keyframes.find((key) => key > frame);
  }

  clamp(frame: number): number {
    return Math.min(this.count - 1, Math.max(0, Math.round(frame)));
  }

  /** The frame on screen at this media time: the last one that starts at or before it. */
  frameAt(mediaTime: number): number {
    const wanted = mediaTime - this.offset + TOLERANCE;
    let low = 0;
    let high = this.count - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (this.times[middle]! <= wanted) low = middle;
      else high = middle - 1;
    }
    return low;
  }

  /** When frame `n` starts. */
  timeOf(frame: number): number {
    return this.times[this.clamp(frame)]! + this.offset;
  }

  /** Where to seek to show frame `n`: half way through it, so a little jitter cannot land on a neighbour. */
  seekTimeFor(frame: number): number {
    const n = this.clamp(frame);
    const start = this.times[n]!;
    const half = n + 1 < this.count ? (this.times[n + 1]! - start) / 2 : this.lastDuration / 2;
    return start + half + this.offset;
  }
}

/** Read the server's JSON. Throws when it is not a table this app understands. */
export function parseFrameTable(data: unknown): FrameTable {
  const { timescale, firstPts, count, runs, keyframes } = tableSchema.parse(data);
  const times = new Float64Array(count);
  let frame = 0;
  let tick = firstPts;
  let last = 0;
  for (const [length, delta] of runs) {
    if (frame + length > count) throw new Error('The frame table has more frames than it says.');
    for (let i = 0; i < length; i += 1) {
      times[frame] = tick / timescale;
      frame += 1;
      tick += delta;
    }
    last = delta;
  }
  if (frame !== count) throw new Error('The frame table has fewer frames than it says.');
  return new FrameTable(times, last / timescale, 0, keyframes);
}
