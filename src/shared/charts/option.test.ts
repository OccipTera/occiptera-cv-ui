import { describe, expect, it } from 'vitest';
import { renderToSvgString } from '@/test/renderChartSvg.ts';
import { toEChartsOption, type ChartTheme } from './echartsOption.ts';
import type { BarChartSpec, HeatmapChartSpec, LineChartSpec } from './spec.ts';

const theme: ChartTheme = { font: 'Inter', tokens: { '--accent': '#4f5df0', '--teal': '#0f9fa8', '--text': '#111', '--on-accent': '#fff', '--accent-soft': '#eef', '--surface': '#fff', '--border': '#ddd', '--muted': '#666' } };

function line(points: number, extra: Partial<LineChartSpec> = {}): LineChartSpec {
  const xs = Array.from({ length: points }, (_, i) => i + 1);
  return {
    kind: 'line',
    title: 'Loss',
    description: 'How wrong the model still is.',
    x: { label: 'Epoch', values: xs },
    y: 'auto',
    series: [
      { id: 'train', label: 'Training', colorToken: '--accent', values: xs.map((x) => 1 / x) },
      { id: 'val', label: 'Validation', colorToken: '--teal', dashed: true, values: xs.map((x) => 1.2 / x) },
      { id: 'none', label: 'Never recorded', colorToken: '--teal', values: xs.map(() => null) },
    ],
    ...extra,
  };
}

/* eslint-disable @typescript-eslint/no-explicit-any */
const seriesOf = (spec: LineChartSpec, hidden: string[] = []) => (toEChartsOption(spec, theme, hidden) as any).series as any[];

const matrix: HeatmapChartSpec = {
  kind: 'heatmap',
  title: 'Confusion matrix',
  description: 'Each row is a real class.',
  rows: ['car', 'truck'],
  columns: ['car', 'truck'],
  rowLabel: 'True class',
  columnLabel: 'Predicted class',
  cells: [
    { row: 0, column: 0, value: 0.9, label: '90%' },
    { row: 0, column: 1, value: 0.1, label: '10%' },
    { row: 1, column: 0, value: 0.2, label: '20%' },
    { row: 1, column: 1, value: 0.8, label: '80%' },
  ],
};

