import { describe, expect, it } from 'vitest';
import type { PredictionDocument } from './queries.ts';
import { classCounts, frameItemFor, isPastCovered, nothingFound, overlayItems, stepFrame, thresholdRange } from './overlay.ts';

const colour = (classId: number) => `#c${classId}`;

const det = (classId: number, confidence: number, box: [number, number, number, number] = [0.1, 0.1, 0.5, 0.5]) => ({ classId, confidence, box });

/** A video document: 30 frames, stride 3, so the items sit at frames 0, 3, ..., 27 (10 covered). */
const videoDoc = (over: Partial<PredictionDocument> = {}): PredictionDocument => ({
  type: 'prediction',
  version: 1,
  predictionId: 'pr_0123456789abcdef',
  task: 'detect',
  source: 'video',
  classes: ['cat', 'dog'],
  width: 640,
  height: 480,
  frames: { total: 30, covered: 10, stride: 3 },
  settings: { minConfidence: 0.05, iou: 0.7, maxDetections: 100, imageSize: 640 },
  items: Array.from({ length: 10 }, (_, i) => ({ frame: i * 3, detections: [] })),
  ...over,
});

describe('frameItemFor', () => {
  it('maps a frame to the predicted frame below it, on the stride', () => {
    const doc = videoDoc();
    expect(frameItemFor(doc, 7)?.frame).toBe(6);
    expect(frameItemFor(doc, 8)?.frame).toBe(6);
    expect(frameItemFor(doc, 9)?.frame).toBe(9);
  });

  it('draws nothing for a frame past the document covered frames', () => {
    const doc = videoDoc();
    expect(isPastCovered(doc, 9)).toBe(false);
    expect(isPastCovered(doc, 10)).toBe(true);
    expect(frameItemFor(doc, 10)).toBeNull();
    expect(overlayItems(doc, 10, 0, colour)).toEqual([]);
  });
});

describe('overlayItems', () => {
  it('hides a detection below the threshold and shows one at it', () => {
    const doc = videoDoc({ items: [{ frame: 0, detections: [det(0, 0.24), det(1, 0.25)] }, ...videoDoc().items.slice(1)] });
    const shown = overlayItems(doc, 0, 0.25, colour);
    expect(shown).toHaveLength(1);
    expect(shown[0]?.label).toBe('dog 0.25');
    expect(shown[0]?.colour).toBe(colour(1));
    expect(shown[0]?.box).toEqual([0.1, 0.1, 0.5, 0.5]);
    expect(overlayItems(doc, 0, 0.24, colour)).toHaveLength(2);
  });

  it('labels each box with its class and confidence to two decimals', () => {
    const doc = videoDoc({ items: [{ frame: 0, detections: [det(0, 0.867)] }, ...videoDoc().items.slice(1)] });
    expect(overlayItems(doc, 0, 0, colour)[0]?.label).toBe('cat 0.87');
  });
});

describe('classCounts', () => {
  it('counts the classes of a frame, most first, then by name', () => {
    const doc = videoDoc({
      items: [{ frame: 0, detections: [det(1, 0.9), det(1, 0.8), det(0, 0.9), det(0, 0.1)] }, ...videoDoc().items.slice(1)],
    });
    expect(classCounts(doc, 0, 0.5)).toEqual([
      { classId: 1, name: 'dog', count: 2 },
      { classId: 0, name: 'cat', count: 1 },
    ]);
  });

  it('counts nothing past the covered frames', () => {
    expect(classCounts(videoDoc(), 10, 0)).toEqual([]);
  });
});

describe('nothingFound', () => {
  it('is true only when no detection anywhere reaches the threshold', () => {
    const doc = videoDoc({ items: [{ frame: 0, detections: [det(0, 0.2)] }, { frame: 3, detections: [] }] });
    expect(nothingFound(doc, 0.25)).toBe(true);
    expect(nothingFound(doc, 0.2)).toBe(false);
  });
});

describe('stepFrame', () => {
  it('steps between the predicted frames, clamped at both ends', () => {
    const doc = videoDoc();
    expect(stepFrame(doc, 0, -1)).toBe(0);
    expect(stepFrame(doc, 27, 1)).toBe(27);
    expect(stepFrame(doc, 7, 1)).toBe(9);
    expect(stepFrame(doc, 7, -1)).toBe(3);
  });
});

describe('thresholdRange', () => {
  it('bounds the slider by the document floor, never below 5', () => {
    expect(thresholdRange(videoDoc({ settings: { minConfidence: 0.05, iou: 0.7, maxDetections: 100, imageSize: 640 } }))).toEqual({
      min: 5,
      max: 95,
      initial: 25,
    });
    expect(thresholdRange(videoDoc({ settings: { minConfidence: 0.4, iou: 0.7, maxDetections: 100, imageSize: 640 } }))).toEqual({
      min: 40,
      max: 95,
      initial: 40,
    });
    expect(thresholdRange(videoDoc({ settings: { minConfidence: 0.01, iou: 0.7, maxDetections: 100, imageSize: 640 } })).min).toBe(5);
  });
});