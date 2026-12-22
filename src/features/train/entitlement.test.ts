import { describe, expect, it } from 'vitest';
import { effectiveTier } from './entitlement.ts';

describe('the effective tier of a model (#242)', () => {
  it('takes the stricter of the model\'s own tier and its family\'s tier', () => {
    expect(effectiveTier('free', 'free')).toBe('free');
    expect(effectiveTier('free', 'licensed')).toBe('licensed');
    expect(effectiveTier('licensed', 'free')).toBe('licensed');
    expect(effectiveTier('licensed', 'licensed')).toBe('licensed');
  });

  it('reads an absent tier as no tier, so a model without one is free', () => {
    expect(effectiveTier(undefined, undefined)).toBe('free');
    expect(effectiveTier(undefined, 'free')).toBe('free');
    expect(effectiveTier('free', undefined)).toBe('free');
    expect(effectiveTier(undefined, 'licensed')).toBe('licensed');
    expect(effectiveTier('licensed', undefined)).toBe('licensed');
  });
});