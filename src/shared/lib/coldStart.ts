import { useEffect, useState } from 'react';

/** After this long without a worker picking the run up, say why it may take a while. */
export const COLD_START_AFTER_MS = 30_000;

/**
 * A line of reassurance for a run that is still waiting for a worker. A GPU worker that has been idle is started on demand,
 * which takes a few minutes; without this the page looks hung. Returns null while it is too soon to say anything.
 */
export function waitingHint(options: { waiting: boolean; since: string | null | undefined; nowMs: number; place?: number | null }): string | null {
  if (!options.waiting) return null;
  const since = Date.parse(options.since ?? '');
  if (!Number.isFinite(since) || options.nowMs - since < COLD_START_AFTER_MS) return null;
  if (options.place && options.place > 1) return 'Other runs are ahead of yours; this one starts when a worker is free. You can leave this page.';
  return 'Starting a GPU worker from idle can take a few minutes. You can leave this page; the run continues.';
}

/** The current time, refreshed every few seconds while `active` (so a hint can appear without any other change). */
export function useNow(active: boolean, everyMs = 5000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), everyMs);
    return () => window.clearInterval(timer);
  }, [active, everyMs]);
  return now;
}
