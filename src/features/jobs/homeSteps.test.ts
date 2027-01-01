import { describe, expect, it } from 'vitest';
import { homeStepPlan } from './homeSteps.ts';

/** The three step names in the order the card draws them. */
const names = (plan: ReturnType<typeof homeStepPlan>) => plan?.steps.map((step) => step.name);
const states = (plan: ReturnType<typeof homeStepPlan>) => plan?.steps.map((step) => step.state);

describe('the steps of a job card', () => {
  it('puts Annotate next for a job that needs a video or boxes', () => {
    for (const step of ['needs_video', 'needs_boxes']) {
      const plan = homeStepPlan(step);
      expect(names(plan)).toEqual(['annotate', 'track', 'review']);
      expect(states(plan)).toEqual(['next', 'todo', 'todo']);
      expect(plan?.next).toEqual({ label: 'Start annotating', to: '/jobs/$jobId/annotate' });
    }
  });

  it('puts Track next for a job ready to track or tracking', () => {
    for (const step of ['ready_to_track', 'tracking']) {
      const plan = homeStepPlan(step);
      expect(states(plan)).toEqual(['done', 'next', 'todo']);
      expect(plan?.next).toEqual({ label: 'View tracking', to: '/jobs/$jobId/track' });
    }
  });

  it('puts Review next for a job to review or ready to publish', () => {
    for (const step of ['to_review']) {
      const plan = homeStepPlan(step);
      expect(states(plan)).toEqual(['done', 'done', 'next']);
      expect(plan?.next).toEqual({ label: 'Continue review', to: '/jobs/$jobId/review' });
    }
  });

  it('marks all three steps done and offers Publish dataset for a job ready to publish', () => {
    const plan = homeStepPlan('ready_to_publish');
    expect(states(plan)).toEqual(['done', 'done', 'done']);
    expect(plan?.next).toEqual({ label: 'Publish dataset', to: '/jobs/$jobId/publish' });
  });

  it('marks every step done, with no button, for a published job', () => {
    const plan = homeStepPlan('published');
    expect(states(plan)).toEqual(['done', 'done', 'done']);
    expect(plan?.next).toBeNull();
  });

  it('guesses nothing for a card with no step, null, or a word it does not know', () => {
    for (const step of [null, undefined, '', 'teleporting']) {
      expect(homeStepPlan(step)).toBeNull();
    }
  });

  it('labels every step with its name', () => {
    expect(homeStepPlan('tracking')?.steps.map((step) => step.label)).toEqual(['Annotate', 'Track', 'Review']);
  });
});