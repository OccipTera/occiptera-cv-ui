import { useEffect, useState } from 'react';

/** How long a page may take before the logo shows: a fast load never flashes it. */
export const LOADER_DELAY_MS = 3000;

/**
 * The animated OccipTera logo that covers the page area while a job is loading. It waits `delayMs` before it appears, so a quick load
 * shows nothing. It sits over the scrolling area only, so the top bar, the side rail and the step strip stay usable. With `overlay` it
 * covers the page it is placed in.
 */
export function PageLoader({ overlay = false, label = 'Loading job', delayMs = LOADER_DELAY_MS }: { overlay?: boolean; label?: string; delayMs?: number }) {
  const [shown, setShown] = useState(delayMs <= 0);
  useEffect(() => {
    if (delayMs <= 0) return undefined;
    const id = window.setTimeout(() => setShown(true), delayMs);
    return () => window.clearTimeout(id);
  }, [delayMs]);

  const loader = shown ? (
    <div className="page-loader" role="status" aria-label={label}>
      <img className="page-loader-logo" src="/occiptera_loader.svg" alt="" draggable={false} />
    </div>
  ) : null;
  return overlay ? loader : <div className="view-slot">{loader}</div>;
}
