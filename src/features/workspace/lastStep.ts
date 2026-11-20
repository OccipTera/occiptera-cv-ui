import type { Step } from '@/features/jobs/paths.ts';
import { STEPS } from '@/features/jobs/paths.ts';

const key = (jobId: string) => `cvf.lastStep.${jobId}`;

/** The page of a job last in view in this browser, so opening the job again carries on from there. */
export function readLastStep(jobId: string): Step | null {
  try {
    const value = window.localStorage.getItem(key(jobId));
    return STEPS.find((step) => step === value) ?? null;
  } catch {
    return null;
  }
}

export function writeLastStep(jobId: string, place: Step): void {
  try {
    window.localStorage.setItem(key(jobId), place);
  } catch {
    /* not remembered */
  }
}
