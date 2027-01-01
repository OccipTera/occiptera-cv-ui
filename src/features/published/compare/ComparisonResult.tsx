import { Trophy } from 'lucide-react';
import { Fragment, useMemo, useState, type CSSProperties } from 'react';
import type { TrainingContract } from '@/features/train/contract.ts';
import { Chart } from '@/shared/charts/Chart.tsx';
import { useHiddenSeries } from '@/shared/charts/ChartLegend.tsx';
import { Segmented } from '@/shared/ui/Segmented.tsx';
import { Switch } from '@/shared/ui/Switch.tsx';
import { dateTime, SPLIT_LABEL } from '../evaluate/format.ts';
import { CHANGED_NOTE, CHANGED_TAG, chartCards, letters, scoreRows, settingRows, type CompareChartCard, type CompareRun, type ScoreRow, type SettingRow } from './compare.ts';
import type { Comparison } from './queries.ts';
import './ComparePage.css';

/** How a run is named in the tables and under the charts: its base model's name, else its id. */
type NameOf = (run: CompareRun) => string;

/** One run's column heading: its letter and colour swatch, its base model, and when it finished. */
function RunHead({ run, letter, token, name, full }: { run: CompareRun; letter: string; token: string; name: string; full: boolean }) {
  const total = run.epochs?.length ?? 0;
  return (
    <th scope="col">
      <span className="cmp-run">
        <span className="cmp-run-name">
          <span className="cmp-swatch" style={{ '--c': `var(${token})` } as CSSProperties} aria-hidden="true" />
          <span>{letter}</span>
          {!full ? <span className="cmp-run-meta">{name}</span> : null}
        </span>
        {full ? (
          <>
            <span>{name}</span>
            <span className="cmp-run-meta">Finished {dateTime(run.finishedAt)}</span>
            <span className="cmp-run-meta">{run.bestEpoch != null ? (total > 0 ? `best epoch ${run.bestEpoch} of ${total}` : `best epoch ${run.bestEpoch}`) : 'latest epoch'}</span>
          </>
        ) : null}
      </span>
    </th>
  );
}

/** The run headings shared by the two tables: one per run, oldest first, letter and colour by position. */
function RunHeads({ runs, lettersOf, nameOf, full }: { runs: CompareRun[]; lettersOf: string[]; nameOf: NameOf; full: boolean }) {
  return (
    <>
      {runs.map((run, index) => (
        <RunHead key={run.runId} run={run} letter={lettersOf[index]!} token={`--series-${index + 1}`} name={nameOf(run)} full={full} />
      ))}
    </>
  );
}

