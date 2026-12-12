import { useMemo } from 'react';
import { Chart } from '@/shared/charts/Chart.tsx';
import { useHiddenSeries } from '@/shared/charts/ChartLegend.tsx';
import type { LineChartSpec } from '@/shared/charts/spec.ts';
import type { EpochPoint } from './runs.ts';
import { trainingChartSpecs, windowSeries } from './series.ts';

function One({ spec }: { spec: LineChartSpec }) {
  const [hidden, toggle] = useHiddenSeries();
  return <Chart spec={spec} hidden={hidden} onToggle={toggle} />;
}

/** The run's loss and accuracy charts, over the last `windowSize` epochs (all when null). */
export function TrainingCharts({ epochs, windowSize }: { epochs: EpochPoint[]; windowSize: number | null }) {
  const specs = useMemo(() => trainingChartSpecs(windowSeries(epochs, windowSize)), [epochs, windowSize]);
  if (specs.length === 0) return <p className="muted">No epochs yet.</p>;
  return (
    <div className="train-charts">
      {specs.map((spec) => (
        <One key={spec.title} spec={spec} />
      ))}
    </div>
  );
}
