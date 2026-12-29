import { describe, expect, it } from 'vitest';
import { ordinal } from './ordinal.ts';

describe('ordinal', () => {
  it('names the count the way the notes under a video say it', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd']);
  });

  it('keeps the teens on "th" and the rest on their own rule', () => {
    expect([10, 13, 14, 23, 31, 101, 111, 112, 113].map(ordinal)).toEqual(['10th', '13th', '14th', '23rd', '31st', '101st', '111th', '112th', '113th']);
  });
});