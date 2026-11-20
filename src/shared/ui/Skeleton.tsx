import { useEffect, useState, type CSSProperties } from 'react';

interface Props {
  /** `block` is one rectangle, `lines` is stacked text lines, `grid` is a set of cards. */
  shape?: 'block' | 'lines' | 'grid';
  /** How many lines or cards. */
  count?: number;
  /** Height of a block, or of each card. */
  height?: number | string;
  /** What is loading, for screen readers. */
  label?: string;
  /** Nothing is drawn until this long has passed, so a load that is quick does not flash a placeholder. */
  delayMs?: number;
}

const DEFAULT_DELAY_MS = 300;

/**
 * A grey placeholder in the shape of the content that is loading into an area. It appears only after a short delay,
 * and only inside the area it stands for, so the rest of the page stays usable.
 */
export function Skeleton({ shape = 'block', count = 3, height, label = 'Loading', delayMs = DEFAULT_DELAY_MS }: Props) {
  const [visible, setVisible] = useState(delayMs <= 0);
  useEffect(() => {
    if (delayMs <= 0) return undefined;
    const timer = window.setTimeout(() => setVisible(true), delayMs);
    return () => window.clearTimeout(timer);
  }, [delayMs]);

  const style: CSSProperties | undefined = height !== undefined ? { height } : undefined;
  return (
    <div className={`skeleton-region skeleton-region--${shape}`} role="status" aria-busy="true" aria-label={label}>
      {visible ? (
        shape === 'block' ? (
          <div className="skeleton" style={style} />
        ) : (
          Array.from({ length: Math.max(1, count) }, (_, index) => (
            <div key={index} className={shape === 'lines' ? 'skeleton skeleton-line' : 'skeleton skeleton-card'} style={shape === 'grid' ? style : undefined} />
          ))
        )
      ) : null}
    </div>
  );
}
