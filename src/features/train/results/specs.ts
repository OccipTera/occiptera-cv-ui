import type { ChartSpec, HeatmapCell, HeatmapChartSpec, LineChartSpec } from '@/shared/charts/spec.ts';
import type { ContractChart, ContractMetric } from '../contract.ts';
import type { ConfusionMatrixDocument, EpochPoint } from '../runs.ts';

export { formatTick } from '@/shared/charts/format.ts';

/** The most recent `windowSize` epochs (all of them when null). */
export function windowSeries(points: EpochPoint[], windowSize: number | null): EpochPoint[] {
  if (windowSize == null || points.length === 0) return points;
  const first = Math.max(...points.map((p) => p.epoch)) - windowSize + 1;
  return points.filter((p) => p.epoch >= first);
}

/**
 * One line chart from a contract chart declaration and the run's points: a series per metric the
 * declaration names (its label from the contract, the validation split dashed, the first line
 * `--accent` and the second `--brand-orange`), the declaration's y domain, and the epoch range to highlight.
 */
export function lineSpecFor(
  chart: ContractChart,
  metricIds: string[],
  metricById: Map<string, ContractMetric>,
  points: EpochPoint[],
  opts: { xDomain?: [number, number]; highlight?: [number, number]; highlightLabel?: string } = {},
): LineChartSpec {
  return {
    kind: 'line',
    title: chart.title,
    description: chart.help,
    x: { label: 'Epoch', values: points.map((p) => p.epoch), domain: opts.xDomain },
    y: chart.y,
    highlight: opts.highlight,
    highlightLabel: opts.highlightLabel,
    series: metricIds.map((id, index) => {
      const metric = metricById.get(id);
      return {
        id,
        label: metric?.label ?? id,
        colorToken: index % 2 === 0 ? '--accent' : '--brand-orange',
        dashed: metric?.split === 'val',
        values: points.map((p) => p.values[id] ?? null),
      };
    }),
  };
}

/** The class a detector uses for "no object": it holds missed objects and false alarms, and never meets itself. */
const BACKGROUND_CLASS = 'background';

/** The share of its row a cell holds, in per cent, in the words the mocks use. */
function shareLabel(count: number, total: number): string {
  if (count === 0) return '0%';
  const share = total ? (count / total) * 100 : 0;
  return share < 0.5 ? '<1%' : `${Math.round(share)}%`;
}

/**
 * The confusion matrix document as a heatmap: rows the true class, columns the predicted class, each
 * cell the share of its row with the count under it. Null above 20 classes, where the pairs list is
 * used instead of a grid. The title and the sentence come from the contract's document entry.
 */
export function heatmapSpecFor(
  doc: ConfusionMatrixDocument,
  title: string,
  help: string,
  axes: { row: string; column: string } = { row: 'True class', column: 'Predicted class' },
): HeatmapChartSpec | null {
  if (doc.classes.length > 20) return null;
  const cells: HeatmapCell[] = [];
  doc.classes.forEach((_, row) => {
    const total = doc.matrix[row]!.reduce((sum, count) => sum + count, 0);
    doc.classes.forEach((_, column) => {
      // A class with no validation pictures has nothing to measure: dashed empty cells, not 0%.
      if (total === 0) {
        cells.push({ row, column, value: 0, label: '\u2013', empty: true });
        return;
      }
      const count = doc.matrix[row]![column]!;
      const share = total ? (count / total) * 100 : 0;
      // Background against background is not a result: the cell is empty, not "0%".
      if (row === column && doc.classes[row] === BACKGROUND_CLASS) {
        cells.push({ row, column, value: 0, label: '\u2013' });
        return;
      }
      cells.push({ row, column, value: share, label: `${shareLabel(count, total)}\n${count}` });
    });
  });
  return {
    kind: 'heatmap',
    title,
    description: help,
    rows: doc.classes,
    columns: doc.classes,
    cells,
    rowLabel: axes.row,
    columnLabel: axes.column,
  };
}

/** The ten most-confused pairs of a matrix above 20 classes: the true class, what it was called, how often. */
export function confusedPairs(doc: ConfusionMatrixDocument): Array<{ from: string; to: string; count: number }> {
  const pairs: Array<{ from: string; to: string; count: number }> = [];
  doc.classes.forEach((from, row) => {
    doc.classes.forEach((to, column) => {
      if (row !== column) pairs.push({ from, to, count: doc.matrix[row]![column]! });
    });
  });
  return pairs.sort((a, b) => b.count - a.count).slice(0, 10);
}

export type { ChartSpec };
