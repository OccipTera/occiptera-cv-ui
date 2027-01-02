import { useState } from 'react';
import { Link, type LinkProps } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Image as ImageIcon } from 'lucide-react';
import { useApi } from '@/app/services.tsx';
import { HealthWords } from '@/features/library/DatasetPreview.tsx';
import { samplePictures } from '@/features/library/datasetRows.ts';
import { libraryDatasetsOptions } from '@/features/library/queries.ts';
import { AuthedImage } from '@/shared/ui/AuthedImage.tsx';
import { SearchInput } from '@/shared/ui/Field.tsx';
import { EmptyState } from '@/shared/ui/EmptyState.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import './tools.css';

/** One dataset as the library list carries it. */
type DatasetQueryFn = NonNullable<ReturnType<typeof libraryDatasetsOptions>['queryFn']>;
export type DatasetItem = Awaited<ReturnType<DatasetQueryFn>>[number];

/** "<n> images, <k> classes", plus ", from <video>" when the dataset came from one. */
function factLine(d: { frameCount: number; classCounts?: Record<string, number> | null; sourceVideo?: string | null }): string {
  const classes = Object.keys(d.classCounts ?? {}).length;
  const base = `${d.frameCount} images, ${classes} ${classes === 1 ? 'class' : 'classes'}`;
  return d.sourceVideo ? `${base}, from ${d.sourceVideo}` : base;
}

/** One dataset row: its first sample as a thumbnail (the neutral placeholder when it has none), the name and
 *  its fact line, and at the right the health word when the dataset carries one, else the version (or the
 *  reason it cannot start). */
function DatasetRow({ d, linkFor }: { d: DatasetItem; linkFor: (d: DatasetItem) => LinkProps }) {
  const version = d.newestVersion;
  const ready = version !== undefined && version !== null && version.state === 'ready';
  const thumb = samplePictures(d)[0]?.previewUrl ?? null;
  const right = ready ? (d.health != null ? <HealthWords health={d.health} /> : (version!.name ?? '')) : version === undefined || version === null ? 'No version yet' : `Not ready: ${version.state}`;
  const row = (
    <>
      <span className="train-ds-pic" aria-hidden="true">
        {thumb ? <AuthedImage src={thumb} alt="" /> : <ImageIcon />}
      </span>
      <span className="train-ds-text">
        <span className="train-ds-name">{d.name}</span>
        <span className="train-ds-sub">{factLine(d)}</span>
      </span>
      <span className="train-ds-right">{right}</span>
    </>
  );
  if (!ready) {
    return (
      <div className="train-ds-row train-ds-row-off">
        {row}
      </div>
    );
  }
  return <Link className="train-ds-row" {...linkFor(d)}>{row}</Link>;
}

/**
 * The searchable list of the person's datasets, shared by the Train dataset step and the tool pages' first step:
 * a ready row is a link where `linkFor` says, a not-ready one is shown with the reason and cannot be chosen.
 */
export function DatasetPicker({ linkFor }: { linkFor: (d: DatasetItem) => LinkProps }) {
  const api = useApi();
  const datasets = useQuery(libraryDatasetsOptions(api));
  const [search, setSearch] = useState('');
  const needle = search.trim().toLowerCase();
  const items = (datasets.data ?? []).filter((d) => !needle || [d.name, d.sourceVideo ?? ''].some((text) => text.toLowerCase().includes(needle)));

  return (
    <>
      <div className="train-step-search">
        <SearchInput aria-label="Search datasets" placeholder="Search by name or video" value={search} onChange={(event) => setSearch(event.target.value)} />
      </div>
      {datasets.isPending ? (
        <div className="train-step-list">
          <Skeleton shape="lines" count={4} label="Loading datasets" />
        </div>
      ) : datasets.isError ? (
        <div className="train-step-error" role="alert">
          <p>The datasets could not be loaded.</p>
          <button type="button" className="btn btn-sm" onClick={() => void datasets.refetch()}>
            Retry
          </button>
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={<ImageIcon aria-hidden="true" />}
          {...(datasets.data?.length
            ? {}
            : { action: <Link to="/jobs" search={{ status: 'all', q: '' }} className="btn btn-primary">Open Jobs</Link> })}
        >
          {datasets.data?.length ? 'No dataset matches that search.' : 'Publish a job to make your first dataset.'}
        </EmptyState>
      ) : (
        <div className="train-step-list">
          {items.map((d) => (
            <DatasetRow key={d.datasetId} d={d} linkFor={linkFor} />
          ))}
        </div>
      )}
    </>
  );
}
