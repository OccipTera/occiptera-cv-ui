import { useEffect, useState } from 'react';

/**
 * Opening a job shows the OccipTera loader for at least this long, however fast the data is, and then for as long as the data takes.
 * The unit tests and the browser checks turn it off (0) so they do not wait.
 */
function minimumMs(): number {
  if (import.meta.env.MODE === 'test') return 0;
  try {
    const set = window.localStorage.getItem('cvf.loaderMs');
    if (set !== null && Number.isFinite(Number(set))) return Math.max(0, Number(set));
  } catch {
    /* use the default */
  }
  return 3000;
}

const openedAt = new Map<string, number>();

/** Called when a job starts opening (its route loader runs): the loader's time counts from here. */
export function markJobOpening(jobId: string): void {
  openedAt.set(jobId, Date.now());
}

/** How much of the loader time is left for this job, counted from when it started opening. */
function timeLeft(jobId: string): number {
  const start = openedAt.get(jobId);
  return start === undefined ? 0 : Math.max(0, minimumMs() - (Date.now() - start));
}

/**
 * True while the loader must still be shown for this job. Use it in a component that is remounted for each job (give it `key={jobId}`):
 * the time is counted when the component mounts, from when the job started opening.
 */
export function useLoaderHold(jobId: string): boolean {
  const [holding, setHolding] = useState(() => timeLeft(jobId) > 0);
  useEffect(() => {
    const left = timeLeft(jobId);
    if (left <= 0) return undefined;
    const id = window.setTimeout(() => setHolding(false), left);
    return () => window.clearTimeout(id);
  }, [jobId]);
  return holding;
}
