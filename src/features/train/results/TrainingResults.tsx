import { useMemo, useState, type ReactNode } from 'react';
import { CircleAlert, CircleCheck, TriangleAlert } from 'lucide-react';
import { Chart } from '@/shared/charts/Chart.tsx';
import { useHiddenSeries } from '@/shared/charts/ChartLegend.tsx';
import { seriesWithData, type LineChartSpec } from '@/shared/charts/spec.ts';
import { Segmented } from '@/shared/ui/Segmented.tsx';
import { tileMetric, type ContractDocument, type ContractMetric, type TrainingContract } from '../contract.ts';
import type { ConfusionMatrixDocument, CropSummaryDocument, EpochPoint, SampleClassesDocument, SampleMasksDocument, SamplePredictionsDocument } from '../runs.ts';
import { confusedPairs, heatmapSpecFor, lineSpecFor, windowSeries } from './specs.ts';
import { overfittingRange, overfittingSentence } from './overfitting.ts';
import { SamplePredictions } from './SamplePredictions.tsx';
import './TrainingResults.css';

const NOT_RECORDED = 'Not recorded for this run. Runs trained from now on record it.';
const APPEARS_WHEN_FINISHED = 'Appears when the run finishes';
const APPEARS_WHEN_FINISHED_HINT = "It is made from the best epoch's final check on the validation frames.";
const TOP5_FEW_CLASSES = 'Not recorded: always 100% with five classes or fewer.';
const TOP5_FEW_CLASSES_CHART = 'How often the right class is the first guess, after each epoch. Higher is better. Top-5 is not drawn: it is always 100% with five classes or fewer.';
const TOP5_ID = 'top5Accuracy';

/** One renderer per document type the contract can produce; a type with no renderer here is skipped. */
type DocumentRenderer = (doc: ConfusionMatrixDocument | CropSummaryDocument, title: string, help: string) => ReactNode;

/** A share as a percentage in the words the mock uses: 0.1 reads as "10%", 0.125 as "12.5%". */
const percent = (value: number): string => `${Number((value * 100).toFixed(4))}%`;

