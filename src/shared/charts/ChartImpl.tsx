import { init, type ECharts } from 'echarts/core';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { formatTick } from './format.ts';
import { BASE_TOKENS, toEChartsOption, type ChartTheme } from './echartsOption.ts';
import { seriesWithData, type ChartSpec } from './spec.ts';

function readTheme(spec: ChartSpec): ChartTheme {
  const style = getComputedStyle(document.documentElement);
  const names = new Set(BASE_TOKENS);
  if (spec.kind === 'line') for (const s of spec.series) names.add(s.colorToken);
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
  const parts = seriesWithData(spec)
    .filter((s) => !hidden.includes(s.id) && s.values[index] != null)
    .map((s) => `${s.label} ${formatTick(s.values[index] as number)}`);
  return `${spec.x.label} ${spec.x.values[index]}: ${parts.join(', ')}`;
}

function positions(spec: ChartSpec): number {
  return spec.kind === 'heatmap' ? spec.cells.length : spec.x.values.length;
}

/** The chart itself: ECharts on an SVG renderer, themed from tokens.css, reachable by keyboard, with a hidden data table. Loaded lazily by Chart. */
export default function ChartImpl({ spec, hidden = [] }: { spec: ChartSpec; hidden?: string[] }) {
  const host = useRef<HTMLDivElement>(null);
  const chart = useRef<ECharts | null>(null);
  const at = useRef(-1);
  const [theme, setTheme] = useState<ChartTheme>(() => readTheme(spec));
  const [live, setLive] = useState('');

  const option = useMemo(() => toEChartsOption(spec, theme, hidden), [spec, theme, hidden]);

  // Create and dispose with the element; keep the size in step with its box.
  useEffect(() => {
    const el = host.current!;
    const instance = init(el, null, { renderer: 'svg', width: el.clientWidth || 600, height: el.clientHeight || 220 });
    chart.current = instance;
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => instance.resize());
    resize?.observe(el);
    return () => {
      resize?.disconnect();
      instance.dispose();
      chart.current = null;
    };
  }, []);

  // Colours follow the theme: re-read the tokens when <html data-theme> changes.
  useEffect(() => {
    const watcher = new MutationObserver(() => setTheme(readTheme(spec)));
    watcher.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => watcher.disconnect();
  }, [spec]);

  useEffect(() => {
    chart.current?.setOption(option, true);
  }, [option]);

  const firstShown = spec.kind === 'line' ? Math.max(0, seriesWithData(spec).findIndex((s) => !hidden.includes(s.id))) : 0;

  function show(index: number) {
    const count = positions(spec);
    if (count === 0) return;
    const next = Math.min(count - 1, Math.max(0, index));
    at.current = next;
    chart.current?.dispatchAction({ type: 'showTip', seriesIndex: firstShown, dataIndex: next });
    setLive(describeAt(spec, next, hidden));
  }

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
        onBlur={() => {
          at.current = -1;
          chart.current?.dispatchAction({ type: 'hideTip' });
        }}
      />
      <p className="visually-hidden" aria-live="polite">
        {live}
      </p>
      <DataTable spec={spec} />
    </div>
  );
}

function DataTable({ spec }: { spec: ChartSpec }) {
  if (spec.kind === 'heatmap') {
    return (
      <table className="visually-hidden">
        <caption>{spec.title}</caption>
        <thead>
          <tr>
            <th scope="col">{spec.rowLabel ?? ''}</th>
            {spec.columns.map((c) => (
              <th key={c} scope="col">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {spec.rows.map((r, ri) => (
            <tr key={r}>
              <th scope="row">{r}</th>
              {spec.columns.map((c, ci) => (
                <td key={c}>{spec.cells.find((cell) => cell.row === ri && cell.column === ci)?.label ?? ''}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    );
  }
  const series = seriesWithData(spec);
  return (
    <table className="visually-hidden">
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
          <tr key={x}>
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
