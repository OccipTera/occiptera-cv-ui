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

/** How many detections each class has on `frame`, at or above `threshold`: only classes with a count, most first, then by name. */
export function classCounts(doc: PredictionDocument, frame: number, threshold: number): Array<{ classId: number; name: string; count: number }> {
  const item = frameItemFor(doc, frame);
  if (!item) return [];
  const counts = new Map<number, number>();
  for (const detection of item.detections) {
    if (detection.confidence < threshold) continue;
    counts.set(detection.classId, (counts.get(detection.classId) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([classId, count]) => ({ classId, name: doc.classes[classId] ?? '', count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/** Whether the whole document has nothing at or above `threshold`: no item carries a detection that high. */
export function nothingFound(doc: PredictionDocument, threshold: number): boolean {
  return doc.items.every((item) => item.detections.every((detection) => detection.confidence < threshold));
}

/** The previous or next predicted frame: the multiples of the stride, clamped to the first and the last item. */
export function stepFrame(doc: PredictionDocument, frame: number, direction: number): number {
  const stride = doc.frames.stride;
  const last = (doc.frames.covered - 1) * stride;
  const current = Math.min(Math.floor(frame / stride) * stride, last);
  return Math.max(0, Math.min(current + direction * stride, last));
}

/** The confidence slider's bounds in whole percents: the document's own floor (at least 5), 95 at the top, and 25 to start (never below the floor). */
export function thresholdRange(doc: PredictionDocument): { min: number; max: number; initial: number } {
  const min = Math.max(5, Math.ceil(doc.settings.minConfidence * 100));
  return { min, max: 95, initial: Math.max(min, 25) };
}