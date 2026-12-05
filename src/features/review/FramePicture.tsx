import { useEffect, useState, type CSSProperties } from 'react';
import { Button } from '@/shared/ui/Button.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { usePicture } from './pictureCache.ts';

interface Props {
  /** The picture's API path, exactly as the server sent it (it carries the preview's ETag as `v=`). Null or missing shows nothing. */
  src: string | null | undefined;
  /** The class the view puts on its `<img>`: `review-preview` or `issue-preview`. */
  className: string;
  alt: string;
  /** The frame's own data failed to load: "Try again" refetches it. */
  dataFailed?: boolean;
  /** Refetch the frame's data (the picture is retried on its own). */
  onRetryData?: () => void;
  /** Says whether the picture on screen is not the one asked for yet, so the caller can hold back what depends on it. */
  onPending?: (pending: boolean) => void;
  style?: CSSProperties;
}

/**
 * The picture of the frame in view, read from the picture cache. The picture already on screen stays
 * there, dimmed, until the new one is decoded, so stepping through frames never flashes an empty stage;
 * before any picture was shown, the loading placeholder stays. A picture or the frame's data that
 * failed says so, with a way to try again.
 */
export function FramePicture({ src, className, alt, dataFailed, onRetryData, onPending, style }: Props) {
  const picture = usePicture(src);
  // The picture the cache holds for the frame in view; the previous one stays on screen while it arrives.
  const ready = picture.url ? { path: src as string, url: picture.url } : null;
  const [shown, setShown] = useState<{ path: string; url: string } | null>(null);
  const shownFor = shown?.path === src ? shown : null;
  const keep = ready as { path: string; url: string } | null;

  useEffect(() => {
    if (!keep) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the picture arrives from the cache after the render that asked for it
    setShown((current) => (current && current.path === keep.path && current.url === keep.url ? current : keep));
  }, [keep]);

  const pending = Boolean(src) && shownFor?.path !== src;
  useEffect(() => {
    onPending?.(pending);
  }, [onPending, pending]);

  const failed = Boolean(dataFailed) || (picture.failed && Boolean(src));
  if (failed) {
    return (
      <div className="frame-error" role="alert">
        <p>This frame’s picture could not load.</p>
        <Button variant="secondary" size="sm" onClick={() => (dataFailed ? onRetryData?.() : picture.retry())}>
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