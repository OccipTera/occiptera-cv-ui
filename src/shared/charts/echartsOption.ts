import { HeatmapChart, LineChart } from 'echarts/charts';
import { AriaComponent, GridComponent, MarkAreaComponent, TooltipComponent, VisualMapComponent } from 'echarts/components';
import { init, use as registerModules, type EChartsCoreOption } from 'echarts/core';
import { SVGRenderer } from 'echarts/renderers';
import { formatTick } from './format.ts';
import { seriesWithData, type ChartSpec, type HeatmapChartSpec, type LineChartSpec } from './spec.ts';

registerModules([LineChart, HeatmapChart, GridComponent, TooltipComponent, VisualMapComponent, AriaComponent, MarkAreaComponent, SVGRenderer]);

/** Colours and the font as read from tokens.css (see ChartImpl); `tokens` is keyed by custom-property name. */
export interface ChartTheme {
  font: string;
  tokens: Record<string, string>;
}

export const BASE_TOKENS = ['--text', '--muted', '--faint', '--border', '--surface', '--on-accent', '--accent', '--accent-soft'];
const FALLBACK = '#888888';

const POINT_DOTS_MAX = 100;
const SAMPLING_MIN = 500;

function tok(theme: ChartTheme, name: string): string {
  return theme.tokens[name] || FALLBACK;
}

function esc(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

function baseOption(theme: ChartTheme, spec: ChartSpec): EChartsCoreOption {
  return {
    animation: false,
    textStyle: { fontFamily: theme.font, color: tok(theme, '--muted'), fontSize: 11 },
    aria: { enabled: true, label: { description: `${spec.title}. ${spec.description}` }, decal: { show: false } },
  };
}

function lineOption(spec: LineChartSpec, theme: ChartTheme, hidden: string[]): EChartsCoreOption {
  const shown = seriesWithData(spec).filter((s) => !hidden.includes(s.id));
  const points = spec.x.values.length;
  const xs = spec.x.values;
  const xMin = spec.x.domain?.[0] ?? Math.min(...xs);
  const xMax = spec.x.domain?.[1] ?? Math.max(...xs);
  const axisLine = { lineStyle: { color: tok(theme, '--border') } };
  const fixedY = spec.y === 'auto' ? {} : { min: spec.y[0], max: spec.y[1] };

  return {
    ...baseOption(theme, spec),
    grid: { left: 8, right: 16, top: 12, bottom: 30, containLabel: true },
    xAxis: {
      type: 'value',
      min: xMin,
      max: xMax,
      minInterval: 1,
      name: spec.x.label,
      nameLocation: 'middle',
      nameGap: 26,
      nameTextStyle: { color: tok(theme, '--muted'), fontSize: 10, letterSpacing: 0.5 },
      axisLine,
      axisTick: { show: false },
      axisLabel: { color: tok(theme, '--muted'), formatter: (v: number) => formatTick(v) },
      splitLine: { show: true, lineStyle: { color: tok(theme, '--border'), opacity: 0.5 } },
    },
    yAxis: {
      type: 'value',
      ...fixedY,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: tok(theme, '--muted'), formatter: (v: number) => formatTick(v) },
      splitLine: { lineStyle: { color: tok(theme, '--border') } },
    },
    tooltip: {
      trigger: 'axis',
      confine: true,
      appendToBody: false,
      padding: 0,
      borderWidth: 0,
      backgroundColor: 'transparent',
      extraCssText: 'box-shadow:none;',
      axisPointer: { type: 'line', lineStyle: { color: tok(theme, '--muted'), type: 'dashed', opacity: 0.6 } },
      formatter: (raw: unknown) => {
        const list = (Array.isArray(raw) ? raw : [raw]) as Array<{ axisValue?: number; value: [number, number | null]; seriesName: string; color: string }>;
        const at = list[0]?.value?.[0] ?? list[0]?.axisValue;
        const rows = list
          .filter((p) => p.value?.[1] != null)
          .map((p) => `<div class="chart-tip-row"><span class="chart-tip-swatch" style="background:${esc(String(p.color))}"></span><span>${esc(p.seriesName)}</span><b>${formatTick(p.value[1] as number)}</b></div>`)
          .join('');
        return `<div class="chart-tip"><div class="chart-tip-head">${esc(spec.x.label)} ${at ?? ''}</div>${rows}</div>`;
      },
    },
    series: shown.map((s, index) => {
      const color = tok(theme, s.colorToken);
      return {
        id: s.id,
        name: s.label,
        type: 'line',
        data: xs.map((x, i) => [x, s.values[i] ?? null]),
        color,
        connectNulls: false,
        showSymbol: points <= POINT_DOTS_MAX,
        symbol: 'circle',
        symbolSize: 5,
        itemStyle: { color, borderColor: tok(theme, '--surface'), borderWidth: 1 },
        lineStyle: { color, width: 2, type: s.dashed ? 'dashed' : 'solid' },
        emphasis: { disabled: false, focus: 'none', scale: 1.4 },
        ...(points > SAMPLING_MIN ? { sampling: 'lttb' } : {}),
        ...(index === 0 && spec.highlight
          ? { markArea: { silent: true, itemStyle: { color, opacity: 0.08 }, data: [[{ xAxis: spec.highlight[0] }, { xAxis: spec.highlight[1] }]] } }
          : {}),
      };
    }),
  };
}

