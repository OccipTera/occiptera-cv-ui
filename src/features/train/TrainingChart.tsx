import { useState } from 'react';
import type { EpochPoint } from './runs.ts';

export interface ChartSeries {
  label: string;
  color: string;
  /** (epoch, value) points; value may be null when the run lacks the metric. */
  values: Array<{ epoch: number; value: number | null }>;
  /** "lower" series (loss) are drawn dashed so the curves stay distinguishable. */
  kind?: 'lower' | 'higher';
}

export const LOSS_COLOR = '#8b5cf6';
export const MAP_COLOR = '#06b6d4';

const W = 1000;
const H = 240;
const MARGIN = { top: 14, right: 16, bottom: 30, left: 52 };
const INNER_W = W - MARGIN.left - MARGIN.right;
const INNER_H = H - MARGIN.top - MARGIN.bottom;

/** A "nice" step so an axis gets roughly `target` ticks. */
function niceStep(span: number, target: number): number {
  const raw = span / Math.max(1, target);
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  for (const factor of [1, 2, 5, 10]) {
    if (raw <= factor * magnitude) return factor * magnitude;
  }
  return 10 * magnitude;
}

function ticksFor(min: number, max: number, target: number): number[] {
  if (min === max) return [min];
  const step = niceStep(max - min, target);
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(Number(v.toFixed(6)));
  return out;
}

export function formatTick(value: number): string {
  if (Number.isInteger(value)) return String(value);
  const abs = Math.abs(value);
  if (abs >= 100) return value.toFixed(0);
  if (abs >= 1) return value.toFixed(1);
  return value.toFixed(2);
}

/** The most recent `windowSize` epochs of every series (all of them when null). */
export function windowSeries(series: ChartSeries[], windowSize: number | null): ChartSeries[] {
  if (windowSize == null) return series;
  const epochs = series.flatMap((s) => s.values.map((p) => p.epoch));
  if (epochs.length === 0) return series;
  const first = Math.max(...epochs) - windowSize + 1;
  return series.map((s) => ({ ...s, values: s.values.filter((p) => p.epoch >= first) }));
}

/** The two series the Train page draws, from a run's per-epoch results. */
export function seriesFrom(epochs: EpochPoint[]): ChartSeries[] {
  return [
    { label: 'Box loss', color: LOSS_COLOR, kind: 'lower', values: epochs.map((e) => ({ epoch: e.epoch, value: e.boxLoss ?? null })) },
    { label: 'mAP50-95', color: MAP_COLOR, kind: 'higher', values: epochs.map((e) => ({ epoch: e.epoch, value: e.map5095 ?? null })) },
  ];
}

/**
 * A dependency-free line chart as in the first client: gridlines and axis labels, a dot on every epoch,
 * and a crosshair with a tooltip that shows the exact epoch and both values when you hover.
 */
