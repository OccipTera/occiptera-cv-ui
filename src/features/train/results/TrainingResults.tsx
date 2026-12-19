import { useMemo, useState, type ReactNode } from 'react';
import { CircleAlert, CircleCheck, TriangleAlert } from 'lucide-react';
import { Chart } from '@/shared/charts/Chart.tsx';
import { useHiddenSeries } from '@/shared/charts/ChartLegend.tsx';
import { seriesWithData, type LineChartSpec } from '@/shared/charts/spec.ts';
import { Segmented } from '@/shared/ui/Segmented.tsx';
import { tileMetric, type ContractMetric, type TrainingContract } from '../contract.ts';
import type { ConfusionMatrixDocument, EpochPoint, SampleMasksDocument, SamplePredictionsDocument } from '../runs.ts';
import { confusedPairs, heatmapSpecFor, lineSpecFor, windowSeries } from './specs.ts';
import { overfittingRange, overfittingSentence } from './overfitting.ts';
import { SamplePredictions } from './SamplePredictions.tsx';
import './TrainingResults.css';

const NOT_RECORDED = 'Not recorded for this run. Runs trained from now on record it.';
const APPEARS_WHEN_FINISHED = 'Appears when the run finishes';
const APPEARS_WHEN_FINISHED_HINT = "It is made from the best epoch's final check on the validation frames.";

/** One renderer per document type the contract can produce; a type with no renderer here is skipped. */
type DocumentRenderer = (doc: ConfusionMatrixDocument, title: string, help: string) => ReactNode;

const documentRenderers: Record<string, DocumentRenderer> = {
  'confusion-matrix': (doc, title, help) => {
    const spec = heatmapSpecFor(doc, title, help);
    if (!spec) {
      // Above 20 classes a grid would be unreadable: the ten most-confused pairs as a list.
      return (
        <>
          <div className="res-card-head">
            <h3 className="res-card-title">{title}</h3>
          </div>
          <ul className="res-pairs">
            {confusedPairs(doc).map((pair) => (
              <li key={`${pair.from}/${pair.to}`}>
                <span>
                  {pair.from} → {pair.to}
                </span>
                <b>{pair.count}</b>
              </li>
            ))}
          </ul>
          <p className="res-sentence">{help}</p>
        </>
      );
    }
    // The chart carries the title and the sentence itself (figcaption and description).
    return <Chart spec={spec} />;
  },
};

/** The band word and its icon for a tile value, from the metric's bands and how it is judged. */
function bandWord(metric: ContractMetric | undefined, value: number | null): { word: string; icon: ReactNode; className: string } {
  if (value == null) return { word: 'Not recorded', icon: null, className: 'none' };
  const bands = metric?.bands;
  if (metric?.better === 'lower') {
    if (bands?.good != null && value <= bands.good) return { word: 'Good', icon: <CircleCheck aria-hidden="true" />, className: 'good' };
    if (bands?.fair != null && value <= bands.fair) return { word: 'Fair', icon: <CircleAlert aria-hidden="true" />, className: 'fair' };
    return { word: 'Needs work', icon: <TriangleAlert aria-hidden="true" />, className: 'bad' };
  }
  if (bands?.good != null && value >= bands.good) return { word: 'Good', icon: <CircleCheck aria-hidden="true" />, className: 'good' };
  if (bands?.fair != null && value >= bands.fair) return { word: 'Fair', icon: <CircleAlert aria-hidden="true" />, className: 'fair' };
  return { word: 'Needs work', icon: <TriangleAlert aria-hidden="true" />, className: 'bad' };
}

function Tile({ label, help, value, metric }: { label: string; help: string; value: number | null; metric: ContractMetric | undefined }) {
  const band = bandWord(metric, value);
  return (
    <div className="res-tile" role="listitem">
      <div className="res-tile-top">
        <span className="res-tile-label">{label}</span>
        <span className={`res-word ${band.className}`}>
          {band.icon}
          {band.word}
        </span>
      </div>
      <span className={`res-tile-value${value == null ? ' none' : ''}`}>{value == null ? '–' : value.toFixed(2)}</span>
      <p className="res-tile-text">{help}</p>
    </div>
  );
}

