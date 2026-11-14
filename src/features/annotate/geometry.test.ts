import { describe, it, expect } from 'vitest';
import {
  clamp,
  computeFitToContainer,
  frameAtTime,
  frameKeyForIndex,
  frameKeyForTime,
  frameToTime,
  isFrameBucketKey,
  objectSeededAtFrame,
  objectVisibleAtFrame,
  sourcePointFromStage,
  naturalPointFromScreen,
  timeToFrame,
  toSourceBox,
} from './geometry.ts';

describe('timeToFrame', () => {
  it('converts a timestamp at 24 fps', () => {
    expect(timeToFrame(0, 24)).toBe(0);
    expect(timeToFrame(1, 24)).toBe(24);
    expect(timeToFrame(1.5, 24)).toBe(36);
    expect(timeToFrame(0.0416667, 24)).toBe(1); // one 24 fps frame
  });

  it('converts a timestamp at 30 fps', () => {
    expect(timeToFrame(0, 30)).toBe(0);
    expect(timeToFrame(1, 30)).toBe(30);
    expect(timeToFrame(1.5, 30)).toBe(45);
    expect(timeToFrame(0.0333333, 30)).toBe(1); // one 30 fps frame
  });

  it('converts a timestamp at 60 fps', () => {
    expect(timeToFrame(0, 60)).toBe(0);
    expect(timeToFrame(1, 60)).toBe(60);
    expect(timeToFrame(1.5, 60)).toBe(90);
    expect(timeToFrame(0.0166667, 60)).toBe(1); // one 60 fps frame
  });

  it('rounds to the nearest frame (half rounds up)', () => {
    // 0.4 of a frame at 30 fps rounds to 0; exactly 0.5 rounds up to 1.
    expect(timeToFrame(0.4 / 30, 30)).toBe(0);
    expect(timeToFrame(0.5 / 30, 30)).toBe(1);
    expect(timeToFrame(0.51 / 30, 30)).toBe(1);
  });

  it('returns 0 for non-finite time or non-positive fps', () => {
    expect(timeToFrame(NaN, 30)).toBe(0);
    expect(timeToFrame(Infinity, 30)).toBe(0);
    expect(timeToFrame(1, 0)).toBe(0);
    expect(timeToFrame(1, -30)).toBe(0);
  });

  it('clamps negative times to frame 0', () => {
    expect(timeToFrame(-2, 30)).toBe(0);
  });
});

describe('frameToTime', () => {
  it('converts a frame index at 30 fps', () => {
    expect(frameToTime(0, 30)).toBe(0);
    expect(frameToTime(30, 30)).toBe(1);
    expect(frameToTime(45, 30)).toBe(1.5);
    expect(frameToTime(1, 30)).toBeCloseTo(1 / 30, 10);
  });

  it('converts a frame index at 24 fps', () => {
    expect(frameToTime(24, 24)).toBe(1);
    expect(frameToTime(1, 24)).toBeCloseTo(1 / 24, 10);
  });

  it('round-trips with timeToFrame', () => {
    for (const fps of [24, 30, 60]) {
      for (const frame of [0, 1, 7, 30, 100, 500]) {
        expect(timeToFrame(frameToTime(frame, fps), fps)).toBe(frame);
      }
    }
  });

  it('returns 0 for non-positive or non-finite fps', () => {
    expect(frameToTime(10, 0)).toBe(0);
    expect(frameToTime(10, -30)).toBe(0);
    expect(frameToTime(10, NaN)).toBe(0);
  });

  it('clamps negative frame indices to time 0', () => {
    expect(frameToTime(-5, 30)).toBe(0);
  });
});

describe('frameAtTime', () => {
  it('matches timeToFrame', () => {
    expect(frameAtTime(0, 30)).toBe(0);
    expect(frameAtTime(1, 30)).toBe(30);
    expect(frameAtTime(1.5, 30)).toBe(45);
    expect(frameAtTime(0.0333333, 30)).toBe(1);
  });

  it('a seek aims half a frame in and still reads as that frame (not the next one)', () => {
    for (const frame of [0, 1, 11, 299]) expect(frameAtTime((frame + 0.5) / 30, 30)).toBe(frame);
    for (const frame of [0, 7, 100]) expect(frameAtTime(frame / 29.97, 29.97)).toBe(frame);
  });

  it('returns 0 for non-finite time, non-positive fps, or negative time', () => {
    expect(frameAtTime(NaN, 30)).toBe(0);
    expect(frameAtTime(1, 0)).toBe(0);
    expect(frameAtTime(-2, 30)).toBe(0);
  });
});