function heatmapOption(spec: HeatmapChartSpec, theme: ChartTheme): EChartsCoreOption {
  const values = spec.cells.map((c) => c.value);
  const min = Math.min(0, ...values);
  const max = Math.max(1e-9, ...values);
  const dark = tok(theme, '--text');
  const light = tok(theme, '--on-accent');
  return {
    ...baseOption(theme, spec),
    grid: { left: 8, right: 8, top: 24, bottom: 8, containLabel: true },
    xAxis: {
      type: 'category',
      data: spec.columns,
      position: 'top',
      name: spec.columnLabel ?? '',
      nameLocation: 'middle',
      nameGap: 28,
      splitArea: { show: false },
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: tok(theme, '--muted') },
    },
    yAxis: {
      type: 'category',
      data: spec.rows,
      inverse: true,
      name: spec.rowLabel ?? '',
      nameLocation: 'middle',
      nameGap: 56,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: tok(theme, '--muted') },
    },
    visualMap: { show: false, min, max, dimension: 2, inRange: { color: [tok(theme, '--accent-soft'), tok(theme, '--accent')] } },
    tooltip: {
      confine: true,
      padding: 0,
      borderWidth: 0,
      backgroundColor: 'transparent',
      extraCssText: 'box-shadow:none;',
      formatter: (raw: unknown) => {
        const p = raw as { dataIndex: number };
        const cell = spec.cells[p.dataIndex];
        if (!cell) return '';
        return `<div class="chart-tip"><div class="chart-tip-head">${esc(spec.rows[cell.row] ?? '')} / ${esc(spec.columns[cell.column] ?? '')}</div><div class="chart-tip-row"><b>${esc(cell.label)}</b></div></div>`;
      },
    },
    series: [
      {
        type: 'heatmap',
        data: spec.cells.map((c) => ({
          value: [c.column, c.row, c.value],
          label: { show: true, formatter: c.label, color: (c.value - min) / (max - min) > 0.55 ? light : dark },
        })),
        itemStyle: { borderColor: tok(theme, '--surface'), borderWidth: 2 },
        emphasis: { itemStyle: { borderColor: tok(theme, '--text'), borderWidth: 2 } },
      },
    ],
  };
}

/** The ECharts option for a neutral spec. Pure: the same spec, theme and hidden list give the same option. */
export function toEChartsOption(spec: ChartSpec, theme: ChartTheme, hidden: string[] = []): EChartsCoreOption {
  return spec.kind === 'line' ? lineOption(spec, theme, hidden) : heatmapOption(spec, theme);
}

/** Draws a spec to an SVG string without a browser (ECharts' server-side mode), for tests. */
export function renderToSvgString(spec: ChartSpec, theme: ChartTheme, width = 600, height = 240, hidden: string[] = []): string {
  const instance = init(null, null, { renderer: 'svg', ssr: true, width, height });
  instance.setOption(toEChartsOption(spec, theme, hidden));
  const svg = instance.renderToSVGString();
  instance.dispose();
  return svg;
}
