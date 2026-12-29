import type { OverlayItem } from '@/shared/predictions/PredictionOverlay.tsx';
import type { PredictionDocument } from './queries.ts';

/** The item that covers `frame`: the one at `floor(frame / stride) * stride`, or null when the frame is past the document's covered frames. */
export function frameItemFor(doc: PredictionDocument, frame: number) {
  if (isPastCovered(doc, frame)) return null;
  const predicted = Math.floor(frame / doc.frames.stride) * doc.frames.stride;
  return doc.items.find((item) => item.frame === predicted) ?? null;
}

/** Whether `frame` is past the last frame the document covers. */
export function isPastCovered(doc: PredictionDocument, frame: number) {
  return frame >= doc.frames.covered;
}

/** The boxes to draw over `frame`: the detections at or above `threshold`, each labelled "<class> <confidence>" in its class colour. */
export function overlayItems(doc: PredictionDocument, frame: number, threshold: number, classColour: (classId: number) => string): OverlayItem[] {
  const item = frameItemFor(doc, frame);
  if (!item) return [];
  return item.detections
    .filter((detection) => detection.confidence >= threshold)
    .map((detection) => ({
      box: detection.box,
      polygon: detection.polygon,
      colour: classColour(detection.classId),
      label: `${doc.classes[detection.classId] ?? ''} ${detection.confidence.toFixed(2)}`,
    }));
}

/**
 * The class list of the frame on screen, in the document's own class order: every class the model knows, with its
 * count at the threshold — zero when the frame holds none of it, so the list never empties while a document is read.
 */
export function classRows(doc: PredictionDocument, frame: number, threshold: number): Array<{ classId: number; name: string; count: number }> {
  const item = frameItemFor(doc, frame);
  return doc.classes.map((name, classId) => ({
    classId,
    name,
    count: item ? item.detections.filter((detection) => detection.classId === classId && detection.confidence >= threshold).length : 0,
  }));
}

/** Whether the whole document has nothing at or above `threshold`: no item carries a detection that high. */
export function nothingFound(doc: PredictionDocument, threshold: number): boolean {
  return doc.items.every((item) => item.detections.every((detection) => detection.confidence < threshold));
}

/** The previous or next predicted frame: the multiples of the stride, clamped to the first and the last frame the document covers. */
export function stepFrame(doc: PredictionDocument, frame: number, direction: number): number {
  const stride = doc.frames.stride;
  // `covered` counts source frames, not items: the last predicted frame is the largest multiple of the stride below it.
  const last = Math.max(0, Math.floor((doc.frames.covered - 1) / stride) * stride);
  const current = Math.min(Math.floor(frame / stride) * stride, last);
  return Math.max(0, Math.min(current + direction * stride, last));
}

/** The confidence slider's bounds in whole percents: the document's own floor (at least 5), 95 at the top, and 25 to start (never below the floor). */
export function thresholdRange(doc: PredictionDocument): { min: number; max: number; initial: number } {
  const min = Math.max(5, Math.ceil(doc.settings.minConfidence * 100));
  return { min, max: 95, initial: Math.max(min, 25) };
}