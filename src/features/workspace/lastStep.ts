import type { Step } from '@/features/jobs/paths.ts';
import { STEPS } from '@/features/jobs/paths.ts';

const key = (jobId: string) => `cvf.lastStep.${jobId}`;

/** The step of a job last in view in this browser, so opening the job again carries on from there. */
export function readLastStep(jobId: string): Step | null {
  try {
    const value = window.localStorage.getItem(key(jobId));
    return STEPS.find((step) => step === value) ?? null;
  } catch {
    return null;
  }
}

export function writeLastStep(jobId: string, step: Step): void {
  try {
    window.localStorage.setItem(key(jobId), step);
  } catch {
    /* not remembered */
  }
}
