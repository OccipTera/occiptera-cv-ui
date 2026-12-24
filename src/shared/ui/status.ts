/** The status vocabulary (design contract section 6). A card or row shows exactly one of these. */
export type StatusKey = 'draft' | 'queued' | 'running' | 'needs-you' | 'ready' | 'published' | 'failed' | 'stopped';

interface JobStatusInput {
  /** The job's status word from the server (DRAFT, QUEUED, TRACKING, COMPLETED, FAILED, CANCELLED…). */
  status: string;
  draft?: boolean;
  /** Progress of the run in progress, 0 to 100. */
  percent?: number;
  /** What the run is doing: queued, quality, training, exporting… (the job-updates stage). */
  stage?: string | null | undefined;
  /** Flagged frames still waiting for a decision. */
  flagged?: number;
  /** The video upload did not finish. */
  uploadIncomplete?: boolean;
  /** An upload running in this tab for the job: sending bytes, or having them all and waiting for the check. */
  upload?: { phase: 'uploading' | 'verifying'; percent: number };
  /** How many versions the job has published. */
  publishedVersions?: number;
}

interface Status {
  key: StatusKey;
  label: string;
}

const ACTIVE = new Set(['INITIALIZING', 'PROMPTING', 'TRACKING', 'QUALITY_CHECK', 'EXPORTING']);

/** Never 100 until the run has really finished: the last steps (saving, the quality check) run after the counter ends. */
function shown(percent: number | undefined): string {
  const clamped = Math.max(0, Math.min(99, Math.round(percent ?? 0)));
  return clamped > 0 ? ` ${clamped}%` : '';
}

/** The one status for a job: running or failed work first, then what blocks the next step, then how far it got. */
export function statusOf(job: JobStatusInput): Status {
  const status = job.status.toUpperCase();
  if (status === 'FAILED') return { key: 'failed', label: 'Failed' };
  if (status === 'CANCELLED') return { key: 'stopped', label: 'Stopped' };
  if ((status === 'QUEUED' && !job.draft) || job.stage === 'queued') return { key: 'queued', label: 'Queued' };
  if (ACTIVE.has(status)) {
    const verb = status === 'QUALITY_CHECK' || job.stage === 'quality' ? 'Quality check' : status === 'EXPORTING' ? 'Exporting' : job.stage === 'training' ? 'Training' : 'Tracking';
    return { key: 'running', label: `${verb}${shown(job.percent)}` };
  }
  if (job.upload) {
    if (job.upload.phase === 'verifying') return { key: 'running', label: 'Checking video' };
    const percent = Math.max(0, Math.min(99, Math.round(job.upload.percent)));
    return { key: 'running', label: percent > 0 ? `Uploading ${percent}%` : 'Uploading' };
  }
  if (job.uploadIncomplete) return { key: 'needs-you', label: 'Upload not finished' };
  if ((job.flagged ?? 0) > 0) return { key: 'needs-you', label: `${job.flagged} to review` };
  if ((job.publishedVersions ?? 0) > 0) return { key: 'published', label: `Published v${job.publishedVersions}` };
  if (status === 'COMPLETED') return { key: 'ready', label: 'Ready' };
  return { key: 'draft', label: 'Draft' };
}
