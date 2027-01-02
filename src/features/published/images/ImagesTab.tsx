import { useInfiniteQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { ChevronLeft, ChevronRight, ExternalLink, ImageOff, TriangleAlert } from 'lucide-react';
import { useApi } from '@/app/services.tsx';
import { isApiError } from '@/shared/api/problem.ts';
import type { components } from '@/shared/api/schema';
import { boxColor } from '@/features/library/datasetRows.ts';
import { Button } from '@/shared/ui/Button.tsx';
import { IconButton } from '@/shared/ui/IconButton.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { ImageFilters } from './ImageFilters.tsx';
import { ImageGrid } from './ImageGrid.tsx';
import { frameLabel, Picture, SPLIT_TEXT } from './ImageCard.tsx';
import type { DatasetSearch } from './search.ts';
import { versionImagesOptions, type VersionImage } from './queries.ts';
import './DatasetImages.css';

type Dataset = components['schemas']['DatasetView'];
type Version = components['schemas']['DatasetVersion'];

/** The fallback colours for classes the version has no colour of its own. */
const PALETTE = ['var(--accent)', 'var(--brand-orange)', 'var(--amber)', 'var(--success)', 'var(--danger)', 'var(--accent-text)'];

/** The line a version that is not ready shows in place of its content, on either tab. */
export function versionStateText(version: Version | null): string {
  if (!version) return 'Nothing is published in this dataset yet.';
  if (version.state === 'queued') return 'Queued: it publishes when your earlier one finishes.';
  if (version.state === 'publishing') return 'Publishing…';
  return version.error ?? 'This version could not be built.';
}

interface Props {
  datasetId: string;
  versionId: string;
  version: Version | null;
  dataset: Dataset;
  search: DatasetSearch;
}

/**
 * The Images tab of the dataset page: the filter row, the gallery that loads more while scrolling, and the side card
 * with the chosen frame's picture, its findings, its boxes as text and the way into the job's Review.
 */
export function ImagesTab({ datasetId, versionId, version, dataset, search }: Props) {
  const api = useApi();
  const navigate = useNavigate();
  const every = search.every === 'all' ? 1 : 10;
  const query = useInfiniteQuery(versionImagesOptions(api, datasetId, versionId, { split: search.split, cls: search.cls, finding: search.finding, every }));
  const pages = query.data?.pages ?? [];
  const items = pages.flatMap((page) => page.items);
  const first = pages[0];
  const pictures = first?.pictures;
  const picturesAvailable = pictures?.available ?? false;
  const size = first?.frame ?? { width: 16, height: 9 };
  const showBoxes = search.labels !== 'off';
  const selected = items.find((image) => image.frame === search.frame) ?? items[0] ?? null;
  const selectedIndex = selected ? items.indexOf(selected) : -1;

  // Every filter lives in the address; changing one drops the chosen frame, which is the gallery's own choice.
  const setFilter = (patch: Partial<DatasetSearch>) =>
    void navigate({
      to: '/datasets/$datasetId',
      params: { datasetId },
      search: (prev: DatasetSearch) => {
        const next = { ...prev, ...patch };
        delete next.frame;
        return next;
      },
      replace: true,
    });
  const selectFrame = (frame: number) => void navigate({ to: '/datasets/$datasetId', params: { datasetId }, search: (prev: DatasetSearch) => ({ ...prev, frame }), replace: true });

  if (query.isPending) {
    return (
      <div className="di-layout">
        <Skeleton shape="grid" count={12} label="Loading images" />
        <aside className="di-side" aria-label="Frame">
          <Skeleton shape="block" height={420} label="Loading images" />
        </aside>
      </div>
    );
  }
  // The full error box is only for when there is nothing to show; a failed next page keeps the gallery and says so inline.
  if (query.isError && !query.data) {
    const conflict = isApiError(query.error) && query.error.status === 409;
    return (
      <div role="alert" className="box-empty">
        <p>{conflict ? 'The files of this version cannot be read just now. Try again in a moment.' : 'The images could not be loaded.'}</p>
        <Button onClick={() => void query.refetch()}>Try again</Button>
      </div>
    );
  }

  const chosen = Boolean(search.split || search.cls || search.finding);
  const skipped = (first?.skippedFiles ?? 0) > 0 || (first?.skippedLines ?? 0) > 0;
  const note = [skipped ? 'Some entries could not be read and are left out.' : '', first?.indexTruncated ? 'The list was cut at its limit.' : ''].filter(Boolean).join(' ');
  const jobGone = dataset.jobDeleted || pictures?.reason === 'job_deleted';

  return (
    <div className="di-wrap">
      {first ? <ImageFilters filters={first.filters} search={search} colors={version?.classColors} palette={PALETTE} onFilter={setFilter} /> : null}
      {pictures && !pictures.available && pictures.message ? (
        <p className="di-note" role="status">
          <ImageOff aria-hidden="true" />
          {pictures.message}
        </p>
      ) : null}
      <div className="di-layout">
        {/* The gallery is dimmed while a changed filter loads its first page over the previous one. */}
        <div className="di-gallery" data-stale={query.isPlaceholderData || undefined}>
          {items.length === 0 ? (
            chosen ? (
              <p className="box-empty">
                No images match these filters.{' '}
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setFilter({ split: undefined, cls: undefined, finding: undefined })}
                >
                  Clear filters
                </Button>
              </p>
            ) : (
              <p className="box-empty">This version has no images.</p>
            )
          ) : (
            <ImageGrid
              items={items}
              selectedFrame={selected?.frame}
              onSelect={selectFrame}
              showBoxes={showBoxes}
              size={size}
              colors={version?.classColors}
              palette={PALETTE}
              picturesAvailable={picturesAvailable}
              hasNextPage={query.hasNextPage}
              isFetchingNextPage={query.isFetchingNextPage}
              loadMoreError={query.isError && query.data !== undefined}
              fetchNextPage={() => void query.fetchNextPage()}
              count={`Showing ${items.length} of ${first?.total ?? 0}`}
              note={note}
            />
          )}
        </div>
        {selected ? (
          <SideCard
            image={selected}
            size={size}
            colors={version?.classColors}
            palette={PALETTE}
            showBoxes={showBoxes}
            picturesAvailable={picturesAvailable}
            jobGone={jobGone}
            first={selectedIndex <= 0}
            last={selectedIndex === items.length - 1 && !query.hasNextPage}
            onPrev={() => selectFrame(items[selectedIndex - 1]!.frame)}
            onNext={() => {
              if (selectedIndex < items.length - 1) selectFrame(items[selectedIndex + 1]!.frame);
              else void query.fetchNextPage();
            }}
          />
        ) : null}
      </div>
    </div>
  );
}

