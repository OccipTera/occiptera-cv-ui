import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { EpochPoint } from './runs.ts';
import { seriesFrom, windowSeries, TrainingChart } from './TrainingChart.tsx';

const epochs: EpochPoint[] = [
  { epoch: 1, boxLoss: 1.2, map5095: 0.1 },
  { epoch: 2, boxLoss: 0.9, map5095: 0.25 },
  { epoch: 3, boxLoss: 0.7, map5095: 0.4 },
];

describe('the chart series', () => {
  it('makes one series per metric, keeping the epochs where the metric is missing as null', () => {
    const [loss, map] = seriesFrom([
      { epoch: 1, boxLoss: 1.2, map5095: 0.1 },
      { epoch: 2, boxLoss: null, map5095: 0.25 },
      { epoch: 3, boxLoss: 0.9, map5095: null },
    ]);
    expect(loss?.label).toBe('Box loss');
    expect(loss?.kind).toBe('lower');
    expect(loss?.values).toEqual([
      { epoch: 1, value: 1.2 },
      { epoch: 2, value: null },
      { epoch: 3, value: 0.9 },
    ]);
    expect(map?.label).toBe('mAP50-95');
    expect(map?.kind).toBe('higher');
    expect(map?.values).toEqual([
      { epoch: 1, value: 0.1 },
      { epoch: 2, value: 0.25 },
      { epoch: 3, value: null },
    ]);
  });

  it('windows the series to the latest epochs, and leaves them alone without a window', () => {
    const series = seriesFrom(epochs);
    expect(windowSeries(series, null)).toBe(series);
    const lastTwo = windowSeries(series, 2);
    expect(lastTwo[0]!.values.map((p) => p.epoch)).toEqual([2, 3]);
    expect(lastTwo[1]!.values.map((p) => p.epoch)).toEqual([2, 3]);
    // The input is not cut.
    expect(series[0]!.values).toHaveLength(3);
  });
});

describe('the training chart', () => {
  it('draws a dot for every epoch of every series that has a value', () => {
    render(<TrainingChart series={seriesFrom(epochs)} />);
    const chart = screen.getByRole('img');
    expect(chart).toHaveAttribute('aria-label', 'Box loss: 1.2, 0.9, 0.7; mAP50-95: 0.1, 0.25, 0.4');
    expect(chart.querySelectorAll('.training-chart-dot')).toHaveLength(6); // 3 epochs x 2 series
    expect(chart.querySelectorAll('.training-chart-line')).toHaveLength(2);
    // The loss curve is dashed so the two stay apart.
    const [loss, map] = chart.querySelectorAll('.training-chart-line');
    expect(loss).toHaveAttribute('stroke-dasharray', '6,4');
    expect(map).not.toHaveAttribute('stroke-dasharray');
  });

  it('skips the epochs where a metric is missing, without breaking the line count', () => {
    render(
      <TrainingChart
        series={seriesFrom([
          { epoch: 1, boxLoss: 1.2, map5095: 0.1 },
          { epoch: 2, boxLoss: null, map5095: 0.25 },
          { epoch: 3, boxLoss: 0.7, map5095: null },
        ])}
      />,
    );
    const chart = screen.getByRole('img');
    expect(chart.querySelectorAll('.training-chart-dot')).toHaveLength(4); // 2 per series
  });

  it('handles a single epoch without drawing a line', () => {
    render(<TrainingChart series={seriesFrom([{ epoch: 1, boxLoss: 1.2, map5095: 0.1 }])} />);
    const chart = screen.getByRole('img');
    expect(chart.querySelectorAll('.training-chart-dot')).toHaveLength(2);
    expect(chart.querySelectorAll('.training-chart-line')).toHaveLength(2);
    expect(chart.querySelectorAll('polygon')).toHaveLength(0); // no area under a single point
  });

  it('shows the empty state when nothing has a value', () => {
    render(<TrainingChart series={seriesFrom([])} />);
    expect(screen.getByRole('img', { name: 'No epochs yet' })).toBeInTheDocument();
    render(
      <TrainingChart
        series={[
          { label: 'Box loss', color: '#8b5cf6', kind: 'lower', values: [{ epoch: 1, value: null }] },
          { label: 'mAP50-95', color: '#06b6d4', kind: 'higher', values: [{ epoch: 1, value: null }] },
        ]}
      />,
    );
    expect(screen.getAllByRole('img', { name: 'No epochs yet' })).toHaveLength(2);
  });
});
