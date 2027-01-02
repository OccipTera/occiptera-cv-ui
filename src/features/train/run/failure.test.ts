import { describe, expect, it } from 'vitest';
import { failureAdvice } from './failure.ts';

describe('failureAdvice', () => {
  it('suggests a smaller batch or image size for a GPU out of memory', () => {
    expect(failureAdvice('torch.OutOfMemoryError: CUDA out of memory. Tried to allocate 512.00 MiB.')).toBe('Reduce the batch size or image size and retry.');
  });

  it('suggests fewer epochs or a smaller image size for a timeout', () => {
    expect(failureAdvice('Training timed out after 3600 s')).toBe('Retry with fewer epochs or a smaller image size.');
  });

  it('suggests updating the connector for an unsupported task type', () => {
    expect(failureAdvice('ValueError: unsupported yolo task type "obb"')).toBe('Update the connector, or try again once the update is out.');
  });

  it('ignores case, as the core matches its needles lower-cased', () => {
    expect(failureAdvice('CUDA OUT OF MEMORY')).toBe('Reduce the batch size or image size and retry.');
  });

  it('offers nothing for the generic message or any other text', () => {
    expect(failureAdvice('Training failed. Please retry; contact support if it persists.')).toBeNull();
    expect(failureAdvice('The job failed unexpectedly')).toBeNull();
    expect(failureAdvice('')).toBeNull();
    expect(failureAdvice(null)).toBeNull();
    expect(failureAdvice(undefined)).toBeNull();
  });
});
