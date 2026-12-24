import { describe, expect, it } from 'vitest';
import { lockedReason } from './displaySteps.ts';
import { parseWorkflow } from './workflow.ts';

/** A new job: nothing boxed yet, so Track and Review wait on the server. */
const fresh = parseWorkflow({ steps: { annotate: 'done', track: 'locked', review: 'locked', publish: 'locked' }, unlockedUpTo: 'annotate' });
/** A job with objects boxed: Track is open, Review still waits on the server. */
const boxed = parseWorkflow({ steps: { annotate: 'done', track: 'available', review: 'locked', publish: 'locked' }, unlockedUpTo: 'track' });

describe('lockedReason', () => {
  it('names what each locked step waits for, from the server workflow', () => {
    expect(lockedReason('track', fresh, false)).toBe('Box at least one object first.');
    expect(lockedReason('review', fresh, false)).toBe('Track the objects first.');
    expect(lockedReason('publish', fresh, false)).toBe('Finish the earlier steps first.');
  });

  it('has no reason for a step the server leaves open', () => {
    expect(lockedReason('track', boxed, false)).toBeNull();
  });

  it('never locks Annotate, not even by unsaved edits', () => {
    expect(lockedReason('annotate', fresh, true)).toBeNull();
    expect(lockedReason('annotate', parseWorkflow({ steps: { annotate: 'locked' } }), true)).toBeNull();
  });

  it('lets the server reason win over the unsaved-edits one', () => {
    expect(lockedReason('track', fresh, true)).toBe('Box at least one object first.');
    expect(lockedReason('review', fresh, true)).toBe('Track the objects first.');
  });

  it('blames unsaved edits on a later step the server leaves open', () => {
    expect(lockedReason('track', boxed, true)).toBe('Saving your changes first.');
  });
});
