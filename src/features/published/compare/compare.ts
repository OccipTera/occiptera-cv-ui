import type { components } from '@/shared/api/schema';
import type { LineChartSpec } from '@/shared/charts/spec.ts';
import { presetById, type ContractChart, type ContractMetric, type ContractParameter, type TrainingContract } from '@/features/train/contract.ts';
import { earlierValue, parseMetrics, type EpochPoint, type RunMetrics } from '@/features/train/runs.ts';

/** One run of the comparison, in the shape the API's `TrainingComparison` answer gives it. */
export type CompareRun = components['schemas']['ComparisonRun'];

/** What a score cell holds: a value, or the reason there is none. */
export type ScoreCellKind = 'value' | 'not-comparable' | 'not-recorded';

/** One run's cell in a score row. */
export type ScoreCell = { kind: ScoreCellKind; text: string; best: boolean };

/** The two groups of the scores table: the scores, then the validation losses. */
export type ScoreGroup = 'Scores' | 'Validation losses';

/** One row of the scores table: a metric, its group, one cell per run, and a note when the losses are unranked. */
export type ScoreRow = { label: string; group: ScoreGroup; cells: ScoreCell[]; note?: string };

/** One row of the settings table: a setting, its shown text per run, and whether the runs differ on it. */
export type SettingRow = { label: string; cells: string[]; differs: boolean };

/** One curve card: a contract chart the comparison draws, with the lines for the chosen metric. */
export type CompareChartCard = {
  /** The contract chart's title. */
  title: string;
  /** The metric ids the card can draw, in the contract's order. */
  metricIds: string[];
  /** The line chart for one chosen metric: one series per run whose family lists it, the run's letter at the line's end, the `--series-N` colour by position. */
  specFor: (metricId: string) => LineChartSpec;
  /** The loss-scales sentence, when the compared base models differ; undefined otherwise. */
  note?: string;
};

const NOT_COMPARABLE = 'Not comparable';
const NOT_RECORDED = 'Not recorded';
const NOT_USED = 'Not used';
const NOT_RANKED_LOSSES = 'Not ranked: loss scales differ between base models.';
const LOSS_SCALES = "Loss scales differ between base models: read each line's shape, not its height.";

/** The runs' letters: A for the oldest, B for the next, and so on (runs arrive oldest first). */
export function letters(count: number): string[] {
  return Array.from({ length: count }, (_, index) => String.fromCharCode(65 + index));
}

/**
 * The task an output's settings name, the way the picker reads it: the recorded task, or "" when none is
 * recorded. The Train page compares it to decide whether a finished run has another finished run to compare with.
 */
export function taskOf(settings: Record<string, unknown> | null | undefined): string {
  return settings?.task == null ? '' : String(settings.task);
}

/** The run's metrics, read the way the results panel reads them. */
function metricsOf(run: CompareRun): RunMetrics {
  return parseMetrics({ epochs: run.epochs ?? [], bestEpoch: run.bestEpoch, family: run.family });
}

/** The point a run is judged on: its best epoch's, else its last one. */
function comparisonPoint(metrics: RunMetrics): EpochPoint | undefined {
  if (metrics.bestEpoch != null) {
    const at = metrics.epochs.find((point) => point.epoch === metrics.bestEpoch);
    if (at) return at;
  }
  return metrics.epochs[metrics.epochs.length - 1];
}

/** Whether every compared run has the same base model; the losses are ranked only then. */
function sameBaseModel(runs: CompareRun[]): boolean {
  return runs.length > 0 && runs.every((run) => run.modelId === runs[0]!.modelId);
}

/** Marks the best cells of one score row, on the shown (rounded) values, unless the losses are unranked. */
function markBest(cells: ScoreCell[], metric: ContractMetric, unranked: boolean): void {
  if (unranked) return;
  const shown = cells.filter((cell) => cell.kind === 'value');
  if (shown.length < 2) return;
  const values = shown.map((cell) => Number(cell.text));
  if (values.every((value) => value === values[0])) return;
  const best = metric.better === 'lower' ? Math.min(...values) : Math.max(...values);
  for (const cell of shown) cell.best = Number(cell.text) === best;
}

/**
 * The scores table: one row per contract metric that at least one compared run's family lists, without the
 * training-split losses. The scores come first in contract order, then the validation losses, each loss row
 * named after the loss chart's view. A run's cell is its value at the best epoch (else its last point), to
 * three decimals; the best is judged on the shown values by the metric's `better`, ties all marked. The losses
 * are ranked only when every compared run has the same base model, else shown unmarked with the note.
 */
export function scoreRows(contract: TrainingContract, runs: CompareRun[]): ScoreRow[] {
  const viewLabelByMetric = new Map<string, string>();
  for (const chart of contract.charts) {
    for (const view of chart.views ?? []) {
      for (const id of view.metrics) if (!viewLabelByMetric.has(id)) viewLabelByMetric.set(id, view.label);
    }
  }
  const lossesUnranked = !sameBaseModel(runs);
  const scores: ScoreRow[] = [];
  const losses: ScoreRow[] = [];
  for (const metric of contract.metrics) {
    if (metric.split === 'train') continue;
    if (!runs.some((run) => metric.families.includes(run.family))) continue;
    const isLoss = metric.split === 'val';
    const viewLabel = viewLabelByMetric.get(metric.id);
    const cells: ScoreCell[] = runs.map((run) => {
      if (!metric.families.includes(run.family)) return { kind: 'not-comparable' as const, text: NOT_COMPARABLE, best: false };
      const value = comparisonPoint(metricsOf(run))?.values[metric.id];
      if (value == null) return { kind: 'not-recorded' as const, text: NOT_RECORDED, best: false };
      return { kind: 'value' as const, text: value.toFixed(3), best: false };
    });
    markBest(cells, metric, isLoss && lossesUnranked);
    const row: ScoreRow = { label: isLoss && viewLabel != null ? `${viewLabel} loss` : metric.label, group: isLoss ? 'Validation losses' : 'Scores', cells };
    if (isLoss && lossesUnranked) row.note = NOT_RANKED_LOSSES;
    if (isLoss) losses.push(row);
    else scores.push(row);
  }
  return [...scores, ...losses];
}

