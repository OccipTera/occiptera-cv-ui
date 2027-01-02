import { relativeTime } from '@/shared/lib/format.ts';
import type { HealthReport } from './queries.ts';

/** "2 h ago", or "just now" in the middle of a sentence. */
export const ago = (iso: string | null | undefined) => relativeTime(iso).replace(/^Just now$/, 'just now');

/** "40 seconds ago" while a check has just begun (the shared helper says "Just now" under 45 s), then the usual words. */
export function startedAgo(iso: string, now: number = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (seconds < 5) return 'just now';
  if (seconds < 60) return `${seconds} seconds ago`;
  return relativeTime(iso, now);
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "4 warnings, 3 notes": the same words in the box and on the report. */
export function countsText(summary: HealthReport['summary']): string {
  return [summary.warnings > 0 ? plural(summary.warnings, 'warning', 'warnings') : '', summary.notes > 0 ? plural(summary.notes, 'note', 'notes') : ''].filter(Boolean).join(', ');
}

/** The reason a start was refused or failed, from the API's own sentence. */
export function CheckError({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p role="alert" className="hb-error">
      {error instanceof Error && error.message ? error.message : 'The check could not be started.'}
    </p>
  );
}
