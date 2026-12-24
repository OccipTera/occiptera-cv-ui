/** The one place a job gets its display name (the old client had four versions of this). */
export function jobDisplayName(job: { jobId: string; name?: string | null; videoFile?: string | null }): string {
  const named = job.name?.trim();
  if (named) return named;
  const file = job.videoFile?.trim();
  if (!file) return `Job ${job.jobId}`;
  const base = file.split(/[\\/]/).pop() ?? file;
  return base.replace(/\.[^.]+$/, '') || `Job ${job.jobId}`;
}

/** "Just now", "5 min ago", "3 h ago", "2 d ago", then a date. */
export function relativeTime(iso: string | null | undefined, now: number = Date.now()): string {
  if (!iso) return '';
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return '';
  const seconds = Math.max(0, Math.round((now - then) / 1000));
  if (seconds < 45) return 'Just now';
  if (seconds < 3600) return `${Math.round(seconds / 60)} min ago`;
  if (seconds < 86_400) return `${Math.round(seconds / 3600)} h ago`;
  if (seconds < 7 * 86_400) return `${Math.round(seconds / 86_400)} d ago`;
  return new Date(then).toLocaleDateString();
}

export function formatEta(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return '';
  if (seconds < 60) return `${Math.max(1, Math.round(seconds))} s left`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min left`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min left`;
}

/** "Job 1002" for numeric ids, the id itself otherwise: only where no name is known. */
export const jobLabel = (jobId: string): string => (/^\d+$/.test(jobId) ? `Job ${jobId}` : jobId);

/** A class colour when it is a plain hex value (it ends up in a style), else null. */
export function hexColor(value: string | undefined | null): string | null {
  return value && /^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(value) ? value : null;
}
