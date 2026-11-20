import { isUnlocked, stateOf, type Workflow } from './workflow.ts';
import type { Step } from '@/features/jobs/paths.ts';

/** A place in the job's pages: one of the four steps, or a page that belongs to one (Fix is part of Review). */
export type Place = Step | 'fix';

interface DisplayStep {
  step: Step;
  label: string;
  /** Where clicking the step goes. */
  entry: '/jobs/$jobId/annotate' | '/jobs/$jobId/track' | '/jobs/$jobId/review' | '/jobs/$jobId/publish';
  /** The pages that belong to this step (so it lights up on any of them). */
  places: readonly Place[];
  /** The short count shown after the label, from the server's workflow. */
  count: (workflow: Workflow) => string | null;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The four steps people see: Annotate, Track, Review, Publish. A job ends at Publish; published data lives on the Datasets page. */
export const DISPLAY_STEPS: readonly DisplayStep[] = [
  { step: 'annotate', label: 'Annotate', entry: '/jobs/$jobId/annotate', places: ['annotate'], count: (w) => (w.objectsTotal > 0 ? plural(w.objectsTotal, 'object', 'objects') : null) },
  { step: 'track', label: 'Track', entry: '/jobs/$jobId/track', places: ['track'], count: (w) => (w.objectsToTrack > 0 ? `${w.objectsToTrack} to track` : null) },
  { step: 'review', label: 'Review', entry: '/jobs/$jobId/review', places: ['review', 'fix'], count: (w) => (w.flaggedPending > 0 ? `${w.flaggedPending} flagged` : null) },
  { step: 'publish', label: 'Publish', entry: '/jobs/$jobId/publish', places: ['publish'], count: (w) => (w.publishBlockers.length > 0 ? plural(w.publishBlockers.length, 'thing left', 'things left') : w.versions > 0 ? plural(w.versions, 'version', 'versions') : null) },
];

interface DisplayState {
  active: boolean;
  completed: boolean;
  locked: boolean;
  attention: boolean;
}

/** How one step looks right now, from the server's workflow and the page in view. */
export function displayState(step: DisplayStep, workflow: Workflow, place: Place | null): DisplayState {
  const active = place !== null && step.places.includes(place);
  const locked = !isUnlocked(workflow, step.step);
  const completed = !active && !locked && stateOf(workflow, step.step) === 'done';
  const attention = !locked && !active && stateOf(workflow, step.step) === 'attention';
  return { active, completed, locked, attention };
}
