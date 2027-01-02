import { init, type ECharts } from 'echarts/core';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent as ReactMouseEvent } from 'react';
import { formatTick } from './format.ts';
import { BASE_TOKENS, barValue, toEChartsOption, type ChartTheme } from './echartsOption.ts';
import { seriesWithData, type ChartSpec } from './spec.ts';

function readTheme(seriesTokens: string[]): ChartTheme {
  const style = getComputedStyle(document.documentElement);
  const names = new Set([...BASE_TOKENS, ...seriesTokens]);
  const tokens: Record<string, string> = {};
  for (const name of names) tokens[name] = style.getPropertyValue(name).trim();
  return { font: style.getPropertyValue('--sans').trim() || 'system-ui, sans-serif', tokens };
}

/** What a screen-reader user hears for position `index` (an x position for lines, a cell for heatmaps). */
function describeAt(spec: ChartSpec, index: number, hidden: string[]): string {
  if (spec.kind === 'heatmap') {
    const cell = spec.cells[index];
    return cell ? `${spec.rows[cell.row]}, ${spec.columns[cell.column]}: ${cell.label}` : '';
  }
  if (spec.kind === 'bar') {
    const parts = spec.series.map((s) => `${s.label} ${barValue(spec, s.values[index] ?? 0)}`);
    return `${spec.details?.[index] ?? spec.categories[index] ?? ''}: ${parts.join(', ')}`;
  }
  const parts = seriesWithData(spec)
    .filter((s) => !hidden.includes(s.id) && s.values[index] != null)
    .map((s) => `${s.label} ${formatTick(s.values[index] as number)}`);
  return `${spec.x.label} ${spec.x.values[index]}: ${parts.join(', ')}`;
}

function positions(spec: ChartSpec): number {
  if (spec.kind === 'bar') return spec.categories.length;
  return spec.kind === 'heatmap' ? spec.cells.length : spec.x.values.length;
}

