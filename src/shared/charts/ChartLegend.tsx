import { useState } from 'react';
import { seriesWithData, type BarChartSpec, type LineChartSpec } from './spec.ts';

/** The ids of the series the person switched off, and the switch. */
export function useHiddenSeries(): [string[], (id: string) => void] {
  const [hidden, setHidden] = useState<string[]>([]);
  return [hidden, (id) => setHidden((now) => (now.includes(id) ? now.filter((x) => x !== id) : [...now, id]))];
}

/** One toggle button per series that has data, so the legend names exactly the lines that can be drawn. */
export function ChartLegend({ spec, hidden, onToggle }: { spec: LineChartSpec; hidden: string[]; onToggle: (id: string) => void }) {
  return (
    <div className="chart-legend" role="group" aria-label={`${spec.title} lines`}>
      {seriesWithData(spec).map((s) => (
        <button key={s.id} type="button" className="chart-legend-item" aria-pressed={!hidden.includes(s.id)} onClick={() => onToggle(s.id)}>
          <svg viewBox="0 0 22 8" aria-hidden="true">
            <line x1="1" y1="4" x2="21" y2="4" stroke={`var(${s.colorToken})`} strokeWidth="2" strokeDasharray={s.dashed ? '4 3' : undefined} />
          </svg>
          {s.label}
        </button>
      ))}
    </div>
  );
}

/** The key of a bar chart: one chip per series, with its colour. Plain text, not a switch. */
export function BarLegend({ spec }: { spec: BarChartSpec }) {
  return (
    <ul className="chart-legend chart-legend--plain" aria-label={`${spec.title} series`}>
      {spec.series.map((s) => (
        <li key={s.id} className="chart-legend-item">
          <svg viewBox="0 0 10 10" aria-hidden="true">
            <rect x="0" y="0" width="10" height="10" rx="2" fill={`var(${s.colorToken})`} />
          </svg>
          {s.label}
        </li>
      ))}
    </ul>
  );
}
