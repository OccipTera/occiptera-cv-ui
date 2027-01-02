import { describe, expect, it } from 'vitest';
import { ApiError } from '@/shared/api/problem.ts';
import { createQueryClient } from './queryClient.ts';

describe('retrying a read', () => {
  const defaults = () => createQueryClient().getDefaultOptions().queries!;
  const busy = (retryAfterMs?: number) => new ApiError({ status: 503, code: 'images.building', ...(retryAfterMs !== undefined ? { retryAfterMs } : {}) });

  it('retries a 503 twice and a 404 never', () => {
    const retry = defaults().retry as (count: number, error: unknown) => boolean;
    expect(retry(0, busy(2000))).toBe(true);
    expect(retry(1, busy(2000))).toBe(true);
    expect(retry(2, busy(2000))).toBe(false);
    expect(retry(0, new ApiError({ status: 404, code: 'x' }))).toBe(false);
  });

  it('waits the Retry-After of a 503, at most 30 seconds, else backs off', () => {
    const delay = defaults().retryDelay as (count: number, error: unknown) => number;
    expect(delay(0, busy(2000))).toBe(2000);
    expect(delay(0, busy(120_000))).toBe(30_000);
    expect(delay(1, busy())).toBe(2000);
    expect(delay(0, new Error('network'))).toBe(1000);
  });
});
