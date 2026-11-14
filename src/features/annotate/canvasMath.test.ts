import { describe, expect, it } from 'vitest';
import { boxFromDrag, handlePoint, hitBox, isDrawable, pointInBox, resizeBox, toSourcePoint } from './canvasMath.ts';

const bounds = { width: 200, height: 100 };
const box = { x1: 20, y1: 20, x2: 80, y2: 60 };

describe('drawing', () => {
  it('makes a box from a drag in any direction, inside the video', () => {
    expect(boxFromDrag({ x: 50, y: 40 }, { x: 10, y: 10 }, bounds)).toEqual({ x1: 10, y1: 10, x2: 50, y2: 40 });
    expect(boxFromDrag({ x: -30, y: -30 }, { x: 999, y: 999 }, bounds)).toEqual({ x1: 0, y1: 0, x2: 200, y2: 100 });
  });

  it('treats a tiny drag as a click', () => {
    expect(isDrawable({ x1: 0, y1: 0, x2: 3, y2: 40 })).toBe(false);
    expect(isDrawable({ x1: 0, y1: 0, x2: 10, y2: 10 })).toBe(true);
  });
});

describe('resizing by a handle', () => {
  it('moves only the edges the handle controls', () => {
    expect(resizeBox(box, 'e', { x: 120, y: 999 }, bounds)).toEqual({ x1: 20, y1: 20, x2: 120, y2: 60 });
    expect(resizeBox(box, 'nw', { x: 5, y: 5 }, bounds)).toEqual({ x1: 5, y1: 5, x2: 80, y2: 60 });
    expect(resizeBox(box, 's', { x: 0, y: 90 }, bounds)).toEqual({ x1: 20, y1: 20, x2: 80, y2: 90 });
  });

  it('stays inside the video', () => {
    expect(resizeBox(box, 'se', { x: 900, y: 900 }, bounds)).toEqual({ x1: 20, y1: 20, x2: 200, y2: 100 });
    expect(resizeBox(box, 'nw', { x: -50, y: -50 }, bounds)).toEqual({ x1: 0, y1: 0, x2: 80, y2: 60 });
  });

  it('flips when dragged past the opposite side instead of turning inside out', () => {
    expect(resizeBox(box, 'e', { x: 5, y: 40 }, bounds)).toEqual({ x1: 5, y1: 20, x2: 20, y2: 60 });
  });

  it('never collapses below the minimum size', () => {
    const result = resizeBox(box, 'e', { x: 20, y: 40 }, bounds);
    expect(result.x2 - result.x1).toBeGreaterThanOrEqual(2);
  });

  it('finds the handles at the corners and edge middles', () => {
    expect(handlePoint(box, 'nw')).toEqual({ x: 20, y: 20 });
    expect(handlePoint(box, 'e')).toEqual({ x: 80, y: 40 });
    expect(handlePoint(box, 's')).toEqual({ x: 50, y: 60 });
  });
});

describe('picking', () => {
  it('hits the topmost box under the pointer', () => {
    const entries = [
      { key: 'under', box: { x1: 0, y1: 0, x2: 100, y2: 100 } },
      { key: 'over', box: { x1: 40, y1: 40, x2: 60, y2: 60 } },
    ];
    expect(hitBox(entries, { x: 50, y: 50 })?.key).toBe('over');
    expect(hitBox(entries, { x: 10, y: 10 })?.key).toBe('under');
    expect(hitBox(entries, { x: 150, y: 50 })).toBeNull();
    expect(pointInBox({ x: 20, y: 20 }, box)).toBe(true);
  });

  it('turns a screen position into source pixels whatever the display size', () => {
    // A 1920x1080 video shown 960 wide: one screen pixel is two source pixels.
    const rect = { left: 100, top: 50, width: 960, height: 540 };
    expect(toSourcePoint({ x: 100, y: 50 }, rect, { width: 1920, height: 1080 })).toEqual({ x: 0, y: 0 });
    expect(toSourcePoint({ x: 580, y: 320 }, rect, { width: 1920, height: 1080 })).toEqual({ x: 960, y: 540 });
    expect(toSourcePoint({ x: 1, y: 1 }, { left: 0, top: 0, width: 0, height: 0 }, bounds)).toEqual({ x: 0, y: 0 });
  });
});