/** The chart itself: ECharts on an SVG renderer, themed from tokens.css, reachable by keyboard, with a hidden data table. Loaded lazily by Chart. */
export default function ChartImpl({ spec, hidden = [], onEpochHover }: { spec: ChartSpec; hidden?: string[]; onEpochHover?: (epoch: number | null) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const chart = useRef<ECharts | null>(null);
  const at = useRef(-1);
  // Which tokens the chart reads: the theme only needs reading again when this changes, not on every new spec object.
  const tokenKey = spec.kind === 'line' || spec.kind === 'bar' ? spec.series.map((s) => s.colorToken).join(',') : '';
  const [theme, setTheme] = useState<ChartTheme>(() => readTheme(tokenKey ? tokenKey.split(',') : []));
  const [live, setLive] = useState('');
  const applied = useRef('');

  const option = useMemo(() => toEChartsOption(spec, theme, hidden), [spec, theme, hidden]);

  // Create and dispose with the element; keep the size in step with its box.
  useEffect(() => {
    const el = host.current!;
    // Let the chart measure its host. Only a host with no size yet (jsdom, a hidden tab) gets the fallback numbers.
    const measured = el.clientWidth > 0 && el.clientHeight > 0;
    const instance = init(el, null, measured ? { renderer: 'svg' } : { renderer: 'svg', width: el.clientWidth || 600, height: el.clientHeight || 220 });
    chart.current = instance;
    // 'auto' makes the chart measure the host again; a bare resize() would keep the size it had.
    const resize =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => {
            if (el.clientWidth > 0) instance.resize({ width: 'auto', height: 'auto' });
          });
    resize?.observe(el);
    return () => {
      resize?.disconnect();
      instance.dispose();
      chart.current = null;
      // A new instance (React runs effects twice in development) has not been given the option yet.
      applied.current = '';
    };
  }, []);

  // Colours follow the theme: re-read the tokens when <html data-theme> changes.
  useEffect(() => {
    const watcher = new MutationObserver(() => setTheme(readTheme(tokenKey ? tokenKey.split(',') : [])));
    watcher.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => watcher.disconnect();
  }, [tokenKey]);

  // Draw again only when the option differs in substance, so a re-render with the same data keeps the tooltip and the drawing.
  useEffect(() => {
    const key = JSON.stringify(option);
    if (key === applied.current) return;
    applied.current = key;
    chart.current?.setOption(option, true);
  }, [option]);

  // The option holds only the shown series, so the series index is counted among them.
  const shownCount = spec.kind === 'line' ? seriesWithData(spec).filter((s) => !hidden.includes(s.id)).length : spec.kind === 'bar' ? spec.series.length : 1;

  function show(index: number) {
    const count = positions(spec);
    if (count === 0) return;
    const next = Math.min(count - 1, Math.max(0, index));
    at.current = next;
    if (shownCount > 0) chart.current?.dispatchAction({ type: 'showTip', seriesIndex: 0, dataIndex: next });
    setLive(describeAt(spec, next, hidden));
  }

  // The epoch under the pointer, for the charts that share one hover epoch: the chart's own x axis turns
  // the pixel back into the data value; the caller clamps it to the epochs it shows.
  const onPointerMove =
    onEpochHover != null && spec.kind === 'line'
      ? (event: ReactMouseEvent) => {
          const instance = chart.current;
          if (instance == null) return;
          const rect = event.currentTarget.getBoundingClientRect();
          let epoch: number | null = null;
          try {
            const value: unknown = instance.convertFromPixel({ xAxisIndex: 0 }, event.clientX - rect.left);
            const x = Array.isArray(value) ? value[0] : value;
            if (typeof x === 'number' && Number.isFinite(x)) epoch = x;
          } catch {
            epoch = null;
          }
          onEpochHover(epoch);
        }
      : undefined;
  const onPointerLeave = onEpochHover != null && spec.kind === 'line' ? () => onEpochHover(null) : undefined;

  function onKeyDown(event: KeyboardEvent) {
    const count = positions(spec);
    const row = spec.kind === 'heatmap' ? spec.columns.length : 1;
    const cur = at.current;
    const moves: Record<string, number> = {
      ArrowRight: cur < 0 ? 0 : cur + 1,
      ArrowLeft: cur < 0 ? count - 1 : cur - 1,
      Home: 0,
      End: count - 1,
    };
    if (spec.kind === 'heatmap') {
      moves.ArrowDown = cur < 0 ? 0 : cur + row;
      moves.ArrowUp = cur < 0 ? 0 : cur - row;
    }
    const target = moves[event.key];
    if (target === undefined) return;
    event.preventDefault();
    show(target);
  }

  return (
    <div className="chart-plot">
      <div
        ref={host}
        className="chart-canvas"
        role="img"
        tabIndex={0}
        aria-label={`${spec.title}. ${spec.description}`}
        onKeyDown={onKeyDown}
        onMouseMove={onPointerMove}
        onMouseLeave={onPointerLeave}
        onBlur={() => {
          at.current = -1;
          chart.current?.dispatchAction({ type: 'hideTip' });
        }}
      />
      <p className="visually-hidden" aria-live="polite">
        {live}
      </p>
      {/* A table is never narrower than its content, so the 1px clip box is a wrapper: a bare table would widen the scroll area (#642). */}
      <div className="visually-hidden">
        <DataTable spec={spec} />
      </div>
    </div>
  );
}

function DataTable({ spec }: { spec: ChartSpec }) {
  if (spec.kind === 'heatmap') {
    return (
      <table>
        <caption>{spec.title}</caption>
        <thead>
          <tr>
            <th scope="col">{spec.rowLabel ?? ''}</th>
            {spec.columns.map((c, ci) => (
              <th key={`col-${ci}`} scope="col">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {spec.rows.map((r, ri) => (
            <tr key={`row-${ri}`}>
              <th scope="row">{r}</th>
              {spec.columns.map((_column, ci) => (
                <td key={`cell-${ri}-${ci}`}>{spec.cells.find((cell) => cell.row === ri && cell.column === ci)?.label ?? ''}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    );
  }
  if (spec.kind === 'bar') {
    return (
      <table>
        <caption>{spec.title}</caption>
        <thead>
          <tr>
            <th scope="col">{spec.xLabel ?? ''}</th>
            {spec.series.map((s) => (
              <th key={s.id} scope="col">
                {s.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {spec.categories.map((c, i) => (
            <tr key={`row-${i}`}>
              <th scope="row">{spec.details?.[i] ?? c}</th>
              {spec.series.map((s) => (
                <td key={s.id}>{barValue(spec, s.values[i] ?? 0)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    );
  }
  const series = seriesWithData(spec);
  return (
    <table>
      <caption>{spec.title}</caption>
      <thead>
        <tr>
          <th scope="col">{spec.x.label}</th>
          {series.map((s) => (
            <th key={s.id} scope="col">
              {s.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {spec.x.values.map((x, i) => (
          <tr key={`row-${i}`}>
            <th scope="row">{x}</th>
            {series.map((s) => (
              <td key={s.id}>{s.values[i] == null ? '' : formatTick(s.values[i] as number)}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
