import { describe, expect, it } from 'vitest';
import { createQueryClient } from '@/app/queryClient.ts';
import { createApi } from '@/shared/api/client.ts';
import contractFixture from '@/test/fixtures/training-contract.json';
import completeFixture from '@/test/fixtures/training-run-complete.json';
import { API_BASE } from '@/test/renderApp.tsx';
import { mockApi } from '@/test/mockApi.ts';
import { parseMetrics } from '../runs.ts';
import { tileMetric, trainingContractOptions, type ContractChart, type TrainingContract } from '../contract.ts';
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
    expect(spec.series.map((s) => s.colorToken)).toEqual(['--accent', '--brand-orange']);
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

  it('marks every cell of a class with no validation pictures as empty, not 0%', () => {
    const empty = heatmapSpecFor({ type: 'confusion-matrix', version: 1, classes: ['a', 'b'], matrix: [[5, 1], [0, 0]] }, 'Confusion matrix', '')!;
    expect(empty.cells.filter((c) => c.row === 1).every((c) => c.empty && c.label === '–')).toBe(true);
    expect(empty.cells.filter((c) => c.row === 0).some((c) => c.empty)).toBe(false);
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

describe('the training contract parser', () => {
  const parsed = async (contract: unknown) => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/catalog/training-contract', () => contract);
    const api = createApi({ baseUrl: API_BASE, fetch: mock.fetch as typeof fetch });
    return createQueryClient().fetchQuery(trainingContractOptions(api));
  };

  it('reads the tasks, the family fields and the tile union', async () => {
    const contract = await parsed(contractFixture);
    expect(contract.tasks.map((task) => task.id)).toEqual(['detect', 'segment', 'obb', 'classify']);
    expect(contract.tasks.map((task) => task.label)).toEqual(['Object detection', 'Instance segmentation', 'Oriented object detection', 'Image classification']);
    const detect = contract.families.find((family) => family.id === 'ultralytics.detect')!;
    expect(detect.task).toBe('detect');
    expect(detect.layout).toBe('yolo-boxes');
    expect(detect.runner).toBe('ultralytics');
    expect(detect.weights).toBe('framework');
    expect(detect.licence).toEqual({
      code: 'AGPL-3.0-only',
      weights: 'AGPL-3.0-only',
      commercialHostedUse: 'needs-agreement',
      obligations: ['include-licence-text', 'keep-notices', 'share-source-over-network', 'same-licence', 'state-changes'],
      texts: ['AGPL-3.0-only'],
      source: 'https://www.ultralytics.com/licensing',
      checkedOn: '2026-12-21',
      warning: 'A model trained with this family is covered by AGPL-3.0. If you offer it to others, including through an app or an API, you must share the complete source code of that service under AGPL-3.0, or hold an Enterprise Licence from Ultralytics.',
    });
    expect(detect.tier).toBe('free');
    expect(contract.obligations.map((entry) => entry.id)).toEqual(['include-licence-text', 'keep-notices', 'share-source-over-network', 'same-licence', 'state-changes', 'attribution', 'non-commercial-only']);
    expect(contract.hostedUse.map((entry) => entry.id)).toEqual(['yes', 'no', 'needs-agreement', 'unknown']);
    expect(detect.best).toBeUndefined();
    expect(detect.tiles).toBeUndefined();
    const segment = contract.families.find((family) => family.id === 'ultralytics.segment')!;
    expect(segment.task).toBe('segment');
    expect(segment.best).toBe('maskMap5095');
    expect(segment.tiles?.map(tileMetric)).toEqual([
      { metric: 'maskMap5095' },
      { metric: 'maskMap50' },
      { metric: 'map5095', label: 'Box mAP50-95' },
      { metric: 'precision' },
      { metric: 'recall' },
    ]);
    // The mask chart and the mask view belong to the segmentation family; the rest belong to every family.
    expect(contract.charts.find((chart) => chart.id === 'maskAccuracy')?.families).toEqual(['ultralytics.segment', 'rfdetr.segment']);
    expect(contract.charts.find((chart) => chart.id === 'loss')?.families).toBeUndefined();
    expect(contract.charts.find((chart) => chart.id === 'loss')?.views.find((view) => view.id === 'mask')?.families).toEqual(['ultralytics.segment', 'rfdetr.segment']);
    expect(contract.charts.find((chart) => chart.id === 'loss')?.views.find((view) => view.id === 'box')?.families).toBeUndefined();
    expect(contract.tiles.map(tileMetric)).toEqual([{ metric: 'map50' }, { metric: 'map5095' }, { metric: 'precision' }, { metric: 'recall' }]);
  });

  it('still parses an old contract without the new fields', async () => {
    const contract = await parsed({
      version: 1,
      families: [{ id: 'ultralytics.detect', label: 'Object detection (YOLO)', help: 'Finds boxes.' }],
      parameters: [],
      presets: [],
      metrics: [{ id: 'map5095', label: 'mAP50-95', help: '', families: ['ultralytics.detect'] }],
      charts: [{ id: 'accuracy', title: 'Accuracy', help: '', y: 'auto', metrics: ['map5095'] }],
      tiles: ['map5095'],
      best: 'map5095',
      documents: [],
    });
    expect(contract.tasks).toEqual([]);
    expect(contract.families[0]!.task).toBeUndefined();
    expect(contract.families[0]!.best).toBeUndefined();
    expect(contract.families[0]!.tiles).toBeUndefined();
    expect(contract.charts[0]!.families).toBeUndefined();
    expect(contract.tiles.map(tileMetric)).toEqual([{ metric: 'map5095' }]);
  });
});
