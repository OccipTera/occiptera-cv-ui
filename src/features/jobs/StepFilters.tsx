import { useEffect, useState } from 'react';
import { STEP_LABELS, STEP_ORDER } from './steps.ts';
import './JobsPage.css';

/** Nothing is drawn until this long has passed, so a load that is quick does not flash a placeholder (the Skeleton's rule). */
const SKELETON_DELAY_MS = 300;

interface Props {
  /** The filter the address names: `all` or a step word. */
  value: string;
  /** The counts the first page's `stepCounts` gave, or null when the API sent none. */
  counts: Record<string, number> | null;
  /** True until the list has answered: the strip shows placeholders, not zeroes. */
  loading: boolean;
  onPick: (step: string) => void;
}

/** The one row of filters, each with its count: All jobs first, then the steps in order. Pressing the chosen one again goes back to All jobs. */
export function StepFilters({ value, counts, loading, onPick }: Props) {
  const [showSkeleton, setShowSkeleton] = useState(false);
  useEffect(() => {
    if (!loading) return undefined;
    const timer = window.setTimeout(() => setShowSkeleton(true), SKELETON_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [loading]);
  const cells = [
    { key: 'all', label: 'All jobs', count: counts ? Object.values(counts).reduce((sum, n) => sum + n, 0) : undefined },
    ...STEP_ORDER.map((step) => ({ key: step, label: STEP_LABELS[step], count: counts ? (counts[step] ?? 0) : undefined })),
  ];
  return (
    <div className="jobs-steps" role="group" aria-label="Filter by next step">
      {cells.map((cell) => (
        <button key={cell.key} type="button" className="jobs-step" aria-pressed={value === cell.key} onClick={() => onPick(cell.key)}>
          {loading ? showSkeleton ? <span className="jobs-step-count skeleton jobs-step-count--skeleton" aria-hidden="true" /> : null : <span className="jobs-step-count">{cell.count ?? 0}</span>}
          <span className="jobs-step-label">{cell.label}</span>
        </button>
      ))}
    </div>
  );
}
