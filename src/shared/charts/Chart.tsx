import { lazy, Suspense, type ReactNode } from 'react';
import './Chart.css';
import { BarLegend, ChartLegend } from './ChartLegend.tsx';
import type { ChartSpec } from './spec.ts';

// The chart library is its own chunk, fetched the first time a page shows a chart.
const ChartImpl = lazy(() => import('./ChartImpl.tsx'));

/**
 * Every chart in the app: a title, the legend (when `onToggle` is given), the plot and the sentence that says what it shows.
 * While the plot's chunk loads the frame and title stay put, so the layout does not move.
 */
export function Chart({ spec, hidden = [], onToggle, headerExtra, onEpochHover, readout }: { spec: ChartSpec; hidden?: string[]; onToggle?: (id: string) => void; headerExtra?: ReactNode; onEpochHover?: (epoch: number | null) => void; readout?: ReactNode }) {
  return (
    <figure className="chart">
      {headerExtra ? (
        <div className="chart-head">
          <figcaption className="chart-title">{spec.title}</figcaption>
          {headerExtra}
        </div>
      ) : (
        <figcaption className="chart-title">{spec.title}</figcaption>
      )}
      {spec.kind === 'bar' ? <BarLegend spec={spec} /> : null}
      {spec.kind === 'line' && onToggle ? <ChartLegend spec={spec} hidden={hidden} onToggle={onToggle} /> : null}
      {readout}
      <Suspense fallback={<div className="chart-plot chart-canvas" aria-busy="true" />}>
        <ChartImpl spec={spec} hidden={hidden} onEpochHover={onEpochHover} />
      </Suspense>
      <p className="chart-desc">{spec.description}</p>
    </figure>
  );
}
