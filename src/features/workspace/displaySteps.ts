import { isUnlocked, stateOf, type Workflow } from './workflow.ts';
import type { Step } from '@/features/jobs/paths.ts';

/** A place in the job's pages: one of the five server steps, or the Use dataset hub and its option pages. */
export type Place = Step | 'dataset' | 'option';

export interface DisplayStep {
  label: string;
  /** Where clicking the step goes. */
  entry: '/jobs/$jobId/annotate' | '/jobs/$jobId/track' | '/jobs/$jobId/review' | '/jobs/$jobId/dataset';
  /** The pages that belong to this step (so it lights up on any of them). */
  places: readonly Place[];
  /** The server steps whose state decides whether this step is done, open or locked. */
  steps: readonly Step[];
  /** The last step opens a set of paths (train, export, ...) instead of one page. */
  fork?: boolean;
}

/** The four steps people see, as in the first client: Annotate, Track & fix, Review, Use dataset. */
export const DISPLAY_STEPS: readonly DisplayStep[] = [
  { label: 'Annotate', entry: '/jobs/$jobId/annotate', places: ['annotate'], steps: ['annotate'] },
  { label: 'Track & fix', entry: '/jobs/$jobId/track', places: ['track', 'fix'], steps: ['track', 'fix'] },
  { label: 'Review', entry: '/jobs/$jobId/review', places: ['review'], steps: ['review'] },
  { label: 'Use dataset', entry: '/jobs/$jobId/dataset', places: ['dataset', 'train', 'option'], steps: ['train'], fork: true },
];

export interface DisplayState {
  active: boolean;
  completed: boolean;
  locked: boolean;
  attention: boolean;
}

/** How one display step looks right now, from the server's workflow and the page in view. */
export function displayState(step: DisplayStep, workflow: Workflow, place: Place | null): DisplayState {
  const active = place !== null && step.places.includes(place);
  const locked = !isUnlocked(workflow, step.steps[0]!);
  const completed = !active && !locked && step.steps.every((s) => stateOf(workflow, s) === 'done');
  const attention = !locked && !active && step.steps.some((s) => stateOf(workflow, s) === 'attention');
  return { active, completed, locked, attention };
}