/** The scores table: one row per metric, the best cell marked, the validation losses under their group row. */
function ScoresTable({ rows, runs, lettersOf, nameOf }: { rows: ScoreRow[]; runs: CompareRun[]; lettersOf: string[]; nameOf: NameOf }) {
  return (
    <section className="box" aria-label="Scores">
      <div className="box-head">
        <h2 className="box-title">Scores</h2>
      </div>
      <div className="dt-wrap">
        <table className="dt cmp-table" style={{ '--n': runs.length } as CSSProperties} aria-label="Scores">
          <colgroup>
            <col />
            {runs.map((run) => (
              <col key={run.runId} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th scope="col">Metric</th>
              <RunHeads runs={runs} lettersOf={lettersOf} nameOf={nameOf} full />
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => {
              const firstOfGroup = index === 0 || rows[index - 1]!.group !== row.group;
              return (
                <Fragment key={`${row.group}-${row.label}-${index}`}>
                  {firstOfGroup && row.group !== 'Scores' ? (
                    <tr className="cmp-group">
                      <th colSpan={runs.length + 1} scope="colgroup">
                        <div className="cmp-group-in">
                          {row.group}
                          {row.note ? <span>{row.note}</span> : null}
                        </div>
                      </th>
                    </tr>
                  ) : null}
                  <tr>
                    <th scope="row">{row.label}</th>
                    {row.cells.map((cell, cellIndex) => (
                      <td key={cellIndex}>
                        {cell.kind === 'value' ? (
                          <span className={cell.best ? 'cmp-val cmp-best' : 'cmp-val'}>
                            {cell.text}
                            {cell.best ? (
                              <>
                                <Trophy aria-hidden="true" />
                                <span className="visually-hidden">Best</span>
                              </>
                            ) : null}
                          </span>
                        ) : (
                          <span className="cmp-none">{cell.text}</span>
                        )}
                      </td>
                    ))}
                  </tr>
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** The settings table: one row per setting, the differing rows highlighted, and the "Only differences" switch. */
function SettingsTable({ rows, runs, lettersOf, nameOf }: { rows: SettingRow[]; runs: CompareRun[]; lettersOf: string[]; nameOf: NameOf }) {
  const [only, setOnly] = useState(false);
  const shown = only ? rows.filter((row) => row.differs) : rows;
  return (
    <section className="box" aria-label="Settings">
      <div className="box-head">
        <h2 className="box-title">Settings</h2>
        <label className="cmp-switch">
          <Switch checked={only} onChange={setOnly} aria-label="Only differences" />
          Only differences
        </label>
      </div>
      {shown.length === 0 ? (
        <div className="box-empty">These runs used the same settings.</div>
      ) : (
        <div className="dt-wrap">
          <table className="dt cmp-table" style={{ '--n': runs.length } as CSSProperties} aria-label="Settings">
            <colgroup>
              <col />
              {runs.map((run) => (
                <col key={run.runId} />
              ))}
            </colgroup>
            <thead>
              <tr>
                <th scope="col">Setting</th>
                <RunHeads runs={runs} lettersOf={lettersOf} nameOf={nameOf} full={false} />
              </tr>
            </thead>
            <tbody>
              {shown.map((row) => (
                <tr key={row.label} className={row.differs ? 'cmp-differs' : undefined}>
                  <th scope="row">
                    {row.label}
                    {row.differs ? <span className="visually-hidden"> (differs)</span> : null}
                  </th>
                  {row.cells.map((cell, cellIndex) => (
                    <td key={cellIndex} title={cell.endsWith(CHANGED_TAG) ? CHANGED_NOTE : undefined}>
                      {cell === 'Not used' ? <span className="cmp-none">Not used</span> : cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {shown.some((row) => row.cells.some((cell) => cell.endsWith(CHANGED_TAG))) ? <p className="cmp-note">{CHANGED_NOTE}</p> : null}
    </section>
  );
}

/** One curve card: the chart of one chosen metric, its own legend, and the sentences under it. */
function CurveCard({ card, contract, runs, lettersOf, nameOf }: { card: CompareChartCard; contract: TrainingContract; runs: CompareRun[]; lettersOf: string[]; nameOf: NameOf }) {
  const [hidden, toggle] = useHiddenSeries();
  const [viewId, setViewId] = useState<string | null>(null);
  const [split, setSplit] = useState<'train' | 'val'>('val');
  const [metricId, setMetricId] = useState<string>(card.metricIds[0] ?? '');
  const metricById = useMemo(() => new Map(contract.metrics.map((metric) => [metric.id, metric])), [contract]);
  const families = useMemo(() => new Set(runs.map((run) => run.family)), [runs]);
  // The loss card's views: the ones a compared family can have, in the contract's order.
  const views = (contract.charts.find((chart) => chart.title === card.title)?.views ?? []).filter((view) =>
    view.metrics.some((id) => (metricById.get(id)?.families ?? []).some((family) => families.has(family))),
  );
  const view = views.find((candidate) => candidate.id === viewId) ?? views[0];
  const splits = (['val', 'train'] as const).filter((candidate) => view?.metrics.some((id) => metricById.get(id)?.split === candidate));
  const activeSplit = splits.includes(split) ? split : (splits[0] ?? 'val');
  const picked = view ? (view.metrics.find((id) => metricById.get(id)?.split === activeSplit) ?? view.metrics[0] ?? '') : metricId;
  const spec = { ...card.specFor(picked), points: false as const };
  // The runs whose family does not list the chosen metric: named under the chart, never drawn.
  const missing = picked === '' ? [] : runs.filter((run) => !(metricById.get(picked)?.families ?? []).includes(run.family));
  const controls =
    views.length > 0 ? (
      <>
        <Segmented label={`${card.title} view`} value={view?.id ?? ''} onChange={setViewId} segments={views.map((candidate) => ({ value: candidate.id, label: candidate.label }))} />
        <Segmented label={`${card.title} measured on`} value={activeSplit} onChange={setSplit} segments={splits.map((candidate) => ({ value: candidate, label: SPLIT_LABEL[candidate] }))} />
      </>
    ) : (
      <Segmented label={`${card.title} metric`} value={metricId} onChange={setMetricId} segments={card.metricIds.map((id) => ({ value: id, label: metricById.get(id)?.label ?? id }))} />
    );
  return (
    <section className="res-card" aria-label={card.title}>
      <Chart spec={spec} hidden={hidden} onToggle={toggle} headerExtra={<div className="cmp-chart-controls">{controls}</div>} />
      {card.note ? <p className="cmp-legend-note">{card.note}</p> : null}
      {missing.length > 0 ? <p className="cmp-legend-note">Not comparable: {missing.map((run) => `${lettersOf[runs.indexOf(run)]} (${nameOf(run)})`).join(', ')}.</p> : null}
    </section>
  );
}

/**
 * The comparison of a version's finished training runs: the scores table, the settings table with its
 * "Only differences" switch, and one curve card per contract chart. The rules that rank, letter and colour
 * the runs live in compare.ts; this file only lays them out.
 */
export function ComparisonResult({ comparison, contract, modelNames }: { comparison: Comparison; contract: TrainingContract; modelNames: Record<string, string> }) {
  const runs = comparison.runs;
  const lettersOf = useMemo(() => letters(runs.length), [runs.length]);
  const nameOf = useMemo<NameOf>(() => (run) => (run.modelId != null ? modelNames[run.modelId] ?? run.modelId : run.runId), [modelNames]);
  const scores = useMemo(() => scoreRows(contract, runs), [contract, runs]);
  const settings = useMemo(() => settingRows(contract, runs, modelNames), [contract, runs, modelNames]);
  const cards = useMemo(() => chartCards(contract, runs, modelNames), [contract, runs, modelNames]);
  return (
    <div className="cmp-body">
      <ScoresTable rows={scores} runs={runs} lettersOf={lettersOf} nameOf={nameOf} />
      <SettingsTable rows={settings} runs={runs} lettersOf={lettersOf} nameOf={nameOf} />
      <section className="cmp-curves" aria-label="Curves">
        <h2 className="box-title">Curves</h2>
        <div className="res-grid">
          {cards
            .filter((card) => card.metricIds.length > 0)
            .map((card) => (
              <CurveCard key={card.title} card={card} contract={contract} runs={runs} lettersOf={lettersOf} nameOf={nameOf} />
            ))}
        </div>
      </section>
    </div>
  );
}