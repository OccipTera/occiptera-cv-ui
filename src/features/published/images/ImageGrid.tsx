import { useEffect, useRef } from 'react';
import { Button } from '@/shared/ui/Button.tsx';
import { ImageTile } from './ImageCard.tsx';
import type { VersionImage } from './queries.ts';

interface Props {
  items: VersionImage[];
  selectedFrame: number | undefined;
  onSelect: (frame: number) => void;
  showBoxes: boolean;
  size: { width: number; height: number };
  colors?: Record<string, string> | null;
  palette: readonly string[];
  picturesAvailable: boolean;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  fetchNextPage: () => void;
  /** "Showing n of total", under the grid. */
  count: string;
  /** The muted line under the count, when entries were left out or the list was cut. */
  note: string;
}

/** The gallery: the tiles, the sentinel that loads the next page as it comes into view, "Load more" for the keyboard, and the count. */
export function ImageGrid({ items, selectedFrame, onSelect, showBoxes, size, colors, palette, picturesAvailable, hasNextPage, isFetchingNextPage, fetchNextPage, count, note }: Props) {
  const sentinel = useRef<HTMLDivElement>(null);

  // Scrolling to the end brings the next page in (where the browser can tell us).
  useEffect(() => {
    const node = sentinel.current;
    if (!node || !hasNextPage || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) fetchNextPage();
      },
      { rootMargin: '200px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasNextPage, fetchNextPage]);

  return (
    <>
      <div className="di-grid">
        {items.map((image) => (
          <ImageTile
            key={`${image.frame}:${image.split}`}
            image={image}
            selected={image.frame === selectedFrame}
            showBoxes={showBoxes}
            size={size}
            colors={colors}
            palette={palette}
            picturesAvailable={picturesAvailable}
            onSelect={() => onSelect(image.frame)}
          />
        ))}
      </div>
      {hasNextPage ? <div ref={sentinel} className="di-sentinel" aria-hidden="true" /> : null}
      {hasNextPage ? (
        <div className="di-more">
          <Button busy={isFetchingNextPage} onClick={fetchNextPage}>
            Load more
          </Button>
        </div>
      ) : null}
      {items.length > 0 ? (
        <>
          <p className="di-count muted">{count}</p>
          {note ? <p className="di-count muted">{note}</p> : null}
        </>
      ) : null}
    </>
  );
}