interface SideCardProps {
  image: VersionImage;
  size: { width: number; height: number };
  colors?: Record<string, string> | null;
  palette: readonly string[];
  showBoxes: boolean;
  picturesAvailable: boolean;
  jobGone: boolean;
  first: boolean;
  last: boolean;
  onPrev: () => void;
  onNext: () => void;
}

/** The card beside the gallery: the chosen frame's picture with its boxes, its findings, its boxes as text and the way into Review. */
function SideCard({ image, size, colors, palette, showBoxes, picturesAvailable, jobGone, first, last, onPrev, onNext }: SideCardProps) {
  return (
    <aside className="di-side" aria-label="Frame">
      <div className="di-side-head">
        <h2 aria-live="polite">
          Frame {frameLabel(image.frame)}
        </h2>
        <IconButton label="Previous image" disabled={first} onClick={onPrev}>
          <ChevronLeft />
        </IconButton>
        <IconButton label="Next image" disabled={last} onClick={onNext}>
          <ChevronRight />
        </IconButton>
      </div>
      <Picture image={image} size={size} colors={colors} palette={palette} showBoxes={showBoxes} picturesAvailable={picturesAvailable} />
      <dl className="di-facts">
        <div className="di-fact">
          <dt className="muted">Split</dt>
          <dd>{SPLIT_TEXT[image.split] ?? image.split}</dd>
        </div>
        <div className="di-fact">
          <dt className="muted">Boxes</dt>
          <dd className="num">{image.boxes.length}</dd>
        </div>
      </dl>
      {image.findings.length > 0 ? (
        <ul className="di-findings">
          {image.findings.map((finding, index) => (
            <li key={`${finding.reason}:${index}`} className="di-finding">
              <TriangleAlert aria-hidden="true" />
              <div>
                <strong>{finding.reason}</strong>
                {finding.detail ? <p>{finding.detail}</p> : null}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted di-none">No findings on this image.</p>
      )}
      {image.boxes.length > 0 ? (
        <ul className="di-boxes" aria-label="Boxes">
          {image.boxes.map((box, index) => (
            <li key={`${box.classId}:${index}`}>
              <i style={{ background: boxColor(box.className, box.classId, colors, palette) }} aria-hidden="true" />
              <span className="di-box-name">{box.className ?? `class ${box.classId}`}</span>
              <span className="num">
                {Math.round(box.box[2] ?? 0)} × {Math.round(box.box[3] ?? 0)} px
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {jobGone ? (
        <>
          <button type="button" className="btn di-fix" disabled title="The job was deleted, so this frame cannot be opened.">
            <ExternalLink aria-hidden="true" />
            Fix in Review
          </button>
          <p className="muted di-fix-note">The job was deleted, so this frame cannot be opened.</p>
        </>
      ) : (
        <>
          <Link to="/jobs/$jobId/review" params={{ jobId: image.jobId }} search={{ frame: image.frame }} className="btn di-fix">
            <ExternalLink aria-hidden="true" />
            Fix in Review
          </Link>
          <p className="muted di-fix-note">Opens this frame in the job. Publish again to put the fix in the next version.</p>
        </>
      )}
    </aside>
  );
}
