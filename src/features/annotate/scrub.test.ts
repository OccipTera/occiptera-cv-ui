import { describe, expect, it } from 'vitest';
import { parseScrub, previewLeft, secondsAtPointer, tileAt, type ScrubLayout } from './scrub.ts';

const layout: ScrubLayout = { cols: 10, rows: 10, count: 100, tileWidth: 160, tileHeight: 90, intervalSeconds: 2.5 };

describe('timeline preview maths', () => {
  it('picks the picture that covers the moment, ten to a row', () => {
    expect(tileAt(layout, 0)).toEqual({ index: 0, x: 0, y: 0 });
    expect(tileAt(layout, 2.49)).toEqual({ index: 0, x: 0, y: 0 });
    expect(tileAt(layout, 2.5)).toEqual({ index: 1, x: 160, y: 0 });
    expect(tileAt(layout, 25)).toEqual({ index: 10, x: 0, y: 90 }); // the first picture of the second row
    expect(tileAt(layout, 27.6)).toEqual({ index: 11, x: 160, y: 90 });
  });

  it('never goes past the last picture or before the first', () => {
    expect(tileAt(layout, 250).index).toBe(99);
    expect(tileAt(layout, 9999).index).toBe(99);
    expect(tileAt(layout, -5).index).toBe(0);
  });

  it('turns the pointer position into a moment, clamped to the timeline', () => {
    const box = { left: 100, width: 400 };
    expect(secondsAtPointer(300, box, 60)).toBe(30);
    expect(secondsAtPointer(50, box, 60)).toBe(0);
    expect(secondsAtPointer(900, box, 60)).toBe(60);
    expect(secondsAtPointer(300, { left: 0, width: 0 }, 60)).toBe(0);
    expect(secondsAtPointer(300, box, 0)).toBe(0);
  });

  it('keeps the preview inside the timeline', () => {
    const box = { left: 100, width: 400 };
    expect(previewLeft(300, box, 160)).toBe(120); // centred on the pointer
    expect(previewLeft(110, box, 160)).toBe(0); // not off the left edge
    expect(previewLeft(495, box, 160)).toBe(240); // not off the right edge
    expect(previewLeft(300, { left: 0, width: 100 }, 160)).toBe(0); // narrower than the picture
  });

  it('reads the layout from the workspace and ignores anything unusable', () => {
    expect(parseScrub({ scrub: layout })).toEqual(layout);
    expect(parseScrub({})).toBeNull();
    expect(parseScrub(null)).toBeNull();
    expect(parseScrub({ scrub: { ...layout, cols: 0 } })).toBeNull();
    expect(parseScrub({ scrub: { ...layout, intervalSeconds: 'x' } })).toBeNull();
    expect(parseScrub({ scrub: { ...layout, count: 101 } })).toBeNull(); // the grid cannot hold 101 pictures
  });
});