describe('the line option', () => {
  it('draws one line per series with data, dashed where asked, in the token colour', () => {
    const [a, b, ...rest] = seriesOf(line(10));
    expect(rest).toHaveLength(0);
    expect(a.lineStyle).toMatchObject({ type: 'solid', color: '#4f5df0' });
    expect(b.lineStyle).toMatchObject({ type: 'dashed', color: '#0f9fa8' });
  });

  it('leaves out hidden series', () => {
    expect(seriesOf(line(10), ['train']).map((s) => s.id)).toEqual(['val']);
  });

  it('shows dots up to 100 points and not above', () => {
    expect(seriesOf(line(100))[0].showSymbol).toBe(true);
    expect(seriesOf(line(101))[0].showSymbol).toBe(false);
  });

  it('samples with lttb above 500 points only', () => {
    expect(seriesOf(line(500))[0].sampling).toBeUndefined();
    expect(seriesOf(line(501))[0].sampling).toBe('lttb');
  });

  it('marks the highlighted band on the first drawn series', () => {
    const [a, b] = seriesOf(line(10, { highlight: [4, 6] }));
    expect(a.markArea.data).toEqual([[{ xAxis: 4 }, { xAxis: 6 }]]);
    expect(b.markArea).toBeUndefined();
  });

  it('draws the dotted vertical marker line at the x value the spec names, and none without it', () => {
    const [a, b] = seriesOf(line(10, { marker: 4 }));
    expect(a.markLine.data).toEqual([{ xAxis: 4 }]);
    expect(a.markLine.lineStyle).toMatchObject({ type: [2, 4] });
    expect(b.markLine).toBeUndefined();
    expect(seriesOf(line(10))[0].markLine).toBeUndefined();
  });

  it('names the highlighted band when the spec carries a label', () => {
    const [a] = seriesOf(line(10, { highlight: [4, 6], highlightLabel: 'Last 8 epochs' }));
    expect(a.markArea.label).toMatchObject({ show: true, formatter: 'Last 8 epochs' });
    const [plain] = seriesOf(line(10, { highlight: [4, 6] }));
    expect(plain.markArea.label).toBeUndefined();
  });

  it('fixes the y range when given and lets it float otherwise', () => {
    expect((toEChartsOption(line(5, { y: [0, 1] }), theme) as any).yAxis).toMatchObject({ min: 0, max: 1 });
    expect((toEChartsOption(line(5), theme) as any).yAxis.min).toBeUndefined();
  });

  it('turns the library legend off and keeps the description for assistive technology', () => {
    const option = toEChartsOption(line(5), theme) as any;
    expect(option.legend).toBeUndefined();
    expect(option.aria.label.description).toContain('How wrong the model still is.');
  });

  it('escapes series names in the tooltip', () => {
    const spec = line(3, { series: [{ id: 'x', label: '<b>bad</b>', colorToken: '--accent', values: [1, 2, 3] }] });
    const html = (toEChartsOption(spec, theme) as any).tooltip.formatter([{ value: [1, 1], seriesName: '<b>bad</b>', color: '#000' }]);
    expect(html).not.toContain('<b>bad</b>');
    expect(html).toContain('&lt;b&gt;bad');
  });

  it('draws the end label on the series that carry one and moves colliding letters apart', () => {
    const xs = [1, 2, 3];
    const spec: LineChartSpec = {
      kind: 'line',
      title: 'Loss',
      description: 'How wrong the model still is.',
      x: { label: 'Epoch', values: xs },
      y: 'auto',
      series: [
        { id: 'a', label: 'A', colorToken: '--accent', endLabel: 'A', values: [1, 1, 1] },
        { id: 'b', label: 'B', colorToken: '--teal', endLabel: 'B', values: [1, 1, 1] },
      ],
    };
    const [a, b] = seriesOf(spec);
    expect(a.endLabel).toMatchObject({ show: true, formatter: 'A' });
    expect(a.labelLayout).toEqual({ moveOverlap: 'shiftY' });
    expect(b.endLabel).toMatchObject({ show: true, formatter: 'B' });
    const svg = renderToSvgString(spec, theme);
    expect(svg).toContain('>A<');
    expect(svg).toContain('>B<');
    // The two letters end at the same place along x; labelLayout moves them apart along y.
    const ys = [...svg.matchAll(/translate\(([\d.-]+) ([\d.-]+)\)[^>]*>([AB])</g)].map((m) => m[2]);
    expect(ys).toHaveLength(2);
    expect(ys[0]).not.toBe(ys[1]);
  });

  it('leaves out the end label when no series carries one', () => {
    const [a] = seriesOf(line(10));
    expect(a.endLabel).toBeUndefined();
    expect(a.labelLayout).toBeUndefined();
  });

  it('leaves out the dot on every epoch when points is false', () => {
    expect(seriesOf(line(10, { points: false }))[0].showSymbol).toBe(false);
    expect(seriesOf(line(10))[0].showSymbol).toBe(true);
  });
});

describe('the heatmap option', () => {
  it('puts every cell on the grid with its own label', () => {
    const option = toEChartsOption(matrix, theme) as any;
    const data = option.series[0].data;
    expect(data.map((d: any) => d.value)).toEqual([[0, 0, 0.9], [1, 0, 0.1], [0, 1, 0.2], [1, 1, 0.8]]);
    expect(data.map((d: any) => d.label.formatter)).toEqual(['90%', '10%', '20%', '80%']);
    expect(option.xAxis.data).toEqual(['car', 'truck']);
    expect(option.yAxis.inverse).toBe(true);
  });

  it('draws light text on dark cells and dark text on light ones', () => {
    const data = (toEChartsOption(matrix, theme) as any).series[0].data;
    expect(data[0].label.color).toBe('#fff');
    expect(data[1].label.color).toBe('#111');
  });
});

