export type Step = 'annotate' | 'track' | 'fix' | 'review' | 'train';

export const STEPS: readonly Step[] = ['annotate', 'track', 'fix', 'review', 'train'];

export const STEP_LABELS: Record<Step, string> = {
  annotate: 'Annotate',
  track: 'Track',
  fix: 'Fix',
  review: 'Review',
  train: 'Train',
};
