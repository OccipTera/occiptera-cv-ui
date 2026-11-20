import { useParams } from '@tanstack/react-router';
import type { ComponentType } from 'react';
import { TrainPage } from '@/features/train/TrainPage.tsx';
import { Breadcrumb } from './Breadcrumb.tsx';
import { ExportToolPage } from './export/ExportToolPage.tsx';
import { OptionPreviewPage } from './options/OptionPreviewPage.tsx';
import { findOption, type OptionId } from './options/registry.ts';

/** The page of each live option. A mocked option shows its preview instead. */
const LIVE_PAGES: Partial<Record<OptionId, ComponentType>> = {
  train: TrainPage,
  export: ExportToolPage,
};

/** What `/datasets/$datasetId/$versionId/$optionId` shows: the option's page under a breadcrumb, or a message for a name that is not an option. */
export function OptionRoutePage() {
  const { datasetId, versionId, optionId } = useParams({ strict: false }) as { datasetId: string; versionId: string; optionId: string };
  const option = findOption(optionId);
  if (!option) return <p className="empty-hint">There is nothing called &ldquo;{optionId}&rdquo; to do with a dataset.</p>;
  const Live = option.status === 'live' ? LIVE_PAGES[option.id] : undefined;
  return (
    <>
      <Breadcrumb datasetId={datasetId} versionId={versionId} label={option.title} />
      {Live ? <Live /> : <OptionPreviewPage optionId={option.id} />}
    </>
  );
}
