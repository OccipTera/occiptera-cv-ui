import { describe, expect, it } from 'vitest';
import type { EpochPoint } from './runs.ts';
import { formatTick, trainingChartSpecs, windowSeries } from './series.ts';

const epochs: EpochPoint[] = [
  { epoch: 1, boxLoss: 1.2, map5095: 0.1 },
  { epoch: 2, boxLoss: 0.9, map5095: 0.25 },
  { epoch: 3, boxLoss: 0.7, map5095: 0.4 },
];

describe('the epoch window', () => {
  it('keeps the latest epochs, and leaves the input alone without a window', () => {
    expect(windowSeries(epochs, null)).toBe(epochs);
    expect(windowSeries(epochs, 2).map((e) => e.epoch)).toEqual([2, 3]);
    expect(epochs).toHaveLength(3);
    expect(windowSeries([], 5)).toEqual([]);
  });
});

describe('the training charts', () => {
  it('make a Loss chart with Box loss (dashed) and an Accuracy chart with mAP50-95', () => {
    const [loss, accuracy] = trainingChartSpecs(epochs);
    expect(loss!.title).toBe('Loss');
    expect(loss!.series.map((s) => [s.label, s.dashed])).toEqual([['Box loss', true]]);
    expect(loss!.x.values).toEqual([1, 2, 3]);
    expect(accuracy!.title).toBe('Accuracy');
    expect(accuracy!.series[0]!.values).toEqual([0.1, 0.25, 0.4]);
  });

  it('keep missing numbers as null and leave out a chart with no numbers at all', () => {
    const specs = trainingChartSpecs([{ epoch: 1, boxLoss: null, map5095: 0.1 }, { epoch: 2, boxLoss: null, map5095: null }]);
    expect(specs.map((s) => s.title)).toEqual(['Accuracy']);
    expect(specs[0]!.series[0]!.values).toEqual([0.1, null]);
    expect(trainingChartSpecs([])).toEqual([]);
  });
});

describe('formatTick', () => {
  it('rounds to what a label can hold', () => {
    expect([formatTick(3), formatTick(0.8765), formatTick(2.345), formatTick(123.4)]).toEqual(['3', '0.88', '2.3', '123']);
  });
});
