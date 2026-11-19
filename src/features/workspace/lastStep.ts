import type { Step } from '@/features/jobs/paths.ts';
import { STEPS } from '@/features/jobs/paths.ts';

const key = (jobId: string) => `cvf.lastStep.${jobId}`;

/** A page of a job: one of the five steps, the Use dataset hub, or one Use dataset path (`option/<pathId>`). */
export type LastPlace = Step | 'dataset' | `option/${string}`;

/** The page of a job last in view in this browser, so opening the job again carries on from there. */
export function readLastStep(jobId: string): LastPlace | null {
  try {
    const value = window.localStorage.getItem(key(jobId));
    if (!value) return null;
    if (value === 'dataset' || /^option\/[\w-]+$/.test(value)) return value as LastPlace;
    return STEPS.find((step) => step === value) ?? null;
  } catch {
    return null;
  }
}

export function writeLastStep(jobId: string, place: LastPlace): void {
  try {
    window.localStorage.setItem(key(jobId), place);
  } catch {
    /* not remembered */
  }
}
