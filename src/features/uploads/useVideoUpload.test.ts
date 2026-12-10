import { describe, expect, it } from 'vitest';
import { sizeText } from './useVideoUpload.ts';

describe('sizeText', () => {
  it.each([
    [0, '0 bytes'],
    [1, '1 byte'],
    [110, '110 bytes'],
    [1023, '1023 bytes'],
    [1024, '1 KB'],
    [141312, '138 KB'],
    [1048575, '1 MB'],
    [1048576, '1 MB'],
    [5 * 1024 ** 2, '5 MB'],
    [1024 ** 3, '1.0 GB'],
    [39 * 1024 ** 3, '39.0 GB'],
  ])('shows %i bytes as %s', (bytes, expected) => {
    expect(sizeText(bytes)).toBe(expected);
  });
});