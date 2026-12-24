/**
 * The overfitting check for a chart whose contract declaration says `overfitting: true`: the training
 * and validation series of one quantity, paired by epoch. When the validation series rose over the
 * last five or more epochs while the training series fell, the model is memorising the training
 * frames: the epoch range of that rise becomes the chart's highlighted band, and the sentence below
 * names it.
 */

/** The epochs of the trailing rise, or undefined when the validation series did not rise over 5+ epochs. */
export function overfittingRange(epochs: number[], train: (number | null)[], val: (number | null)[]): [number, number] | undefined {
  // The points where both series have a number, in epoch order.
  const both = epochs
    .map((epoch, i) => ({ epoch, train: train[i], val: val[i] }))
    .filter((p): p is { epoch: number; train: number; val: number } => p.train != null && p.val != null);
  // How many epochs at the end the validation series rose while the training series fell.
  let rise = 0;
  for (let i = both.length - 1; i > 0; i -= 1) {
    if (both[i]!.val > both[i - 1]!.val && both[i]!.train < both[i - 1]!.train) rise += 1;
    else break;
  }
  if (rise < 5) return undefined;
  // The first epoch of the rise through the last one: the band the mock shades.
  return [both[both.length - rise]!.epoch, both[both.length - 1]!.epoch];
}

/** The warning sentence, with the number of epochs the validation loss rose over. */
export function overfittingSentence(rise: number): string {
  return `Validation loss has risen for the last ${rise} epochs while training loss kept falling: the model is starting to memorise the training frames. A smaller Epochs value or more augmentation may help.`;
}