/** One line chart: the chart with its legend, and the overfitting warning under the contract's sentence. */
function LineChart({ spec, warn, headerExtra }: { spec: LineChartSpec; warn?: string; headerExtra?: ReactNode }) {
  const [hidden, toggle] = useHiddenSeries();
  return (
    <>
      <Chart spec={spec} hidden={hidden} onToggle={toggle} headerExtra={headerExtra} />
      {warn ? (
        <p className="res-warn" role="status">
          <TriangleAlert aria-hidden="true" />
          <span>{warn}</span>
        </p>
      ) : null}
    </>
  );
}

/**
 * The explained results panel, rendered from the training contract: score tiles, one card per contract
 * chart (its views become a switch, its overfitting check a highlighted band and a warning), one card
 * per document type the contract lists and this file can render, and one "Epochs shown" switch for all
 * the charts. No metric id, chart id or family appears here: everything comes from the contract.
 */
export function TrainingResults({
  contract,
  epochs,
  bestEpoch,
  documents,
  running,
  totalEpochs,
  family,
  samplePredictions,
  sampleMasks,
  sampleMasksListed,
  runId,
}: {
  contract: TrainingContract | undefined;
  epochs: EpochPoint[];
  bestEpoch: number | null | undefined;
  documents: Record<string, ConfusionMatrixDocument> | undefined;
  running: boolean;
  totalEpochs: number;
  /** The run's family: only the metrics that list it are shown (a legacy run has none). */
  family?: string;
  /** The run's sample-predictions document: its card shows only when the contract lists that document too. */
  samplePredictions?: SamplePredictionsDocument;
  /** The run's sample-masks document: the outlines drawn over the sample frames when the contract lists that document too. */
  sampleMasks?: SampleMasksDocument;
  /** The run's documents record has a `sample-masks` key at all, readable or not. */
  sampleMasksListed?: boolean;
  /** The run whose sample predictions the card shows (its links are asked for only when the card is shown). */
  runId: string;
}) {
  const [zoom, setZoom] = useState<number | null>(null);
  const [viewByChart, setViewByChart] = useState<Record<string, string>>({});
  const metricById = useMemo(() => new Map((contract?.metrics ?? []).map((metric) => [metric.id, metric])), [contract]);
  // The run's family: the run's own, else the contract's first family (a legacy run has none).
  const effectiveFamily = family ?? contract?.families[0]?.id;
  const inFamily = (id: string) => (effectiveFamily != null ? metricById.get(id)?.families.includes(effectiveFamily) : false) ?? false;
  // A chart or view is shown only when it has no families or lists the run's family.
  const listed = (families: string[] | undefined) => families == null || (effectiveFamily != null && families.includes(effectiveFamily));
  // The run family's entry: its tiles replace the contract's global ones when it lists them.
  const familyEntry = contract?.families.find((entry) => entry.id === effectiveFamily);
  const tiles = familyEntry?.tiles ?? contract?.tiles ?? [];
  const shown = windowSeries(epochs, zoom);
  // While a run trains the x axis is fixed to 1..total epochs, so the line grows towards the end.
  const xDomain: [number, number] | undefined = running && zoom == null && totalEpochs > 0 ? [1, totalEpochs] : undefined;
  // The sample-predictions card: only when the contract lists that document and the run has it (a running run shows nothing).
  const samplesDoc = contract?.documents?.find((doc) => doc.id === 'sample-predictions');
  const masksDoc = contract?.documents?.find((doc) => doc.id === 'sample-masks');
  const showSamples = samplesDoc != null && !running && samplePredictions != null;
  // The card's title and help come from the sample-masks contract entry when the run has one, else from sample-predictions.
  const samplesTitle = sampleMasksListed && masksDoc ? masksDoc : samplesDoc;

  const note = running
    ? `Epoch ${epochs.length} of ${totalEpochs}. The scores are the latest values and change every epoch.`
    : bestEpoch != null
      ? `${epochs.length} epochs. The scores are from the best epoch, ${bestEpoch}.`
      : `${epochs.length} epochs. The scores are the latest values.`;

  // The tiles read the best epoch's point when the run has one, else the latest.
  const tilePoint = !running && bestEpoch != null ? (epochs.find((p) => p.epoch === bestEpoch) ?? epochs[epochs.length - 1]) : epochs[epochs.length - 1];

  return (
    <div className="res">
      <div className="res-toolbar">
        <span className="res-note">{note}</span>
        <span className="res-zoom">
          Epochs shown
          <Segmented
            label="Epochs shown"
            value={String(zoom)}
            onChange={(value) => setZoom(value === 'null' ? null : Number(value))}
            segments={[
              { value: 'null', label: 'All' },
              { value: '25', label: 'Last 25' },
              { value: '10', label: 'Last 10' },
            ]}
          />
        </span>
      </div>

      <div className={`res-tiles${tiles.length === 5 ? ' res-tiles-5' : ''}`} role="list" aria-label="Scores">
        {tiles.map((tile) => {
          const { metric: metricId, label } = tileMetric(tile);
          if (!inFamily(metricId)) return null;
          const metric = metricById.get(metricId);
          return <Tile key={metricId} label={label ?? metric?.label ?? metricId} help={metric?.help ?? ''} value={tilePoint?.values[metricId] ?? null} metric={metric} />;
        })}
      </div>

      <div className="res-grid">
        {(contract?.charts ?? []).map((chart) => {
          // A chart is shown only when it has no families or lists the run's family; only the metrics
          // that list the run's family are drawn, and a view left without them is dropped.
          if (!listed(chart.families)) return null;
          const views = (chart.views ?? [])
            .filter((view) => listed(view.families))
            .map((view) => ({ ...view, metrics: view.metrics.filter(inFamily) }))
            .filter((view) => view.metrics.length > 0);
          const viewId = viewByChart[chart.id] ?? views[0]?.id;
          const view = views.find((v) => v.id === viewId);
          const metricIds = view ? view.metrics : (chart.metrics ?? []).filter(inFamily);
          if (metricIds.length === 0) return null;
          const spec = lineSpecFor(chart, metricIds, metricById, shown, { xDomain });
          const drawn = seriesWithData(spec);
          // The overfitting check pairs the training and validation series of one quantity.
          let warn: string | undefined;
          let highlight: [number, number] | undefined;
          if (chart.overfitting) {
            for (const quantity of new Set(metricIds.map((id) => metricById.get(id)?.quantity).filter((q): q is string => q != null))) {
              const train = metricIds.map((id) => metricById.get(id)).find((metric) => metric?.quantity === quantity && metric?.split === 'train');
              const val = metricIds.map((id) => metricById.get(id)).find((metric) => metric?.quantity === quantity && metric?.split === 'val');
              if (!train || !val) continue;
              const range = overfittingRange(
                shown.map((p) => p.epoch),
                shown.map((p) => p.values[train.id] ?? null),
                shown.map((p) => p.values[val.id] ?? null),
              );
              if (range) {
                highlight = range;
                warn = overfittingSentence(range[1] - range[0] + 1);
                break;
              }
            }
          }
          const finalSpec = highlight ? { ...spec, highlight, highlightLabel: `Last ${highlight[1] - highlight[0] + 1} epochs` } : spec;
          const switcher =
            views.length > 1 && drawn.length > 0 ? (
              <Segmented
                label={`${chart.title} measured on`}
                value={viewId ?? ''}
                onChange={(next) => setViewByChart((prev) => ({ ...prev, [chart.id]: next }))}
                segments={views.map((v) => ({ value: v.id, label: v.label }))}
              />
            ) : null;
          return (
            <section className="res-card" key={chart.id}>
              {drawn.length > 0 ? (
                <LineChart spec={finalSpec} warn={warn} headerExtra={switcher} />
              ) : (
                <div className="res-empty" role="status">
                  <span>{NOT_RECORDED}</span>
                </div>
              )}
            </section>
          );
        })}

        {(contract?.documents ?? []).map((doc) => {
          const renderer = documentRenderers[doc.id];
          if (!renderer) return null;
          const data = documents?.[doc.id];
          if (!data) {
            return (
              <section className="res-card" key={doc.id}>
                <div className="res-card-head">
                  <h3 className="res-card-title">{doc.title}</h3>
                </div>
                <div className="res-empty" role="status">
                  {running ? (
                    <>
                      <strong>{APPEARS_WHEN_FINISHED}</strong>
                      <span>{APPEARS_WHEN_FINISHED_HINT}</span>
                    </>
                  ) : (
                    <span>{NOT_RECORDED}</span>
                  )}
                </div>
                {running ? <p className="res-sentence">{doc.help}</p> : null}
              </section>
            );
          }
          return (
            <section className="res-card" key={doc.id}>
              {renderer(data, doc.title, doc.help)}
            </section>
          );
        })}

        {showSamples && samplesTitle ? <SamplePredictions runId={runId} title={samplesTitle.title} help={samplesTitle.help} masks={sampleMasks} masksListed={sampleMasksListed} /> : null}
      </div>
    </div>
  );
}
