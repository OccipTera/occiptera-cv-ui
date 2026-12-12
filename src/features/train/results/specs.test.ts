import { describe, expect, it } from 'vitest';
import contractFixture from '@/test/fixtures/training-contract.json';
import completeFixture from '@/test/fixtures/training-run-complete.json';
import { parseMetrics } from '../runs.ts';
import type { ContractChart, TrainingContract } from '../contract.ts';
import { confusedPairs, heatmapSpecFor, lineSpecFor, windowSeries } from './specs.ts';

const contract = contractFixture as unknown as TrainingContract;
const metricById = new Map(contract.metrics.map((metric) => [metric.id, metric]));
const chart = (id: string): ContractChart => contract.charts.find((c) => c.id === id)!;
const points = parseMetrics(completeFixture).epochs;

describe('the line specs, from the contract declarations', () => {
  it('names each series from its metric label, dashes the validation split and colours them in order', () => {
    const spec = lineSpecFor(chart('loss'), ['trainBoxLoss', 'valBoxLoss'], metricById, points);
    expect(spec.kind).toBe('line');
    expect(spec.title).toBe('Loss');
    expect(spec.description).toBe(chart('loss')!.help);
    expect(spec.y).toBe('auto');
    expect(spec.x.values).toEqual(points.map((p) => p.epoch));
    expect(spec.series.map((s) => s.label)).toEqual(['Training', 'Validation']);
    expect(spec.series.map((s) => s.colorToken)).toEqual(['--accent', '--teal']);
    expect(spec.series.map((s) => s.dashed)).toEqual([false, true]);
    expect(spec.series[0]!.values[0]).toBe(points[0]!.values['trainBoxLoss']);
  });

  it('takes the y domain from the declaration', () => {
    expect(lineSpecFor(chart('accuracy'), ['map50', 'map5095'], metricById, points).y).toEqual([0, 1]);
    expect(lineSpecFor(chart('precisionRecall'), ['precision', 'recall'], metricById, points).y).toEqual([0, 1]);
  });

  it('fixes the x domain while a run trains and leaves it to the data when it is over', () => {
    const running = lineSpecFor(chart('accuracy'), ['map50'], metricById, points, { xDomain: [1, 50] });
    expect(running.x.domain).toEqual([1, 50]);
    expect(lineSpecFor(chart('accuracy'), ['map50'], metricById, points).x.domain).toBeUndefined();
  });

  it('carries the overfitting range as the highlighted band', () => {
    const spec = lineSpecFor(chart('loss'), ['trainBoxLoss', 'valBoxLoss'], metricById, points, { highlight: [18, 25], highlightLabel: 'Last 8 epochs' });
    expect(spec.highlight).toEqual([18, 25]);
    expect(spec.highlightLabel).toBe('Last 8 epochs');
  });

  it('windows the points to the latest epochs', () => {
    expect(windowSeries(points, null)).toBe(points);
    expect(windowSeries(points, 10).map((p) => p.epoch)).toEqual(Array.from({ length: 10 }, (_, i) => 16 + i));
    expect(windowSeries([], 10)).toEqual([]);
  });
});

describe('the confusion matrix spec', () => {
  const doc = parseMetrics(completeFixture).documents['confusion-matrix']!;

  it('puts every cell on the grid with its row share and count', () => {
    const spec = heatmapSpecFor(doc, 'Confusion matrix', 'Each row is a real class.')!;
    expect(spec.rows).toEqual(['car', 'truck', 'bus', 'person', 'background']);
    expect(spec.columns).toEqual(spec.rows);
    expect(spec.rowLabel).toBe('True class');
    expect(spec.columnLabel).toBe('Predicted class');
    // The car row: 372 of 412 is 90%, and the count sits under the share.
    expect(spec.cells.find((c) => c.row === 0 && c.column === 0)!.label).toBe('90%\n372');
    expect(spec.cells.find((c) => c.row === 0 && c.column === 1)!.label).toBe('3%\n14');
    expect(spec.cells.find((c) => c.row === 0 && c.column === 3)!.label).toBe('0%\n0');
    // Background against background is not a result: a dash, not "0%".
    expect(spec.cells.find((c) => c.row === 4 && c.column === 4)!.label).toBe('–');
  });

  it('refuses a grid above 20 classes and lists the ten most-confused pairs instead', () => {
    const classes = Array.from({ length: 21 }, (_, i) => `c${i}`);
    const matrix = classes.map((_, row) => classes.map((_, column) => (row === column ? 10 : row < column ? 1 : 2)));
    const big = heatmapSpecFor({ type: 'confusion-matrix', version: 1, classes, matrix }, 'Confusion matrix', '');
    expect(big).toBeNull();
    const pairs = confusedPairs({ type: 'confusion-matrix', version: 1, classes, matrix });
    expect(pairs).toHaveLength(10);
    // The most-confused pair is the one with the largest count: a row's cells hold 1 and 2 off the diagonal.
    expect(pairs[0]!.count).toBe(2);
  });
});
