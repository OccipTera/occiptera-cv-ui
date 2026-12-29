import { describe, expect, it } from 'vitest';
import predictionDocumentVideoFixture from '@/test/fixtures/prediction-document-video.json';
import { readPredictionDocument, type PredictionDocument } from './queries.ts';
import { classRows, frameItemFor, isPastCovered, nothingFound, overlayItems, stepFrame, thresholdRange } from './overlay.ts';

const colour = (classId: number) => `#c${classId}`;

const det = (classId: number, confidence: number, box: [number, number, number, number] = [0.1, 0.1, 0.5, 0.5]) => ({ classId, confidence, box });

/** A video document: 30 covered frames, stride 3, so the items sit at frames 0, 3, ..., 27 (10 items). */
const videoDoc = (over: Partial<PredictionDocument> = {}): PredictionDocument => ({
  type: 'prediction',
  version: 1,
  predictionId: 'pr_0123456789abcdef',
  task: 'detect',
  source: 'video',
  classes: ['cat', 'dog'],
  width: 640,
  height: 480,
  frames: { total: 30, covered: 30, stride: 3 },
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
    const doc = videoDoc({ frames: { total: 30, covered: 10, stride: 3 } });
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

describe('classRows', () => {
  it('lists every class of the document in its own order, counting the frame\'s detections at the threshold', () => {
    const doc = videoDoc({
      items: [{ frame: 0, detections: [det(1, 0.9), det(1, 0.8), det(0, 0.9), det(0, 0.1)] }, ...videoDoc().items.slice(1)],
    });
    expect(classRows(doc, 0, 0.5)).toEqual([
      { classId: 0, name: 'cat', count: 1 },
      { classId: 1, name: 'dog', count: 2 },
    ]);
  });

  it('lists every class with a zero count past the covered frames', () => {
    const doc = videoDoc({ frames: { total: 30, covered: 10, stride: 3 } });
    expect(classRows(doc, 10, 0)).toEqual([
      { classId: 0, name: 'cat', count: 0 },
      { classId: 1, name: 'dog', count: 0 },
    ]);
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

  it('clamps the last predicted frame to the largest multiple of the stride below the covered count', () => {
    // covered 29 or 28 with stride 3: the last predicted frame is 27, not 84 or 81.
    expect(stepFrame(videoDoc({ frames: { total: 30, covered: 29, stride: 3 } }), 27, 1)).toBe(27);
    expect(stepFrame(videoDoc({ frames: { total: 30, covered: 28, stride: 3 } }), 27, 1)).toBe(27);
    // covered 31: the last predicted frame is 30, and the items go there.
    const doc = videoDoc({ frames: { total: 33, covered: 31, stride: 3 }, items: Array.from({ length: 11 }, (_, i) => ({ frame: i * 3, detections: [] })) });
    expect(stepFrame(doc, 27, 1)).toBe(30);
    expect(stepFrame(doc, 30, 1)).toBe(30);
  });

  it('stops at the last predicted frame of the real fixture (covered 18000, stride 3)', () => {
    const doc = readPredictionDocument(predictionDocumentVideoFixture);
    expect(doc).not.toBeNull();
    expect(stepFrame(doc!, 17997, 1)).toBe(17997);
    expect(stepFrame(doc!, 17996, 1)).toBe(17997);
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