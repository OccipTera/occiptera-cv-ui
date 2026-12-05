import { describe, expect, it } from 'vitest';
import { parseFrameTable } from './frameTable.ts';

/**
 * 200 runs shaped like the owner's long recordings (design 74): 4K60 with durations jittering around 1500 ticks of 1/90000 s
 * and the odd stall. Made up from a fixed seed, not cut from a real file.
 */
function jittered(runs: number, firstPts: number) {
  let seed = 74;
  const next = () => (seed = (seed * 48271) % 2147483647);
  const list: Array<[number, number]> = [];
  for (let i = 0; i < runs; i += 1) list.push([1 + (next() % 40), i % 50 === 49 ? 45000 : 1380 + (next() % 240)]);
  return { v: 1, timescale: 90000, firstPts, count: list.reduce((sum, [n]) => sum + n, 0), runs: list, keyframes: [0], rotation: 0 };
}

describe('the frame table', () => {
  it.each([0, 6000, -3000])('finds every frame again from the time it seeks to (first frame at %i ticks)', (firstPts) => {
    const table = parseFrameTable(jittered(200, firstPts));
    for (let n = 0; n < table.count; n += 1) {
      expect(table.frameAt(table.seekTimeFor(n))).toBe(n);
      expect(table.frameAt(table.timeOf(n))).toBe(n);
    }
  });

  it('uses the real duration of each frame, not an average', () => {
    // Frames at 0, 1/30, 2/30, then a half-second stall.
    const table = parseFrameTable({ v: 1, timescale: 90000, firstPts: 0, count: 5, runs: [[2, 3000], [1, 45000], [2, 3000]] });
    expect(table.frameAt(0.3)).toBe(2);
    expect(table.seekTimeFor(2)).toBeCloseTo((6000 + 22500) / 90000, 9);
    expect(table.seekTimeFor(4)).toBeCloseTo((54000 + 1500) / 90000, 9); // the last: half its own duration on
  });

  it.each([
    ['the browser starts at zero though the table does not', 6000, 0],
    ['the browser keeps the start time', 6000, 6000 / 90000],
    ['the browser shifts a table that starts at zero', 0, 0.083333],
  ])('lines up with the first presented frame: %s', (_name, firstPts, presented) => {
    const table = parseFrameTable(jittered(200, firstPts)).calibrate(presented);
    expect(table.frameAt(presented)).toBe(0);
    for (let n = 0; n < table.count; n += 7) {
      // What a browser reports for frame n, cut to whole microseconds.
      const reported = Math.floor(table.timeOf(n) * 1e6) / 1e6;
      expect(table.frameAt(reported)).toBe(n);
      expect(table.frameAt(table.seekTimeFor(n))).toBe(n);
    }
  });

  it('stays inside the video', () => {
    const table = parseFrameTable({ v: 1, timescale: 1000, firstPts: 0, count: 3, runs: [[3, 40]] });
    expect(table.frameAt(-1)).toBe(0);
    expect(table.frameAt(99)).toBe(2);
    expect(table.seekTimeFor(99)).toBeCloseTo(0.1, 9);
  });

  it.each([
    ['another version', { v: 2, timescale: 1000, firstPts: 0, count: 1, runs: [[1, 40]] }],
    ['runs that cover too few frames', { v: 1, timescale: 1000, firstPts: 0, count: 3, runs: [[2, 40]] }],
    ['runs that cover too many frames', { v: 1, timescale: 1000, firstPts: 0, count: 1, runs: [[2, 40]] }],
    ['a frame with no duration', { v: 1, timescale: 1000, firstPts: 0, count: 1, runs: [[1, 0]] }],
  ])('refuses %s', (_name, data) => {
    expect(() => parseFrameTable(data)).toThrow();
  });
});

describe('keyframes', () => {
  it('names the first keyframe after a frame, also once lined up with the browser', () => {
    const table = parseFrameTable({ v: 1, timescale: 1000, firstPts: 0, count: 9, runs: [[9, 40]], keyframes: [0, 5] }).calibrate(0.1);
    expect(table.keyframeAfter(3)).toBe(5);
    expect(table.keyframeAfter(5)).toBeUndefined();
  });
});
