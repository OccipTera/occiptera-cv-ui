import type { BarChartSpec } from '@/shared/charts/spec.ts';
import type { HealthReport } from './queries.ts';

const SERIES = (train: number[], val: number[]) => [
  { id: 'train', label: 'Train', colorToken: '--accent', values: train },
  { id: 'val', label: 'Validation', colorToken: '--brand-orange', values: val },
];

/** Each split's share of its own total, in percent with one decimal, so a 4:1 split does not flatten the validation bars. */
function shares(values: number[]): number[] {
  const total = values.reduce((a, b) => a + b, 0);
  return values.map((v) => (total > 0 ? Math.round((v / total) * 1000) / 10 : 0));
}

const pct = (share: number) => `${parseFloat((share * 100).toPrecision(2))}%`;

/** The bins from the first to the last that hold anything in either split, so a long empty tail does not squeeze the bars. */
function used(h: { train: number[]; val: number[] }): [number, number] {
  const some = h.train.map((t, i) => t + (h.val[i] ?? 0) > 0);
  const first = some.indexOf(true);
  return first < 0 ? [0, h.train.length] : [first, some.lastIndexOf(true) + 1];
}

/** The four charts of a report, as specs for the shared chart component. */
export function chartSpecs(report: HealthReport): BarChartSpec[] {
  const { classes, histograms: h } = report;
  const [bLo, bHi] = used(h.boxArea);
  const box = (list: number[]) => shares(list).slice(bLo, bHi);
  const boxRange = h.boxArea.train.map((_, i) => `${pct(h.boxArea.edges[i] ?? 0)}-${pct(h.boxArea.edges[i + 1] ?? 0)} of the frame`).slice(bLo, bHi);
  const boxLabels = h.boxArea.train.map((_, i) => pct(h.boxArea.edges[i] ?? 0)).slice(bLo, bHi);
  const [oLo, oHi] = used(h.objectsPerFrame);
  const last = h.objectsPerFrame.train.length - 1;
  const objectName = (i: number) => (i === last ? `${i}+` : String(i));
  const objectLabels = h.objectsPerFrame.train.map((_, i) => objectName(i)).slice(oLo, oHi);
  const timelineLabels = h.timeline.train.map((_, i) => String(Math.round(h.timeline.edges[i] ?? 0)));
  const timelineRange = h.timeline.train.map((_, i) => `Frames ${Math.round(h.timeline.edges[i] ?? 0)}-${Math.round(h.timeline.edges[i + 1] ?? 0)}`);
  return [
    {
      kind: 'bar', title: 'Class balance by split', description: 'Boxes per class in train and validation.', categories: classes.map((c) => c.name || String(c.id)),
      series: SERIES(classes.map((c) => c.trainInstances), classes.map((c) => c.valInstances)), stacked: true, y: 'count',
    },
    {
      kind: 'bar', title: 'Box size', description: "Share of each split's boxes by box area as a share of the frame (log bins).", categories: boxLabels, details: boxRange,
      series: SERIES(box(h.boxArea.train), box(h.boxArea.val)), stacked: false, y: 'percent',
    },
    {
      kind: 'bar', title: 'Objects per frame', description: "Share of each split's frames by number of boxes.", categories: objectLabels,
      series: SERIES(shares(h.objectsPerFrame.train).slice(oLo, oHi), shares(h.objectsPerFrame.val).slice(oLo, oHi)), stacked: false, y: 'percent',
    },
    {
      kind: 'bar', title: 'Timeline', description: `Kept frames across the video, ${h.timeline.train.length} bins: where train and validation frames sit.`, categories: timelineLabels, details: timelineRange,
      series: SERIES(h.timeline.train, h.timeline.val), stacked: true, y: 'count',
    },
  ];
}
