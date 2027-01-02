import type { EpochPoint } from '../runs.ts';

/**
 * The epoch a pointer reading names, clamped to the epochs the charts show: the chart's x axis is
 * continuous, the epochs are not, and a reading past either end still names the end's epoch.
 */
export function clampEpoch(points: EpochPoint[], value: number): number {
  if (points.length === 0) return value;
  const first = points[0]!.epoch;
  const last = points[points.length - 1]!.epoch;
  return Math.min(last, Math.max(first, Math.round(value)));
}

/** The epoch the legend read-outs rest on: the run's best when it has one, else the last epoch it recorded. */
export function restEpoch(bestEpoch: number | null | undefined, points: EpochPoint[]): number | null {
  if (bestEpoch != null) return bestEpoch;
  return points.length > 0 ? points[points.length - 1]!.epoch : null;
}
