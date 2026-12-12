import { init } from 'echarts/core';
import { toEChartsOption, type ChartTheme } from '@/shared/charts/echartsOption.ts';
import type { ChartSpec } from '@/shared/charts/spec.ts';

/** Draws a spec to an SVG string without a browser (ECharts' server-side mode), for tests. */
export function renderToSvgString(spec: ChartSpec, theme: ChartTheme, width = 600, height = 240, hidden: string[] = []): string {
  const instance = init(null, null, { renderer: 'svg', ssr: true, width, height });
  instance.setOption(toEChartsOption(spec, theme, hidden));
  const svg = instance.renderToSVGString();
  instance.dispose();
  return svg;
}
