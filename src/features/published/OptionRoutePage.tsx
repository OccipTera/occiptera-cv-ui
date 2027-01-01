import { useQuery } from '@tanstack/react-query';
import { useParams, useSearch } from '@tanstack/react-router';
import { useApi } from '@/app/services.tsx';
import { TerminalDock } from '@/features/terminal/TerminalDock.tsx';
import { datasetOptions, datasetOutputsOptions } from './queries.ts';
import { lazy, Suspense, type ComponentType } from 'react';
import { Breadcrumb } from './Breadcrumb.tsx';
import { ExportToolPage } from './export/ExportToolPage.tsx';
import { OptionPreviewPage } from './options/OptionPreviewPage.tsx';
import { findOption, type OptionId } from './options/registry.ts';

// The training page and its form load when the option is opened, so they stay out of the entry chunk.
const TrainPage = lazy(() => import('@/features/train/TrainPage.tsx').then((module) => ({ default: module.TrainPage })));
// Likewise the Evaluate page, which pulls in the chart and the picture overlay.
const EvaluatePage = lazy(() => import('./evaluate/EvaluatePage.tsx').then((module) => ({ default: module.EvaluatePage })));
// And the Compare runs page, which pulls in the same chart chunk as the results panel.
const ComparePage = lazy(() => import('./compare/ComparePage.tsx').then((module) => ({ default: module.ComparePage })));

/** The page of each live option. A mocked option shows its preview instead. */
const LIVE_PAGES: Partial<Record<OptionId, ComponentType>> = {
  train: TrainPage,
  export: ExportToolPage,
  'evaluate-model': EvaluatePage,
  experiment: ComparePage,
};

/** What `/datasets/$datasetId/$versionId/$optionId` shows: the option's page under a breadcrumb, or a message for a name that is not an option. */
export function OptionRoutePage() {
  const { datasetId, versionId, optionId } = useParams({ strict: false }) as { datasetId: string; versionId: string; optionId: string };
  const search = useSearch({ strict: false }) as { run?: unknown };
  const api = useApi();
  const dataset = useQuery(datasetOptions(api, datasetId)).data;
  const outputs = useQuery({ ...datasetOutputsOptions(api, datasetId, versionId), enabled: optionId === 'train' }).data?.items;
  const option = findOption(optionId);
  if (!option) return <p className="empty-hint">There is nothing called &ldquo;{optionId}&rdquo; to do with a dataset.</p>;
  const Live = option.status === 'live' ? LIVE_PAGES[option.id] : undefined;
  // Training writes its output to the stream of the dataset's first source job; the dock sits under the page as it does under a job's steps.
  const logJobId = optionId === 'train' ? (dataset?.sourceJobIds?.[0] ?? null) : null;
  // On a run's page the dock shows that run's lines only; the fresh page, and a `run` that is not a train output of this version
  // (stale or unknown, as TrainPage also treats it), show the whole log. The router may parse an all-digit id as a number, so it is compared as text.
  const named = optionId === 'train' && (typeof search.run === 'string' || typeof search.run === 'number') ? String(search.run) : '';
  // Until the outputs arrive a named run is kept, so a valid run page does not flash the whole log first.
  const runId = named && (!outputs || outputs.some((o) => o.tool === 'train' && o.outputId === named)) ? named : undefined;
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
      {logJobId ? <TerminalDock key={logJobId} jobId={logJobId} runId={runId} /> : null}
    </div>
  );
}
