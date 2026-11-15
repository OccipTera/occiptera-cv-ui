import { describe, expect, it } from 'vitest';
import { MIN_BOX_SIZE, type Box } from './editorModel.ts';
import { defaultBox, describeMove, describeResize, moveBox, resizeBox } from './keyboardBoxes.ts';

const frame = { width: 1000, height: 500 };
const box: Box = { x1: 100, y1: 80, x2: 300, y2: 200 };

describe('moveBox', () => {
  it('moves by whole video pixels', () => {
    expect(moveBox(box, 1, 0, frame)).toEqual({ x1: 101, y1: 80, x2: 301, y2: 200 });
    expect(moveBox(box, 0, -1, frame)).toEqual({ x1: 100, y1: 79, x2: 300, y2: 199 });
    expect(moveBox(box, 10, 10, frame)).toEqual({ x1: 110, y1: 90, x2: 310, y2: 210 });
  });

  it('clamps at each edge of the frame', () => {
    expect(moveBox(box, -1000, 0, frame)).toEqual({ x1: 0, y1: 80, x2: 200, y2: 200 });
    expect(moveBox(box, 10000, 0, frame)).toEqual({ x1: 800, y1: 80, x2: 1000, y2: 200 });
    expect(moveBox(box, 0, -1000, frame)).toEqual({ x1: 100, y1: 0, x2: 300, y2: 120 });
    expect(moveBox(box, 0, 10000, frame)).toEqual({ x1: 100, y1: 380, x2: 300, y2: 500 });
  });

  it('keeps the size and returns numbers in video pixels', () => {
    const moved = moveBox(box, 123, -45, frame);
    expect(moved.x2 - moved.x1).toBe(200);
    expect(moved.y2 - moved.y1).toBe(120);
    for (const value of [moved.x1, moved.y1, moved.x2, moved.y2]) {
      expect(Number.isFinite(value)).toBe(true);
    }
  });

  it('returns the box unchanged when the frame is zero-sized', () => {
    expect(moveBox(box, 5, 5, { width: 0, height: 0 })).toBe(box);
  });
});

describe('resizeBox', () => {
  it('grows from the bottom-right corner', () => {
    expect(resizeBox(box, 10, 5, frame)).toEqual({ x1: 100, y1: 80, x2: 310, y2: 205 });
  });

  it('shrinks from the bottom-right corner', () => {
    expect(resizeBox(box, -10, -5, frame)).toEqual({ x1: 100, y1: 80, x2: 290, y2: 195 });
  });

  it('never goes below the minimum size', () => {
    const tiny = resizeBox(box, -10000, -10000, frame);
    expect(tiny.x2 - tiny.x1).toBe(MIN_BOX_SIZE);
    expect(tiny.y2 - tiny.y1).toBe(MIN_BOX_SIZE);
  });

  it('never goes outside the frame', () => {
    const wide = resizeBox(box, 10000, 0, frame);
    expect(wide.x2).toBe(frame.width);
    const tall = resizeBox(box, 0, 10000, frame);
    expect(tall.y2).toBe(frame.height);
  });

  it('handles odd frame sizes without fractions', () => {
    const odd = { width: 1001, height: 499 };
    const grown = resizeBox(box, 1, 1, odd);
    expect(grown.x2).toBe(301);
    expect(grown.y2).toBe(201);
    const clamped = resizeBox(box, 10000, 10000, odd);
    expect(clamped.x2).toBe(1001);
    expect(clamped.y2).toBe(499);
  });

  it('returns the box unchanged when the frame is zero-sized', () => {
    expect(resizeBox(box, 5, 5, { width: 0, height: 0 })).toBe(box);
  });
});

describe('defaultBox', () => {
  it('is centred and 15 % of the frame', () => {
    expect(defaultBox(frame)).toEqual({ x1: 425, y1: 213, x2: 575, y2: 288 });
  });

  it('is at least the minimum size on a small frame', () => {
    const small = defaultBox({ width: 8, height: 8 });
    expect(small.x2 - small.x1).toBeGreaterThanOrEqual(MIN_BOX_SIZE);
    expect(small.y2 - small.y1).toBeGreaterThanOrEqual(MIN_BOX_SIZE);
    expect(small.x2).toBeLessThanOrEqual(8);
    expect(small.y2).toBeLessThanOrEqual(8);
  });

  it('keeps the minimum size on a frame smaller than it, anchored at the origin', () => {
    const tiny = defaultBox({ width: 1, height: 3 });
    expect(tiny).toEqual({ x1: 0, y1: 1, x2: MIN_BOX_SIZE, y2: 3 });
  });

  it('returns a minimal box for a zero-sized frame', () => {
    expect(defaultBox({ width: 0, height: 0 })).toEqual({ x1: 0, y1: 0, x2: MIN_BOX_SIZE, y2: MIN_BOX_SIZE });
  });
});

describe('the announcements', () => {
  it('name the box and its new position or size', () => {
    expect(describeMove(2, { x1: 120.4, y1: 80.6, x2: 320, y2: 220 })).toBe('Box 2 moved to x 120, y 81');
    expect(describeResize(2, { x1: 100, y1: 80, x2: 300.4, y2: 220.4 })).toBe('Box 2 resized to 200 by 140');
  });
});
