import { useQuery } from '@tanstack/react-query';
import { useRef, useState, type ChangeEvent } from 'react';
import { useServices } from '@/app/services.tsx';
import { fetchBlob } from '@/shared/api/blob.ts';
import { parseScrub, previewLeft, secondsAtPointer, tileAt, type ScrubLayout } from './scrub.ts';

interface Props {
  /** The `video` part of the workspace (carries `scrub` when the sprite exists). */
  video: unknown;
  /** API path of the sprite picture (read with the sign-in; no storage link). */
  scrubUrl: string | undefined;
  value: number;
  max: number;
  disabled: boolean;
  onChange: (event: ChangeEvent<HTMLInputElement>) => void;
  clock: (seconds: number) => string;
  /** True while the thumb is held down. */
  onDragChange?: (dragging: boolean) => void;
  /** The seconds of the frames with drawn boxes: a diamond over the timeline at each. */
  marks?: readonly number[];
}

interface Hover {
  seconds: number;
  left: number;
}

/** The navigation keys that move the thumb while the slider has focus; a held one is paced like a held thumb. */
const NAV_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End']);

/**
 * The sprite's object URL, read from the API with the user's sign-in (Q26). Cached per path; the URL is freed when the
 * query client drops it. `undefined` until it arrives (or when there is no sprite).
 */
function useScrubSprite(scrubUrl: string | undefined): string | undefined {
  const { config, auth, streamFetch } = useServices();
  const picture = useQuery({
    queryKey: ['image', 'scrub', scrubUrl ?? ''], // 'image': the cache frees the object URL when it drops the entry (see createQueryClient)
    enabled: Boolean(scrubUrl),
    staleTime: 30 * 60_000,
    gcTime: 30 * 60_000,
    retry: false,
    queryFn: async ({ signal }) => {
      const blob = await fetchBlob(scrubUrl!, { baseUrl: config.apiBaseUrl, auth, signal, ...(streamFetch ? { fetch: streamFetch } : {}) });
      return typeof URL.createObjectURL === 'function' ? URL.createObjectURL(blob) : '';
    },
  });
  return picture.data || undefined;
}

/**
 * The video timeline slider. Looks and behaves like the plain range input; when the video has a preview sprite it also shows a
 * picture of the moment under the pointer, above the slider, while you hover or drag.
 */
export function ScrubTimeline({ video, scrubUrl, value, max, disabled, onChange, clock, onDragChange, marks }: Props) {
  const spriteUrl = useScrubSprite(scrubUrl);
  const layout: ScrubLayout | null = scrubUrl ? parseScrub(video) : null;
  const wrap = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<Hover | null>(null);

  const dragging = useRef(false);
  /** The thumb is held until the pointer is let go, wherever that happens. */
  function startDrag() {
    if (disabled || dragging.current) return;
    dragging.current = true;
    onDragChange?.(true);
    const end = () => {
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      dragging.current = false;
      setHover(null);
      onDragChange?.(false);
    };
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  }

  function track(clientX: number) {
    if (!layout || !wrap.current || !(max > 0)) return;
    const box = wrap.current.getBoundingClientRect();
    setHover({ seconds: secondsAtPointer(clientX, box, max), left: previewLeft(clientX, box, layout.tileWidth) });
  }

  const tile = layout && hover && spriteUrl ? tileAt(layout, hover.seconds) : null;
  return (
    <div
      ref={wrap}
      className="video-timeline-wrap"
      onPointerDown={(event) => {
        startDrag();
        track(event.clientX);
      }}
      onPointerMove={(event) => track(event.clientX)}
      onPointerLeave={() => {
        if (!dragging.current) setHover(null);
      }}
    >
      <input
        className="video-timeline"
        type="range"
        min={0}
        max={max}
        step={0.01}
        value={value}
        disabled={disabled}
        aria-label="Video timeline"
        onChange={onChange}
        // A held navigation key is paced like a held thumb: the seeks that fetch from the server wait their turn,
        // and the last position is asked for when the key is let go (or the slider loses focus).
        onKeyDown={(event) => {
          if (NAV_KEYS.has(event.key)) onDragChange?.(true);
        }}
        onKeyUp={(event) => {
          if (NAV_KEYS.has(event.key)) onDragChange?.(false);
        }}
        onBlur={() => onDragChange?.(false)}
      />
      {marks && marks.length > 0 ? (
        <span className="video-timeline-marks" aria-hidden="true">
          {marks.map((seconds, index) => (
            <span key={index} className="video-timeline-mark" title="Boxes drawn on this frame" style={{ left: `${max > 0 ? (seconds / max) * 100 : 0}%` }} />
          ))}
        </span>
      ) : null}
      {layout && hover && tile && spriteUrl ? (
        <div className="video-timeline-preview" style={{ left: hover.left, width: layout.tileWidth }} aria-hidden="true" data-testid="timeline-preview">
          <div
            className="video-timeline-preview-picture"
            style={{
              width: layout.tileWidth,
              height: layout.tileHeight,
              backgroundImage: `url("${spriteUrl}")`,
              backgroundSize: `${layout.cols * layout.tileWidth}px ${layout.rows * layout.tileHeight}px`,
              backgroundPosition: `-${tile.x}px -${tile.y}px`,
            }}
          />
          <span className="video-timeline-preview-time">{clock(hover.seconds)}</span>
        </div>
      ) : null}
    </div>
  );
}
