import type { components } from '@/shared/api/schema';
import type { DatasetSearch } from './search.ts';

type Dataset = components['schemas']['DatasetView'];
type Version = components['schemas']['DatasetVersion'];

/** The line a version that is not ready shows in place of its content, on either tab. */
export function versionStateText(version: Version | null): string {
  if (!version) return 'Nothing is published in this dataset yet.';
  if (version.state === 'queued') return 'Queued: it publishes when your earlier one finishes.';
  if (version.state === 'publishing') return 'Publishing…';
  return version.error ?? 'This version could not be built.';
}

/**
 * The Images tab of the dataset page. Q218 fills the gallery; the stub keeps the props the page passes, so the
 * underscored ones are the ones the stub does not read yet.
 */
export function ImagesTab({ datasetId: _datasetId, versionId: _versionId, version, dataset: _dataset, search: _search }: { datasetId: string; versionId: string; version: Version | null; dataset: Dataset; search: DatasetSearch }) {
  if (version?.state !== 'ready') return <p className="box-empty">{versionStateText(version)}</p>;
  return <p className="box-empty">Images come next.</p>;
}
