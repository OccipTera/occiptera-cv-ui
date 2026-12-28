import { describe, expect, it } from 'vitest';
import { activityLabel, activityText } from './activity.ts';

describe('activity labels', () => {
  it('names a try-out "Trying a model"', () => {
    expect(activityLabel('prediction')).toBe('Trying a model');
  });

  it('reads a running try-out as "Trying a model 42%", and a waiting one as "Trying a model: waiting"', () => {
    expect(activityText({ kind: 'prediction', state: 'RUNNING', percent: 42 })).toBe('Trying a model 42%');
    expect(activityText({ kind: 'prediction', state: 'QUEUED', percent: 0 })).toBe('Trying a model: waiting');
  });
});