/** One settings row: its shown texts and whether they are not all equal. */
function settingRow(label: string, cells: string[]): SettingRow {
  return { label, cells, differs: new Set(cells).size > 1 };
}

/** The tag a preset cell carries when the run changed the preset's settings, and what it means. */
export const CHANGED_TAG = ' (changed)';
export const CHANGED_NOTE = '(changed): the run started from this preset and its settings were then edited. Rows marked differs show what differs.';

/** The preset cell of a run: the preset's label, or its id, or "Not recorded", marked changed when the run changed it. */
function presetText(contract: TrainingContract, run: CompareRun): string {
  const id = run.settings?.preset;
  const preset = presetById(contract, id == null ? null : String(id));
  let text = preset?.label ?? (id == null ? NOT_RECORDED : String(id));
  if (run.settings?.presetChanged === true) text += CHANGED_TAG;
  return text;
}

/** One parameter cell of a run: "Not used" when the family lacks it, "Not recorded" when never saved, else the value. */
function parameterText(run: CompareRun, parameter: ContractParameter): string {
  if (!parameter.families.includes(run.family)) return NOT_USED;
  const value = earlierValue(run.settings ?? {}, parameter);
  return value == null ? NOT_RECORDED : String(value);
}

/**
 * The settings table: the base model, the model family, the preset (marked changed when the run changed it),
 * then the contract's parameters that at least one compared family uses, in contract order, read with
 * `earlierValue`. A setting the family does not have reads "Not used"; one never saved reads "Not recorded".
 * A row differs when its shown texts are not all equal.
 */
export function settingRows(contract: TrainingContract, runs: CompareRun[], modelNames: Record<string, string>): SettingRow[] {
  const families = new Set(runs.map((run) => run.family));
  const rows: SettingRow[] = [
    settingRow('Base model', runs.map((run) => (run.modelId != null ? modelNames[run.modelId] ?? run.modelId : NOT_RECORDED))),
    settingRow('Model family', runs.map((run) => contract.families.find((family) => family.id === run.family)?.label ?? run.family)),
    settingRow('Preset', runs.map((run) => presetText(contract, run))),
  ];
  for (const parameter of contract.parameters) {
    if (!parameter.families.some((family) => families.has(family))) continue;
    rows.push(settingRow(parameter.label, runs.map((run) => parameterText(run, parameter))));
  }
  return rows;
}

/** One drawn run with its letters and colour, by position. */
type DrawnRun = { run: CompareRun; metrics: RunMetrics; letter: string; token: string; name: string };

/** The line chart for one chosen metric: one series per run whose family lists it, the letter at the line's end. */
function lineSpecForMetric(chart: ContractChart, metricId: string, drawn: DrawnRun[], metricById: Map<string, ContractMetric>): LineChartSpec {
  const metric = metricById.get(metricId);
  const epochs = new Set<number>();
  for (const entry of drawn) for (const point of entry.metrics.epochs) epochs.add(point.epoch);
  const xs = [...epochs].sort((a, b) => a - b);
  return {
    kind: 'line',
    title: chart.title,
    description: metric?.help ?? '',
    x: { label: 'Epoch', values: xs },
    y: chart.y,
    series: drawn.map((entry) => ({
      id: entry.run.runId,
      label: entry.name === '' ? entry.letter : `${entry.letter} ${entry.name}`,
      colorToken: entry.token,
      endLabel: entry.letter,
      values: xs.map((x) => entry.metrics.epochs.find((point) => point.epoch === x)?.values[metricId] ?? null),
    })),
  };
}

/**
 * One card per contract chart that applies to at least one compared run's family. Each card builds the line
 * chart for a chosen metric: one series per run whose family lists it (a run whose family lacks the metric is
 * not drawn), the run's letter at the line's end, the `--series-N` colour by position. The legend names each
 * run by its letter and its base model (`modelNames`), so colour is never the only cue. The loss card carries
 * the loss-scales sentence when the compared base models differ.
 */
export function chartCards(contract: TrainingContract, runs: CompareRun[], modelNames: Record<string, string> = {}): CompareChartCard[] {
  const metricById = new Map(contract.metrics.map((metric) => [metric.id, metric]));
  const families = new Set(runs.map((run) => run.family));
  const lettersOf = letters(runs.length);
  const lossesUnranked = !sameBaseModel(runs);
  const entries: DrawnRun[] = runs.map((run, index) => ({
    run,
    metrics: metricsOf(run),
    letter: lettersOf[index]!,
    token: `--series-${index + 1}`,
    name: run.modelId != null ? modelNames[run.modelId] ?? run.modelId : '',
  }));
  return contract.charts
    .filter((chart) => chart.families == null || chart.families.some((family) => families.has(family)))
    .map((chart) => {
      const card: CompareChartCard = {
        title: chart.title,
        metricIds: chart.views && chart.views.length > 0 ? [...new Set(chart.views.flatMap((view) => view.metrics))] : chart.metrics,
        specFor: (metricId: string) => lineSpecForMetric(chart, metricId, entries.filter((entry) => metricById.get(metricId)?.families.includes(entry.run.family) === true), metricById),
      };
      if ((chart.views?.length ?? 0) > 0 && lossesUnranked) card.note = LOSS_SCALES;
      return card;
    });
}