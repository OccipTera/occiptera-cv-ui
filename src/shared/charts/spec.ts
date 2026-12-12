/** The library-neutral description of a chart. Features build these; only the two files that know the chart library read them. */

export interface ChartSeries {
  id: string;
  /** What the legend, the tooltip and the data table call the line. */
  label: string;
  /** A CSS custom property from tokens.css, for example `--accent`. */
  colorToken: string;
  dashed?: boolean;
  /** One value per entry of `x.values`; null where the run has no number. */
  values: (number | null)[];
}

export interface HeatmapCell {
  row: number;
  column: number;
  value: number;
  /** The text drawn in the cell, for example "90%". */
  label: string;
}

interface ChartBase {
  title: string;
  /** The sentence that says what the chart shows; it is also read to screen-reader users. */
  description: string;
}

export interface LineChartSpec extends ChartBase {
  kind: 'line';
  series: ChartSeries[];
  x: { label: string; values: number[]; domain?: [number, number] };
  y: 'auto' | [number, number];
  /** A band along x, for example the best epoch. */
  highlight?: [number, number];
  /** The words drawn at the top of the highlighted band, for example "Last 8 epochs". */
  highlightLabel?: string;
}

export interface HeatmapChartSpec extends ChartBase {
  kind: 'heatmap';
  rows: string[];
  columns: string[];
  cells: HeatmapCell[];
  rowLabel?: string;
  columnLabel?: string;
}

export type ChartSpec = LineChartSpec | HeatmapChartSpec;

/** The series that have at least one number: the ones a legend lists and a chart draws. */
export function seriesWithData(spec: LineChartSpec): ChartSeries[] {
  return spec.series.filter((s) => s.values.some((v) => v != null));
}
