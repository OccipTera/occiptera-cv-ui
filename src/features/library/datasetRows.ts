import type { components } from '@/shared/api/schema';
import { formatBytes } from '@/features/dataset/datasetQueries.ts';
import type { HomeRun } from '@/features/jobs/homeRuns.ts';
import { hexColor } from '@/shared/lib/format.ts';

type Dataset = components['schemas']['DatasetView'];
type Health = components['schemas']['DatasetHealthSummary'];
type VersionImage = components['schemas']['VersionImage'];

/** The fallback colours for classes the job has no colour of its own, in the order the bars take them. */
export const MIX_COLORS = ['var(--accent)', 'var(--brand-orange)', 'var(--amber)', '#e2557a', '#4f8ef7', '#8bc34a'];

/** The health of a dataset in words: the warning count, "Passed", or "Not checked". Words always, never colour alone. */
export function healthWords(health: Health | null | undefined): { tone: 'warn' | 'ok' | 'muted'; text: string } {
  if (health == null) return { tone: 'muted', text: 'Not checked' };
  const warnings = health.warnings ?? 0;
  if (warnings > 0) return { tone: 'warn', text: `${warnings} warning${warnings === 1 ? '' : 's'}` };
  return { tone: 'ok', text: 'Passed' };
}

/** The muted line under a dataset's name: its newest version and where it came from. */
export function fromLine(dataset: Dataset): string {
  const version = dataset.newestVersion?.name ?? 'v1';
  if (dataset.jobDeleted) return `${version}, job deleted`;
  const job = dataset.jobName?.trim() || dataset.sourceVideo || dataset.sourceJobIds[0] || '';
  return job ? `${version}, from ${job}` : version;
}

/** Why there are no pictures to show: the source job is gone, or none were ever published. */
export function noPicturesReason(dataset: Dataset): string {
  return dataset.jobDeleted ? 'The source job was deleted' : 'No pictures yet';
}

/** The line under the name in the preview: how many images and classes, and the size. */
export function factLine(dataset: Dataset): string {
  const classes = Object.keys(dataset.classCounts ?? {}).length;
  const size = typeof dataset.sizeBytes === 'number' ? formatBytes(dataset.sizeBytes) : '—';
  return `${dataset.frameCount} images, ${classes} class${classes === 1 ? '' : 'es'}, ${size}`;
}

/** The classes of a dataset as rows, largest first, each with the colour its bar wears. */
export function classRows(dataset: Dataset): { name: string; count: number; color: string }[] {
  const counts = Object.entries(dataset.classCounts ?? {}).sort((a, b) => b[1] - a[1]);
  return counts.map(([name, count], index) => ({ name, count, color: hexColor(dataset.classColors?.[name]) ?? MIX_COLORS[index % MIX_COLORS.length]! }));
}

/** The four pictures the preview shows, as the list carries them. */
export function samplePictures(dataset: Dataset): VersionImage[] {
  return (dataset.samples ?? []).slice(0, 4);
}

/** The colour of a class's boxes on a picture: the job's own when it is a plain hex, else the fallback palette. */
export function boxColor(className: string | null | undefined, classId: number, colors?: Record<string, string> | null): string {
  return (className != null ? hexColor(colors?.[className]) : null) ?? MIX_COLORS[classId % MIX_COLORS.length]!;
}

/** The right-hand words of a latest-run row: its score when it has one, its progress while it runs, its status otherwise. */
export function runRightText(run: HomeRun): string {
  if (run.score != null && run.scoreName) return `${run.scoreName} ${run.score.toFixed(2)}`;
  if (!run.ended) return `${Math.min(100, Math.max(0, Math.round(run.percent)))}%`;
  const state = run.state.toUpperCase();
  if (state === 'FAILED') return 'Failed';
  if (state === 'CANCELLED') return 'Stopped';
  return 'Completed';
}

/** The version the preview's Train and Export links need: its id when there is one, and the reason when there is none or it is not ready. */
export function trainTarget(dataset: Dataset): { versionId: string | null; reason: string } {
  const version = dataset.newestVersion;
  if (!version) return { versionId: null, reason: 'There is no version yet.' };
  if (version.state !== 'ready') return { versionId: version.versionId, reason: `The newest version is ${version.state}.` };
  return { versionId: version.versionId, reason: '' };
}