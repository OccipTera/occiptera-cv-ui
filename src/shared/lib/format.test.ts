import { describe, expect, it } from 'vitest';
import { formatDuration } from './format.ts';

describe('formatDuration', () => {
  it('shows seconds under a minute, and minutes with padded seconds above it', () => {
    expect(formatDuration(0)).toBe('0 s');
    expect(formatDuration(42)).toBe('42 s');
    expect(formatDuration(185)).toBe('3 min 05 s');
    expect(formatDuration(760)).toBe('12 min 40 s');
  });

  it('shows hours and minutes once an hour has passed', () => {
    expect(formatDuration(3600)).toBe('1 h 0 min');
    expect(formatDuration(5_400)).toBe('1 h 30 min');
  });

  it('never shows a negative time', () => {
    expect(formatDuration(-5)).toBe('0 s');
  });
});