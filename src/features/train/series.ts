import type { ChartSpec, LineChartSpec } from '@/shared/charts/spec.ts';
import { formatTick } from '@/shared/charts/format.ts';
import type { EpochPoint } from './runs.ts';

export { formatTick };

/** The most recent `windowSize` epochs (all of them when null). */
export function windowSeries(epochs: EpochPoint[], windowSize: number | null): EpochPoint[] {
  if (windowSize == null || epochs.length === 0) return epochs;
  const first = Math.max(...epochs.map((e) => e.epoch)) - windowSize + 1;
  return epochs.filter((e) => e.epoch >= first);
}

/**
 * The charts a run's per-epoch numbers can draw today: "Loss" (box loss) and "Accuracy" (mAP50-95), each with its own y-axis.
 * A chart none of whose metrics were recorded is left out, so an old run does not show a line it never had.
 */
export function trainingChartSpecs(epochs: EpochPoint[]): LineChartSpec[] {
  const x = { label: 'Epoch', values: epochs.map((e) => e.epoch) };
  const specs: LineChartSpec[] = [
    {
      kind: 'line',
      title: 'Loss',
      description: 'How wrong the model still is. Lower is better; the line should fall and level off.',
      x,
      y: 'auto',
      series: [{ id: 'boxLoss', label: 'Box loss', colorToken: '--accent', dashed: true, values: epochs.map((e) => e.boxLoss ?? null) }],
    },
    {
      kind: 'line',
      title: 'Accuracy',
      description: 'Overall accuracy after each epoch (mAP50-95). Higher is better.',
      x,
      y: 'auto',
      series: [{ id: 'map5095', label: 'mAP50-95', colorToken: '--teal', values: epochs.map((e) => e.map5095 ?? null) }],
    },
  ];
  return specs.filter((s) => s.series.some((line) => line.values.some((v) => v != null)));
}

export type { ChartSpec };