describe('rendering on the server', () => {
  it('draws the axis name, the tick labels and no legend text for a line chart', () => {
    const svg = renderToSvgString(line(10, { y: [0, 1] }), theme);
    expect(svg).toContain('<svg');
    expect(svg).toContain('Epoch');
    expect(svg).toContain('0.5');
    expect(svg).not.toContain('Never recorded');
  });

  it('draws a heatmap with its cell labels and class names', () => {
    const svg = renderToSvgString(matrix, theme);
    expect(svg).toContain('90%');
    expect(svg).toContain('80%');
    expect(svg).toContain('truck');
    expect(svg).toContain('Predicted class');
  });
});

const HOSTILE = '<img src=x onerror=alert(1)>';
const bars: BarChartSpec = {
  kind: 'bar',
  title: 'Class balance by split',
  description: 'Boxes per class.',
  categories: [HOSTILE, 'person'],
  stacked: true,
  y: 'count',
  series: [
    { id: 'train', label: 'Train', colorToken: '--accent', values: [1504, 512] },
    { id: 'val', label: 'Validation', colorToken: '--accent', values: [376, 128] },
  ],
};

describe('the bar option', () => {
  const option = (spec: BarChartSpec) => toEChartsOption(spec, theme) as any;

  it('draws one bar series per series, stacked or side by side, in the token colour', () => {
    const stacked = option(bars).series;
    expect(stacked.map((s: any) => [s.id, s.type, s.stack, s.color])).toEqual([['train', 'bar', 'total', '#4f5df0'], ['val', 'bar', 'total', '#4f5df0']]);
    const grouped = option({ ...bars, stacked: false }).series;
    expect(grouped.every((s: any) => s.stack === undefined)).toBe(true);
  });

  it('steps a percent axis by 10 up to the next ten above the tallest bar, and leaves counts to the library', () => {
    const percent = option({ ...bars, y: 'percent' }).yAxis;
    expect(percent.interval).toBe(10);
    expect(percent.max({ max: 33 })).toBe(40);
    expect(percent.max({ max: 40 })).toBe(40);
    expect(percent.max({ max: 3 })).toBe(10);
    expect(option({ ...bars, y: 'count' }).yAxis.interval).toBeUndefined();
  });

  it('keeps a class named like markup as plain text in the axis, the tooltip and the drawing', () => {
    const o = option(bars);
    // The axis holds the name as text; the SVG renderer writes it as text, never as a tag.
    expect(o.xAxis.data[0]).toBe(HOSTILE);
    const tip: string = o.tooltip.formatter([{ dataIndex: 0, seriesIndex: 0 }, { dataIndex: 0, seriesIndex: 1 }]);
    expect(tip).not.toContain('<img');
    expect(tip).toContain('&lt;img src=x onerror=alert(1)&gt;');
    const hostileSeries = option({ ...bars, series: [{ id: 'a', label: HOSTILE, colorToken: '--accent', values: [1, 2] }] });
    expect(hostileSeries.tooltip.formatter([{ dataIndex: 1, seriesIndex: 0 }])).not.toContain('<img');
    const svg = renderToSvgString(bars, theme);
    expect(svg).not.toContain('<img');
    expect(svg).toContain('&lt;img');
  });

  it('words counts with separators and percents with a sign', () => {
    expect(option(bars).tooltip.formatter([{ dataIndex: 0, seriesIndex: 0 }])).toContain('1,504');
    const pct = option({ ...bars, y: 'percent', series: [{ id: 'train', label: 'Train', colorToken: '--accent', values: [33, 24.9] }] });
    expect(pct.tooltip.formatter([{ dataIndex: 1, seriesIndex: 0 }])).toContain('24.9%');
    expect(pct.yAxis.axisLabel.formatter(30)).toBe('30%');
  });
});