/** The "Object pictures" card (#241): the cutting rule, one row per class, the skipped and thinned counts and the warning rows. */
function ObjectPictures({ doc, title }: { doc: CropSummaryDocument; title: string }) {
  // The skipped and thinned sentences, one per count that is not zero: a clean run says nothing.
  const facts: Array<{ count: number; sentence: string }> = [];
  if (doc.skipped.tooSmall > 0) facts.push({ count: doc.skipped.tooSmall, sentence: `boxes were under ${doc.minSide} px and skipped.` });
  if (doc.skipped.degenerate > 0) facts.push({ count: doc.skipped.degenerate, sentence: 'boxes were degenerate and skipped.' });
  if (doc.skipped.noObject > 0) facts.push({ count: doc.skipped.noObject, sentence: 'boxes had no object and were skipped.' });
  if (doc.thinned > 0) facts.push({ count: doc.thinned, sentence: `pictures were thinned out (more than ${doc.maxPerObject} of one object).` });
  return (
    <>
      <h3 className="chart-title">{title}</h3>
      <p className="res-sentence">
        Cut as a square around each box with {percent(doc.padding)} padding; boxes under {doc.minSide} px skipped; at most {doc.maxPerObject} pictures per object.
      </p>
      <div className="dt-wrap res-crops-table">
        <table className="dt">
          <thead>
            <tr>
              <th scope="col">Class</th>
              <th scope="col" className="num">Training pictures</th>
              <th scope="col" className="num">Validation pictures</th>
              <th scope="col" className="num">Training objects</th>
              <th scope="col" className="num">Validation objects</th>
            </tr>
          </thead>
          <tbody>
            {doc.perClass.map((row) => (
              <tr key={row.classId}>
                <td>
                  <b className="dt-strong">{doc.classes[row.classId]}</b>
                </td>
                <td className="num">{row.trainPictures.toLocaleString('en-US')}</td>
                <td className="num">{row.valPictures.toLocaleString('en-US')}</td>
                <td className="num">{row.trainObjects.toLocaleString('en-US')}</td>
                <td className="num">{row.valObjects.toLocaleString('en-US')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {facts.length > 0 ? (
        <ul className="res-facts">
          {facts.map((fact) => (
            <li key={fact.sentence}>
              <b>{fact.count.toLocaleString('en-US')}</b> {fact.sentence}
            </li>
          ))}
        </ul>
      ) : null}
      {doc.classesWithoutValidation.map((id) => (
        <p className="res-warn" role="status" key={id}>
          <TriangleAlert aria-hidden="true" />
          <span>
            <b>{doc.classes[id]}</b> has no validation pictures: it has only one labelled object, so its accuracy is not measured. Label another {doc.classes[id]} to check it.
          </span>
        </p>
      ))}
    </>
  );
}

const documentRenderers: Record<string, DocumentRenderer> = {
  'confusion-matrix': (doc, title, help) => {
    if (!('matrix' in doc)) return null;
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
  'crop-summary': (doc, title) => {
    if (!('perClass' in doc)) return null;
    return <ObjectPictures doc={doc} title={title} />;
  },
};

/** The band word and its icon for a tile value, from the metric's bands and how it is judged. */
function bandWord(metric: ContractMetric | undefined, value: number | null): { word: string; icon: ReactNode; className: string } {
  if (value == null) return { word: 'Not recorded', icon: null, className: 'none' };
  // A metric the contract gives no bands has no word: the tile shows the score and nothing else (the mock's Validation loss tile).
  const bands = metric?.bands;
  if (bands == null) return { word: '', icon: null, className: 'none' };
  if (metric?.better === 'lower') {
    if (bands?.good != null && value <= bands.good) return { word: 'Good', icon: <CircleCheck aria-hidden="true" />, className: 'good' };
    if (bands?.fair != null && value <= bands.fair) return { word: 'Fair', icon: <CircleAlert aria-hidden="true" />, className: 'fair' };
    return { word: 'Needs work', icon: <TriangleAlert aria-hidden="true" />, className: 'bad' };
  }
  if (bands?.good != null && value >= bands.good) return { word: 'Good', icon: <CircleCheck aria-hidden="true" />, className: 'good' };
  if (bands?.fair != null && value >= bands.fair) return { word: 'Fair', icon: <CircleAlert aria-hidden="true" />, className: 'fair' };
  return { word: 'Needs work', icon: <TriangleAlert aria-hidden="true" />, className: 'bad' };
}

export function Tile({ label, help, value, metric }: { label: string; help: string; value: number | null; metric: ContractMetric | undefined }) {
  const band = bandWord(metric, value);
  return (
    <div className="res-tile" role="listitem">
      <div className="res-tile-top">
        <span className="res-tile-label">{label}</span>
        {band.word ? (
          <span className={`res-word ${band.className}`}>
            {band.icon}
            {band.word}
          </span>
        ) : null}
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
  cropSummary,
  running,
  totalEpochs,
  family,
  samplePredictions,
  sampleMasks,
  sampleMasksListed,
  sampleClasses,
  sampleClassesListed,
  runId,
}: {
  contract: TrainingContract | undefined;
  epochs: EpochPoint[];
  bestEpoch: number | null | undefined;
  documents: Record<string, ConfusionMatrixDocument> | undefined;
  /** The run's crop-summary document: the Object pictures card shows only when the run left one. */
  cropSummary?: CropSummaryDocument;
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
  /** The run's sample-classes document: the true class and the best guesses captioned under each picture. */
  sampleClasses?: SampleClassesDocument;
  /** The run's documents record has a `sample-classes` key at all, readable or not. */
  sampleClassesListed?: boolean;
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
  // The run's class count: its confusion matrix's, else its crop summary's (a running run has the latter from the start).
  const classCount = documents?.['confusion-matrix']?.classes.length ?? cropSummary?.classes.length;
  // The document's sentence for the run's family: the first helpFor entry that lists it, else the document's own help.
  const documentHelp = (doc: ContractDocument): string => {
    const entry = doc.helpFor?.find((entry) => effectiveFamily != null && entry.families.includes(effectiveFamily));
    return entry?.help ?? doc.help;
  };
  const shown = windowSeries(epochs, zoom);
  // While a run trains the x axis is fixed to 1..total epochs, so the line grows towards the end.
  const xDomain: [number, number] | undefined = running && zoom == null && totalEpochs > 0 ? [1, totalEpochs] : undefined;
  // The sample-predictions card: only when the contract lists that document and the run has it (a running run shows nothing).
  const samplesDoc = contract?.documents?.find((doc) => doc.id === 'sample-predictions');
  const masksDoc = contract?.documents?.find((doc) => doc.id === 'sample-masks');
  const classesDoc = contract?.documents?.find((doc) => doc.id === 'sample-classes');
  // A classification run leaves a sample-classes document instead of a sample-predictions one: either shows the card.
  const showSamples = (samplesDoc != null || classesDoc != null) && !running && (samplePredictions != null || sampleClasses != null);
  // The card's title and help come from the sample-classes contract entry when the run left one, else from
  // sample-masks, else from sample-predictions.
  const samplesTitle = sampleClassesListed && classesDoc ? classesDoc : sampleMasksListed && masksDoc ? masksDoc : samplesDoc;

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

      <div className={`res-tiles${tiles.length === 5 ? ' res-tiles-5' : tiles.length === 3 ? ' res-tiles-3' : ''}`} role="list" aria-label="Scores">
        {tiles.map((tile) => {
          const { metric: metricId, label } = tileMetric(tile);
          if (!inFamily(metricId)) return null;
          const metric = metricById.get(metricId);
          // Top-5 accuracy is always 100% with five classes or fewer: the tile says so instead of a score.
          const fewClasses = metricId === 'top5Accuracy' && classCount != null && classCount <= 5;
          return <Tile key={metricId} label={label ?? metric?.label ?? metricId} help={fewClasses ? TOP5_FEW_CLASSES : metric?.help ?? ''} value={fewClasses ? null : tilePoint?.values[metricId] ?? null} metric={metric} />;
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
          const allIds = view ? view.metrics : (chart.metrics ?? []).filter(inFamily);
          // Top-5 is always 100% with five classes or fewer: its line is not drawn and the sentence says why.
          const dropTop5 = classCount != null && classCount <= 5 && allIds.includes(TOP5_ID);
          const metricIds = dropTop5 ? allIds.filter((id) => id !== TOP5_ID) : allIds;
          if (metricIds.length === 0) return null;
          const baseSpec = lineSpecFor(chart, metricIds, metricById, shown, { xDomain });
          const spec = dropTop5 ? { ...baseSpec, description: TOP5_FEW_CLASSES_CHART } : baseSpec;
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
          // The crop summary arrives on its own prop: the documents record holds the matrices only.
          const data = doc.id === 'crop-summary' ? cropSummary : documents?.[doc.id];
          // The Object pictures card shows only when the run left a crop summary: a detection or segmentation
          // run has none, and must not grow an empty card for it.
          if (!data) {
            if (doc.id === 'crop-summary') return null;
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
                {running ? <p className="res-sentence">{documentHelp(doc)}</p> : null}
              </section>
            );
          }
          return (
            <section className="res-card" key={doc.id}>
              {renderer(data, doc.title, documentHelp(doc))}
            </section>
          );
        })}

        {running && familyEntry?.task === 'classify' && classesDoc ? (
          <section className="res-card res-card-wide">
            <h3 className="chart-title">{classesDoc.title}</h3>
            <div className="res-empty" role="status">
              <strong>{APPEARS_WHEN_FINISHED}</strong>
              <span>{documentHelp(classesDoc)}</span>
            </div>
          </section>
        ) : null}
        {showSamples && samplesTitle ? <SamplePredictions runId={runId} title={samplesTitle.title} help={documentHelp(samplesTitle)} masks={sampleMasks} masksListed={sampleMasksListed} classes={sampleClasses} classesListed={sampleClassesListed} /> : null}
      </div>
    </div>
  );
}
