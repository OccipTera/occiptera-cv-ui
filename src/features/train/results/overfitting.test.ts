import { describe, expect, it } from 'vitest';
import { overfittingRange, overfittingSentence } from './overfitting.ts';

const epochs = Array.from({ length: 25 }, (_, i) => i + 1);
const falling = epochs.map((e) => 1 / e);

describe('the overfitting check', () => {
  it('finds the epochs where the validation loss rose while the training loss fell', () => {
    // The validation loss bottoms out at epoch 17 and rises over the last 8 while training keeps falling.
    const val = epochs.map((e) => (e <= 17 ? 1 / e : 0.0588 + 0.021 * (e - 17)));
    expect(overfittingRange(epochs, falling, val)).toEqual([18, 25]);
  });

  it('says nothing when the validation loss keeps falling', () => {
    expect(overfittingRange(epochs, falling, falling)).toBeUndefined();
  });

  it('says nothing when the validation loss rose over fewer than five epochs', () => {
    const val = epochs.map((e) => (e <= 21 ? 1 / e : 0.0476 + 0.02 * (e - 21)));
    expect(overfittingRange(epochs, falling, val)).toBeUndefined();
  });

  it('names the number of epochs the validation loss rose over', () => {
    expect(overfittingSentence(8)).toBe(
      'Validation loss has risen for the last 8 epochs while training loss kept falling: the model is starting to memorise the training frames. A smaller Epochs value or more augmentation may help.',
    );
  });
});
