export type Step = 'annotate' | 'track' | 'review' | 'publish' | 'dataset';

export const STEPS: readonly Step[] = ['annotate', 'track', 'review', 'publish', 'dataset'];

export const STEP_LABELS: Record<Step, string> = {
  annotate: 'Annotate',
  track: 'Track',
  review: 'Review',
  publish: 'Publish',
  dataset: 'Dataset',
};