export function TrainingChart({ series }: { series: ChartSeries[] }) {
  const [hover, setHover] = useState<{ epoch: number; x: number } | null>(null);
  const withData = series.filter((s) => s.values.some((p) => p.value != null));
  const label = withData.map((s) => `${s.label}: ${s.values.filter((p) => p.value != null).map((p) => p.value).join(', ')}`).join('; ');

  if (withData.length === 0) {
    return (
      <div className="training-chart">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="training-chart-svg" role="img" aria-label="No epochs yet" />
      </div>
    );
  }

  const epochs = withData.flatMap((s) => s.values.map((p) => p.epoch));
  const xMin = Math.min(...epochs);
  const xMax = Math.max(...epochs);
  const values = withData.flatMap((s) => s.values.map((p) => p.value).filter((v): v is number => v != null));
  const yMin = Math.min(0, ...values);
  const yMax = Math.max(...values);
  const ySpan = yMax - yMin || 1;
  const xSpan = xMax - xMin || 1;
  const x = (epoch: number) => MARGIN.left + ((epoch - xMin) / xSpan) * INNER_W;
  const y = (value: number) => MARGIN.top + INNER_H - ((value - yMin) / ySpan) * INNER_H;
  const yTicks = ticksFor(yMin, yMax, 4);
  const xTicks = ticksFor(xMin, xMax, 8).filter((t) => t >= xMin && t <= xMax);
  const uniqueEpochs = [...new Set(epochs)];

  function move(event: React.MouseEvent<SVGRectElement>) {
    const svg = event.currentTarget.ownerSVGElement!;
    const rect = svg.getBoundingClientRect();
    const px = ((event.clientX - rect.left) / (rect.width || 1)) * W;
    const at = xMin + ((px - MARGIN.left) / INNER_W) * xSpan;
    const nearest = uniqueEpochs.reduce((best, e) => (Math.abs(e - at) < Math.abs(best - at) ? e : best), uniqueEpochs[0]!);
    setHover({ epoch: nearest, x: x(nearest) });
  }

  const rows = hover
    ? withData.flatMap((s) => {
        const point = s.values.find((p) => p.epoch === hover.epoch && p.value != null);
        return point ? [{ series: s, value: point.value as number }] : [];
      })
    : [];

  return (
    <div className="training-chart">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="training-chart-svg" role="img" aria-label={label}>
        <g className="training-chart-grid">
          {yTicks.map((tick) => (
            <line key={`y${tick}`} x1={MARGIN.left} y1={y(tick)} x2={MARGIN.left + INNER_W} y2={y(tick)} className="training-chart-grid-line" />
          ))}
          {xTicks.map((tick) => (
            <line key={`x${tick}`} x1={x(tick)} y1={MARGIN.top} x2={x(tick)} y2={MARGIN.top + INNER_H} className="training-chart-grid-line-vert" />
          ))}
          <rect x={MARGIN.left} y={MARGIN.top} width={INNER_W} height={INNER_H} fill="none" className="training-chart-frame" />
        </g>
        {withData.map((s) => {
          const points = s.values.filter((p) => p.value != null) as Array<{ epoch: number; value: number }>;
          if (points.length === 0) return null;
          const baseline = y(Math.max(yMin, 0));
          const line = points.map((p) => `${x(p.epoch).toFixed(2)},${y(p.value).toFixed(2)}`).join(' ');
          return (
            <g key={s.label}>
              {points.length > 1 ? (
                <polygon points={`${x(points[0]!.epoch).toFixed(2)},${baseline.toFixed(2)} ${line} ${x(points[points.length - 1]!.epoch).toFixed(2)},${baseline.toFixed(2)}`} fill={s.color} fillOpacity={0.07} stroke="none" />
              ) : null}
              <polyline points={line} fill="none" stroke={s.color} className="training-chart-line" {...(s.kind === 'lower' ? { strokeDasharray: '6,4' } : {})} />
              {points.map((p) => (
                <circle key={p.epoch} cx={x(p.epoch)} cy={y(p.value)} r={3} fill={s.color} className="training-chart-dot" />
              ))}
            </g>
          );
        })}
        {hover ? <line x1={hover.x} y1={MARGIN.top} x2={hover.x} y2={MARGIN.top + INNER_H} className="training-chart-crosshair" /> : null}
        {hover ? rows.map((r) => <circle key={r.series.label} cx={hover.x} cy={y(r.value)} r={4.5} fill={r.series.color} className="training-chart-hover-dot" />) : null}
        <rect x={MARGIN.left} y={MARGIN.top} width={INNER_W} height={INNER_H} fill="transparent" onMouseMove={move} onMouseLeave={() => setHover(null)} />
      </svg>
      {hover ? (
        <div className="training-chart-tooltip" style={{ display: 'block', left: `${(hover.x / W) * 100}%`, top: 8, transform: hover.x / W > 0.6 ? 'translateX(calc(-100% - 10px))' : 'translateX(10px)' }}>
          <strong>Epoch {hover.epoch}</strong>
          {rows.map((r) => (
            <div key={r.series.label}>
              {r.series.label}: {formatTick(r.value)}
            </div>
          ))}
        </div>
      ) : null}
      <div className="training-chart-axis" style={{ top: `${(MARGIN.top / H) * 100}%`, bottom: `${(MARGIN.bottom / H) * 100}%` }}>
        {yTicks.map((tick) => (
          <span key={`ly${tick}`} className="training-chart-tick training-chart-tick-y" style={{ top: `${((y(tick) - MARGIN.top) / INNER_H) * 100}%` }}>
            {formatTick(tick)}
          </span>
        ))}
        {xTicks.map((tick) => (
          <span key={`lx${tick}`} className="training-chart-tick training-chart-tick-x" style={{ left: `${((x(tick) - MARGIN.left) / INNER_W) * 100}%` }}>
            {formatTick(tick)}
          </span>
        ))}
        <span className="training-chart-caption">Epoch</span>
      </div>
    </div>
  );
}
