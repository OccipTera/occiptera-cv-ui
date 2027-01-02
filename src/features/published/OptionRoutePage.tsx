import { useParams } from '@tanstack/react-router';
import { lazy, Suspense, type ComponentType } from 'react';
import { Breadcrumb } from './Breadcrumb.tsx';
import { OptionPreviewPage } from './options/OptionPreviewPage.tsx';
import { findOption, type OptionId } from './options/registry.ts';

// The Evaluate page pulls in the chart and the picture overlay, so it stays out of the entry chunk.
const EvaluatePage = lazy(() => import('./evaluate/EvaluatePage.tsx').then((module) => ({ default: module.EvaluatePage })));

/** The page of each live option. A mocked option shows its preview instead. */
const LIVE_PAGES: Partial<Record<OptionId, ComponentType>> = {
  'evaluate-model': EvaluatePage,
};

/** What `/datasets/$datasetId/$versionId/$optionId` shows: the option's page under a breadcrumb, or a message for a name that is not an option. */
export function OptionRoutePage() {
  const { datasetId, versionId, optionId } = useParams({ strict: false }) as { datasetId: string; versionId: string; optionId: string };
  const option = findOption(optionId);
  if (!option) return <p className="empty-hint">There is nothing called &ldquo;{optionId}&rdquo; to do with a dataset.</p>;
  const Live = option.status === 'live' ? LIVE_PAGES[option.id] : undefined;
  return (
    <div className="job-frame">
      <div className="view-slot">
        <Breadcrumb datasetId={datasetId} versionId={versionId} label={option.title} />
        {Live ? (
          <Suspense fallback={null}>
            <Live />
          </Suspense>
        ) : (
          <OptionPreviewPage optionId={option.id} />
        )}
      </div>
    </div>
  );
}
