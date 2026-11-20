export type Step = 'annotate' | 'track' | 'review' | 'publish';

export const STEPS: readonly Step[] = ['annotate', 'track', 'review', 'publish'];

export const STEP_LABELS: Record<Step, string> = {
  annotate: 'Annotate',
  track: 'Track',
  review: 'Review',
  publish: 'Publish',
};
