import { describe, it, expect } from 'vitest';
import { clamp, frameAtTime, frameToTime } from './geometry.ts';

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
  it('converts a timestamp to the frame it falls in', () => {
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

describe('clamp', () => {
  it('clamps to the range', () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(-5, 0, 10)).toBe(0);
    expect(clamp(15, 0, 10)).toBe(10);
  });
});
