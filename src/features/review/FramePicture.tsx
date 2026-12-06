import { useEffect, useState, type CSSProperties } from 'react';
import { Button } from '@/shared/ui/Button.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { usePicture, usePictureCache } from './pictureCache.ts';

interface Props {
  /** The picture's API path, exactly as the server sent it (it carries the preview's ETag as `v=`). Null, empty or missing once the data is here says there is none. */
  src: string | null | undefined;
  /** The class the view puts on its `<img>`: `review-preview` or `issue-preview`. */
  className: string;
  alt: string;
  /** The frame's own data failed to load: "Try again" refetches it. */
  dataFailed?: boolean;
  /** The frame's own data is still on its way: the picture asked for is not the one shown yet. */
  dataLoading?: boolean;
  /** Refetch the frame's data (the picture is retried on its own). */
  onRetryData?: () => void;
  /** Says whether the picture on screen is not the one asked for yet, so the caller can hold back what depends on it. */
  onPending?: (pending: boolean) => void;
  /** Says whether the picture or the frame's data failed, so the caller can hold back what depends on it. */
  onFailed?: (failed: boolean) => void;
  style?: CSSProperties;
}

/**
 * The picture of the frame in view, read from the picture cache. The picture already on screen stays
 * there, dimmed, until the new one is decoded, so stepping through frames never flashes an empty stage;
 * before any picture was shown, the loading placeholder stays. A picture or the frame's data that
 * failed says so, with a way to try again.
 */
export function FramePicture({ src, className, alt, dataFailed, dataLoading, onRetryData, onPending, onFailed, style }: Props) {
  const picture = usePicture(src);
  const cache = usePictureCache();
  // The picture on screen: the ready one of `src`, else the last shown one. Derived during render, so a
  // picture that is already in the cache never flashes the placeholder for one render.
  const [shown, setShown] = useState<{ path: string; url: string } | null>(null);
  const ready = picture.url && src ? { path: src, url: picture.url } : null;
  // The data is here and names no picture: the last frame's picture must not stand in for it.
  const absent = !src && !dataLoading && !dataFailed;
  if (ready && shown?.path !== ready.path) setShown(ready);
  if (absent && shown) setShown(null);
  const shownFor = absent ? null : (ready ?? shown);
  const pending = Boolean(dataLoading) || (Boolean(src) && shownFor?.path !== src);

  // The picture on screen is pinned, so it is never evicted and its object URL never revoked while it shows.
  useEffect(() => {
    const path = shownFor?.path;
    if (!path) return;
    return cache.pin(path);
  }, [cache, shownFor?.path]);

  useEffect(() => {
    onPending?.(pending);
  }, [onPending, pending]);

  const failed = absent || Boolean(dataFailed) || (picture.failed && Boolean(src));
  useEffect(() => {
    onFailed?.(failed);
  }, [onFailed, failed]);

  if (failed) {
    return (
      <div className="frame-error" role="alert">
        <p>{absent ? 'This frame has no picture.' : 'This frame’s picture could not load.'}</p>
        <Button variant="secondary" size="sm" onClick={() => (dataFailed || absent ? onRetryData?.() : picture.retry())}>
          Try again
        </Button>
      </div>
    );
  }

  return (
    <>
      {shownFor ? (
        <img
          className={className}
          data-source={shownFor.path}
          alt={alt}
          draggable={false}
          src={shownFor.url}
          style={{ ...style, opacity: pending ? 0.55 : 1 }}
        />
      ) : (
        <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}>
          <Skeleton height={120} label="Loading frame" />
        </div>
      )}
      {pending ? (
        <div className="frame-progress" role="progressbar" aria-label="Loading the frame">
          <i />
        </div>
      ) : null}
    </>
  );
}
