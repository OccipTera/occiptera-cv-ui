import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { COLD_START_AFTER_MS, useNow, waitingHint } from './coldStart.ts';

const since = '2026-11-14T10:00:00.000Z';
const at = (ms: number) => Date.parse(since) + ms;

describe('the waiting-for-a-worker hint', () => {
  it('says nothing at first, then explains the cold start', () => {
    expect(waitingHint({ waiting: true, since, nowMs: at(5_000) })).toBeNull();
    expect(waitingHint({ waiting: true, since, nowMs: at(COLD_START_AFTER_MS - 1) })).toBeNull();
    expect(waitingHint({ waiting: true, since, nowMs: at(COLD_START_AFTER_MS) })).toMatch(/GPU worker from idle can take a few minutes/);
  });

  it('says something else when other runs are queued ahead', () => {
    expect(waitingHint({ waiting: true, since, nowMs: at(60_000), place: 3 })).toMatch(/Other runs are ahead/);
    expect(waitingHint({ waiting: true, since, nowMs: at(60_000), place: 1 })).toMatch(/from idle/);
  });

  it('says nothing for a run that is not waiting, or whose start time is unknown', () => {
    expect(waitingHint({ waiting: false, since, nowMs: at(600_000) })).toBeNull();
    expect(waitingHint({ waiting: true, since: null, nowMs: at(600_000) })).toBeNull();
    expect(waitingHint({ waiting: true, since: 'not a date', nowMs: at(600_000) })).toBeNull();
  });
});

describe('useNow', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('ticks while active and stops when not', () => {
    vi.setSystemTime(new Date(since));
    const { result, rerender } = renderHook(({ active }) => useNow(active, 1000), { initialProps: { active: true } });
    const first = result.current;
    act(() => void vi.advanceTimersByTime(3000));
    expect(result.current).toBeGreaterThanOrEqual(first + 3000);
    rerender({ active: false });
    const stopped = result.current;
    act(() => void vi.advanceTimersByTime(10_000));
    expect(result.current).toBe(stopped);
  });
});
