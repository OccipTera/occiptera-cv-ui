import { beforeEach, describe, expect, it } from 'vitest';
import { readLastStep, writeLastStep } from '@/features/workspace/lastStep.ts';
import { liveLabel, shownPercent } from './model.ts';

describe('shownPercent', () => {
  it('never reaches 100 while the work is still running', () => {
    expect(shownPercent(100, false)).toBe(99);
    expect(shownPercent(42, false)).toBe(42);
    expect(shownPercent(-5, false)).toBe(0);
  });

  it('shows 100 once it has finished', () => {
    expect(shownPercent(100, true)).toBe(100);
  });

  it('labels a tracking stage that has reached its end as 99%, not 100%', () => {
    expect(liveLabel({ percent: 100, stage: 'tracking' })).toBe('Tracking 99%');
  });
});

describe('the last step of a job', () => {
  beforeEach(() => window.localStorage.clear());

  it('is remembered per job and ignores unknown values', () => {
    expect(readLastStep('1001')).toBeNull();
    writeLastStep('1001', 'review');
    expect(readLastStep('1001')).toBe('review');
    expect(readLastStep('1002')).toBeNull();
    window.localStorage.setItem('cvf.lastStep.1003', 'nonsense');
    expect(readLastStep('1003')).toBeNull();
  });

  it('remembers the Publish step, and rejects a value that is not a step (the old Dataset step among them)', () => {
    writeLastStep('1001', 'publish');
    expect(readLastStep('1001')).toBe('publish');
    window.localStorage.setItem('cvf.lastStep.1001', 'dataset');
    expect(readLastStep('1001')).toBeNull();
    window.localStorage.setItem('cvf.lastStep.1001', 'option/../x');
    expect(readLastStep('1001')).toBeNull();
    window.localStorage.setItem('cvf.lastStep.1001', 'fix');
    expect(readLastStep('1001')).toBeNull();
  });
});
