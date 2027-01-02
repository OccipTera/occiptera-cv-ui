/** The library-neutral description of a chart. Features build these; only the two files that know the chart library read them. */

export interface ChartSeries {
  id: string;
  /** What the legend, the tooltip and the data table call the line. */
  label: string;
  /** A CSS custom property from tokens.css, for example `--accent`. */
  colorToken: string;
  dashed?: boolean;
  /** A short word drawn at the end of the line, for example the run's letter in a comparison; colliding ones are moved apart. */
  endLabel?: string;
  /** One value per entry of `x.values`; null where the run has no number. */
  values: (number | null)[];
}

export interface HeatmapCell {
  row: number;
  column: number;
  value: number;
  /** The text drawn in the cell, for example "90%". */
  label: string;
  /** Nothing to measure here (a row with no validation pictures): drawn as a dashed empty cell, not as 0%. */
  empty?: boolean;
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
  /** False leaves out the dot on every epoch, which clutters several lines; absent or true keeps the dots (up to the library's limit). */
  points?: false;
  /** A band along x, for example the best epoch. */
  highlight?: [number, number];
  /** The words drawn at the top of the highlighted band, for example "Last 8 epochs". */
  highlightLabel?: string;
  /** The x value of a dotted vertical line, for example the run's best epoch; absent leaves the line out. */
  marker?: number;
}

export interface HeatmapChartSpec extends ChartBase {
  kind: 'heatmap';
  rows: string[];
  columns: string[];
  cells: HeatmapCell[];
  rowLabel?: string;
  columnLabel?: string;
}

export interface BarSeries {
  id: string;
  /** What the legend, the tooltip and the data table call the series. */
  label: string;
  /** A CSS custom property from tokens.css, for example `--accent`. */
  colorToken: string;
  /** One value per category. */
  values: number[];
}

/** Bars per category: side by side, or stacked on each other. The legend is plain chips (no toggle). */
export interface BarChartSpec extends ChartBase {
  kind: 'bar';
  /** User text (class names): drawn and written into tooltips only as escaped text. */
  categories: string[];
  /** A fuller name per category for the tooltip and the screen-reader line ("Frames 0-21" under the axis label "0"). */
  details?: string[];
  series: BarSeries[];
  stacked: boolean;
  /** How the values read: a count, or a percent (the tooltip and the axis then add a % sign). */
  y: 'count' | 'percent';
  /** The words under the axis, for example "Class". */
  xLabel?: string;
}

export type ChartSpec = LineChartSpec | HeatmapChartSpec | BarChartSpec;

/** The series that have at least one number: the ones a legend lists and a chart draws. */
export function seriesWithData(spec: LineChartSpec): ChartSeries[] {
  return spec.series.filter((s) => s.values.some((v) => v != null));
}