describe('frameKeyForTime', () => {
  it('builds a frame_N key from a timestamp', () => {
    expect(frameKeyForTime(0, 30)).toBe('frame_0');
    expect(frameKeyForTime(1, 30)).toBe('frame_30');
    expect(frameKeyForTime(1.5, 30)).toBe('frame_45');
  });

  it('falls back to frame_0 for invalid inputs', () => {
    expect(frameKeyForTime(NaN, 30)).toBe('frame_0');
    expect(frameKeyForTime(1, 0)).toBe('frame_0');
    expect(frameKeyForTime(-2, 30)).toBe('frame_0');
  });
});

describe('frameKeyForIndex', () => {
  it('builds a frame_N key for exact and fractional indices', () => {
    expect(frameKeyForIndex(0)).toBe('frame_0');
    expect(frameKeyForIndex(30)).toBe('frame_30');
    expect(frameKeyForIndex(45.4)).toBe('frame_45');
    expect(frameKeyForIndex(45.6)).toBe('frame_46');
  });

  it('clamps negative indices to frame_0', () => {
    expect(frameKeyForIndex(-7)).toBe('frame_0');
  });
});

describe('isFrameBucketKey', () => {
  it('accepts frame_ keys only', () => {
    expect(isFrameBucketKey('frame_0')).toBe(true);
    expect(isFrameBucketKey('frame_45')).toBe(true);
    expect(isFrameBucketKey('job_1001')).toBe(false);
    expect(isFrameBucketKey('frame')).toBe(false);
    expect(isFrameBucketKey('')).toBe(false);
  });
});

describe('objectVisibleAtFrame', () => {
  it('is visible on and after the start frame', () => {
    expect(objectVisibleAtFrame(0, 0)).toBe(true);
    expect(objectVisibleAtFrame(10, 10)).toBe(true);
    expect(objectVisibleAtFrame(11, 10)).toBe(true);
    expect(objectVisibleAtFrame(100, 40)).toBe(true);
  });

  it('is not visible before the start frame', () => {
    expect(objectVisibleAtFrame(9, 10)).toBe(false);
    expect(objectVisibleAtFrame(0, 10)).toBe(false);
    expect(objectVisibleAtFrame(39, 40)).toBe(false);
  });
});

describe('objectSeededAtFrame', () => {
  it('matches only the frame where the seed box was drawn', () => {
    expect(objectSeededAtFrame(10, 10)).toBe(true);
    expect(objectSeededAtFrame(9, 10)).toBe(false);
    expect(objectSeededAtFrame(11, 10)).toBe(false);
  });
});

describe('computeFitToContainer', () => {
  it('fits a 16:9 video into a same-ratio container with no offset', () => {
    const fit = computeFitToContainer(960, 540, 1920, 1080);
    expect(fit.scale).toBeCloseTo(0.5, 10);
    expect(fit.x).toBe(0);
    expect(fit.y).toBe(0);
  });

  it('letterboxes (centers) when the container ratio differs', () => {
    // 1920x1080 into 800x600: scale limited by width (800/1920).
    const fit = computeFitToContainer(800, 600, 1920, 1080);
    const scale = 800 / 1920;
    expect(fit.scale).toBeCloseTo(scale, 10);
    expect(fit.x).toBeCloseTo(0, 10);
    // Vertical centering: (600 - 1080*scale)/2
    expect(fit.y).toBeCloseTo((600 - 1080 * scale) / 2, 10);
    expect(fit.y).toBeGreaterThan(0);
  });

  it('scales up when the container is larger than the source', () => {
    const fit = computeFitToContainer(1920, 1080, 960, 540);
    expect(fit.scale).toBeCloseTo(2, 10);
    expect(fit.x).toBe(0);
    expect(fit.y).toBe(0);
  });
});

