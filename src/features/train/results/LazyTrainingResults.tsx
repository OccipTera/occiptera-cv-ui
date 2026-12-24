import { lazy, Suspense, type ComponentProps } from 'react';
import type { TrainingResults as TrainingResultsComponent } from './TrainingResults.tsx';

// The panel and the charts behind it load when a results panel is first shown, so they stay out of the entry chunk.
const TrainingResults = lazy(() => import('./TrainingResults.tsx').then((module) => ({ default: module.TrainingResults })));

/** Holds the panel's place while it loads: about the height of the score tiles and the first chart row. */
function ResultsFallback() {
  return <div className="res" role="status" aria-busy="true" aria-label="Loading results" style={{ minHeight: 560 }} />;
}

export function LazyTrainingResults(props: ComponentProps<typeof TrainingResultsComponent>) {
  return (
    <Suspense fallback={<ResultsFallback />}>
      <TrainingResults {...props} />
    </Suspense>
  );
}
