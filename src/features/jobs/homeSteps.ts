import type { Step } from './paths.ts';

/** The three steps a job card shows, in the order the mock draws them. */
export type HomeStepName = Extract<Step, 'annotate' | 'track' | 'review'>;

/** Where a step stands on a card: finished, the one to do now, or not yet. */
export type HomeStepState = 'done' | 'next' | 'todo';

export interface HomeStepView {
  name: HomeStepName;
  label: string;
  state: HomeStepState;
}

export type HomeStepEntry = '/jobs/$jobId/annotate' | '/jobs/$jobId/track' | '/jobs/$jobId/review' | '/jobs/$jobId/publish';

export interface HomeStepPlan {
  steps: HomeStepView[];
  /** The button for the next step: its label and the job page it opens. Null when every step is done. */
  next: { label: string; to: HomeStepEntry } | null;
}

const ORDER: readonly HomeStepName[] = ['annotate', 'track', 'review'];

const LABELS: Record<HomeStepName, string> = { annotate: 'Annotate', track: 'Track', review: 'Review' };

const ENTRIES: Record<HomeStepName, HomeStepEntry> = {
  annotate: '/jobs/$jobId/annotate',
  track: '/jobs/$jobId/track',
  review: '/jobs/$jobId/review',
};

const BUTTONS: Record<HomeStepName, string> = { annotate: 'Start annotating', track: 'View tracking', review: 'Continue review' };

/** Which of the API's `step` words mean the next step is Annotate, Track or Review; `published` means all three are done. */
const NEXT_OF: Record<string, HomeStepName | 'publish' | 'done'> = {
  needs_video: 'annotate',
  needs_boxes: 'annotate',
  ready_to_track: 'track',
  tracking: 'track',
  to_review: 'review',
  ready_to_publish: 'publish',
  published: 'done',
};

/**
 * The three steps of a job card, from the API's `step`, and the button for the next one. Null when the card carries no step (or a
 * word the app does not know): such a card shows its status and opens the job, and guesses nothing.
 */
export function homeStepPlan(step: string | null | undefined): HomeStepPlan | null {
  if (step == null) return null;
  const next = NEXT_OF[step];
  if (next === undefined) return null;
  // Publish is not a step of the strip: a job ready to publish has all three done, and its button publishes.
  const at = next === 'done' || next === 'publish' ? ORDER.length : ORDER.indexOf(next);
  const steps: HomeStepView[] = ORDER.map((name, index) => ({
    name,
    label: LABELS[name],
    state: index < at ? 'done' : index === at ? 'next' : 'todo',
  }));
  if (next === 'done') return { steps, next: null };
  if (next === 'publish') return { steps, next: { label: 'Publish dataset', to: '/jobs/$jobId/publish' } };
  return { steps, next: { label: BUTTONS[next], to: ENTRIES[next] } };
}