describe('sourcePointFromStage', () => {
  it('inverts a pure scale (no offset)', () => {
    // A pointer at stage (100,50) with scale 0.5 is source (200,100).
    const p = sourcePointFromStage({ x: 100, y: 50 }, 0, 0, 0.5, 0.5);
    expect(p.x).toBeCloseTo(200, 10);
    expect(p.y).toBeCloseTo(100, 10);
  });

  it('accounts for the stage offset (letterbox centering)', () => {
    // Stage offset (40,20), scale 2. Pointer (100,120) -> source ((100-40)/2, (120-20)/2).
    const p = sourcePointFromStage({ x: 100, y: 120 }, 40, 20, 2, 2);
    expect(p.x).toBeCloseTo(30, 10);
    expect(p.y).toBeCloseTo(50, 10);
  });

  it('falls back to scale 1 when the stage scale is 0', () => {
    const p = sourcePointFromStage({ x: 10, y: 20 }, 0, 0, 0, 0);
    expect(p.x).toBe(10);
    expect(p.y).toBe(20);
  });

  it('round-trips with computeFitToContainer', () => {
    // Fit a 1920x1080 video into 800x600, then map the video center back.
    const fit = computeFitToContainer(800, 600, 1920, 1080);
    const centerOnScreen = {
      x: fit.x + 960 * fit.scale,
      y: fit.y + 540 * fit.scale,
    };
    const back = sourcePointFromStage(
      centerOnScreen,
      fit.x,
      fit.y,
      fit.scale,
      fit.scale,
    );
    expect(back.x).toBeCloseTo(960, 6);
    expect(back.y).toBeCloseTo(540, 6);
  });
});

describe('naturalPointFromScreen', () => {
  it('maps screen pixels to natural pixels when the element is scaled down', () => {
    // Element rendered at 400x225 for a 1600x900 image (0.25x).
    const p = naturalPointFromScreen(
      100,
      50,
      { left: 0, top: 0, width: 400, height: 225 },
      1600,
      900,
    );
    expect(p.x).toBeCloseTo(400, 10);
    expect(p.y).toBeCloseTo(200, 10);
  });

  it('subtracts the element origin before scaling', () => {
    const p = naturalPointFromScreen(
      110,
      60,
      { left: 10, top: 10, width: 400, height: 225 },
      1600,
      900,
    );
    expect(p.x).toBeCloseTo(400, 10);
    expect(p.y).toBeCloseTo(200, 10);
  });
});

describe('toSourceBox', () => {
  it('returns the box unchanged when it is inside the video bounds', () => {
    const box = toSourceBox({ x: 100, y: 50, width: 200, height: 100 }, 1920, 1080);
    expect(box).toEqual({ x1: 100, y1: 50, x2: 300, y2: 150 });
  });

  it('clamps to the video bounds when the box overflows', () => {
    const box = toSourceBox({ x: 1800, y: 1000, width: 300, height: 300 }, 1920, 1080);
    expect(box.x2).toBe(1920);
    expect(box.y2).toBe(1080);
    expect(box.x1).toBe(1800);
    expect(box.y1).toBe(1000);
  });

  it('clamps negative coordinates to zero', () => {
    const box = toSourceBox({ x: -50, y: -20, width: 100, height: 100 }, 1920, 1080);
    expect(box.x1).toBe(0);
    expect(box.y1).toBe(0);
  });

  it('preserves the box when video dimensions are unknown (0)', () => {
    // No metadata yet: clamp bound is the box's own extent, so nothing is lost.
    const box = toSourceBox({ x: 10, y: 20, width: 100, height: 50 }, 0, 0);
    expect(box).toEqual({ x1: 10, y1: 20, x2: 110, y2: 70 });
  });

  it('normalizes a box whose width/height are negative (dragged up-left)', () => {
    // A box dragged up-left can carry negative width/height; x1/y1 must be the min.
    const box = toSourceBox({ x: 300, y: 150, width: -100, height: -50 }, 1920, 1080);
    expect(box.x1).toBe(200);
    expect(box.y1).toBe(100);
    expect(box.x2).toBe(300);
    expect(box.y2).toBe(150);
  });
});

describe('clamp', () => {
  it('clamps to the range', () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(-5, 0, 10)).toBe(0);
    expect(clamp(15, 0, 10)).toBe(10);
  });
});
