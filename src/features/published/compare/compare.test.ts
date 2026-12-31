import { describe, expect, it } from 'vitest';
import contractFixture from '@/test/fixtures/training-contract.json';
import type { TrainingContract } from '@/features/train/contract.ts';
import { chartCards, letters, scoreRows, settingRows, taskOf, type CompareRun } from './compare.ts';

const contract = contractFixture as unknown as TrainingContract;

/** One comparison run: a detect-family run by default, with the fields a test cares about overridden. */
function makeRun(runId: string, over: Partial<CompareRun> = {}): CompareRun {
  return { runId, family: 'ultralytics.detect', modelId: 'yolo26n', settings: {}, bestEpoch: null, epochs: [], ...over };
}

/** Epoch points, numbered from 1, each a flat object of metric values. */
function points(values: Array<Record<string, number>>): CompareRun['epochs'] {
  return values.map((value, index) => ({ epoch: index + 1, ...value }));
}

/** The scores row with this label. */
function row(label: string, runs: CompareRun[]) {
  const found = scoreRows(contract, runs).find((candidate) => candidate.label === label);
  expect(found, `no scores row labelled ${label}`).toBeDefined();
  return found!;
}

/** The settings row with this label. */
function setting(label: string, runs: CompareRun[], modelNames: Record<string, string> = {}) {
  const found = settingRows(contract, runs, modelNames).find((candidate) => candidate.label === label);
  expect(found, `no settings row labelled ${label}`).toBeDefined();
  return found!;
}

describe('the letters', () => {
  it('runs A to E by position, oldest first', () => {
    expect(letters(5)).toEqual(['A', 'B', 'C', 'D', 'E']);
    expect(letters(2)).toEqual(['A', 'B']);
  });
});

describe('the task of an output', () => {
  it('reads the recorded task as text, and "" when none is recorded', () => {
    expect(taskOf({ task: 'detect' })).toBe('detect');
    expect(taskOf({ task: 42 })).toBe('42');
    expect(taskOf({})).toBe('');
    expect(taskOf(null)).toBe('');
    expect(taskOf(undefined)).toBe('');
  });
});

describe('the scores table', () => {
  it('marks every run tied at the top', () => {
    const runs = [makeRun('a', { epochs: points([{ map5095: 0.9 }]) }), makeRun('b', { epochs: points([{ map5095: 0.9 }]) }), makeRun('c', { epochs: points([{ map5095: 0.5 }]) })];
    const scores = row('mAP50-95', runs);
    expect(scores.cells.map((cell) => cell.text)).toEqual(['0.900', '0.900', '0.500']);
    expect(scores.cells.map((cell) => cell.best)).toEqual([true, true, false]);
  });

  it('marks nothing when every shown value is equal', () => {
    const runs = [makeRun('a', { epochs: points([{ map5095: 0.9 }]) }), makeRun('b', { epochs: points([{ map5095: 0.9 }]) }), makeRun('c', { epochs: points([{ map5095: 0.9 }]) })];
    expect(row('mAP50-95', runs).cells.map((cell) => cell.best)).toEqual([false, false, false]);
  });

  it('marks nothing when only one run has a value', () => {
    const runs = [makeRun('a', { epochs: points([{ map5095: 0.9 }]) }), makeRun('b', { epochs: points([{ precision: 0.5 }]) })];
    const scores = row('mAP50-95', runs);
    expect(scores.cells.map((cell) => cell.kind)).toEqual(['value', 'not-recorded']);
    expect(scores.cells.map((cell) => cell.best)).toEqual([false, false]);
  });

  it('reads a metric the family lists but the run has no number as Not recorded', () => {
    const runs = [makeRun('a', { epochs: points([{ map5095: 0.9 }]) }), makeRun('b', { epochs: points([{ precision: 0.5 }]) })];
    const scores = row('mAP50-95', runs);
    expect(scores.cells[1]!.kind).toBe('not-recorded');
    expect(scores.cells[1]!.text).toBe('Not recorded');
  });

  it('reads a metric the family lacks as Not comparable', () => {
    const runs = [makeRun('a', { epochs: points([{ map5095: 0.9 }]) }), makeRun('b', { family: 'ultralytics.classify', epochs: points([{ top1Accuracy: 0.8 }]) })];
    const scores = row('mAP50-95', runs);
    expect(scores.cells[1]!.kind).toBe('not-comparable');
    expect(scores.cells[1]!.text).toBe('Not comparable');
  });

  it('reads the latest epoch when a run has no best epoch, and the best epoch when it has one', () => {
    const runs = [
      makeRun('a', { bestEpoch: null, epochs: points([{ map5095: 0.1 }, { map5095: 0.2 }, { map5095: 0.3 }]) }),
      makeRun('b', { bestEpoch: 2, epochs: points([{ map5095: 0.5 }, { map5095: 0.6 }, { map5095: 0.7 }]) }),
    ];
    const scores = row('mAP50-95', runs);
    expect(scores.cells[0]!.text).toBe('0.300');
    expect(scores.cells[1]!.text).toBe('0.600');
  });

  it('ranks the losses when every run has the same base model', () => {
    const runs = [makeRun('a', { modelId: 'same', epochs: points([{ valBoxLoss: 1.5 }]) }), makeRun('b', { modelId: 'same', epochs: points([{ valBoxLoss: 1.0 }]) })];
    const losses = row('Box position loss', runs);
    expect(losses.group).toBe('Validation losses');
    expect(losses.cells.map((cell) => cell.text)).toEqual(['1.500', '1.000']);
    expect(losses.cells.map((cell) => cell.best)).toEqual([false, true]);
    expect(losses.note).toBeUndefined();
  });

  it('leaves the losses unmarked with the note when the base models differ', () => {
    const runs = [makeRun('a', { modelId: 'one', epochs: points([{ valBoxLoss: 1.5 }]) }), makeRun('b', { modelId: 'two', epochs: points([{ valBoxLoss: 1.0 }]) })];
    const losses = row('Box position loss', runs);
    expect(losses.cells.map((cell) => cell.best)).toEqual([false, false]);
    expect(losses.note).toBe('Not ranked: loss scales differ between base models.');
  });

  it('judges best on the shown value: 0.1234 and 0.1236 are not a tie', () => {
    const runs = [makeRun('a', { epochs: points([{ map5095: 0.1234 }]) }), makeRun('b', { epochs: points([{ map5095: 0.1236 }]) }), makeRun('c', { epochs: points([{ map5095: 0.01 }]) })];
    const scores = row('mAP50-95', runs);
    expect(scores.cells.map((cell) => cell.text)).toEqual(['0.123', '0.124', '0.010']);
    expect(scores.cells.map((cell) => cell.best)).toEqual([false, true, false]);
  });

  it('judges best on the shown value: 0.1231 and 0.1234 are a tie', () => {
    const runs = [makeRun('a', { epochs: points([{ map5095: 0.1231 }]) }), makeRun('b', { epochs: points([{ map5095: 0.1234 }]) }), makeRun('c', { epochs: points([{ map5095: 0.01 }]) })];
    const scores = row('mAP50-95', runs);
    expect(scores.cells.map((cell) => cell.text)).toEqual(['0.123', '0.123', '0.010']);
    expect(scores.cells.map((cell) => cell.best)).toEqual([true, true, false]);
  });

  it('leaves out the training-split losses and puts the scores before the losses', () => {
    const runs = [makeRun('a', { epochs: points([{ map5095: 0.9, trainBoxLoss: 1.4 }]) }), makeRun('b', { epochs: points([{ map5095: 0.8, trainBoxLoss: 1.3 }]) })];
    const labels = scoreRows(contract, runs).map((candidate) => candidate.label);
    expect(labels).not.toContain('Training');
    expect(labels.indexOf('mAP50-95')).toBeLessThan(labels.indexOf('Box position loss'));
  });
});

describe('the settings table', () => {
  it('shows the base model name, falling back to the id', () => {
    const runs = [makeRun('a', { modelId: 'yolo26n' }), makeRun('b', { modelId: 'unknown-model' })];
    expect(setting('Base model', runs, { yolo26n: 'YOLOv8n' }).cells).toEqual(['YOLOv8n', 'unknown-model']);
  });

  it('shows the model family label', () => {
    const runs = [makeRun('a', { family: 'ultralytics.detect' }), makeRun('b', { family: 'ultralytics.classify' })];
    expect(setting('Model family', runs).cells).toEqual(['Object detection (YOLO)', 'Image classification (YOLO)']);
  });

  it('marks the preset changed when the run changed it', () => {
    const runs = [makeRun('a', { settings: { preset: 'balanced' } }), makeRun('b', { settings: { preset: 'balanced', presetChanged: true } })];
    const presets = setting('Preset', runs);
    expect(presets.cells).toEqual(['Balanced', 'Balanced (changed)']);
    expect(presets.differs).toBe(true);
  });

  it('reads a setting that was never saved as Not recorded', () => {
    const runs = [makeRun('a', { settings: { parameters: { epochs: 50 } } }), makeRun('b', { settings: { parameters: { epochs: null } } })];
    const epochs = setting('Epochs', runs);
    expect(epochs.cells).toEqual(['50', 'Not recorded']);
    expect(epochs.differs).toBe(true);
  });

  it('reads a setting the family lacks as Not used', () => {
    const runs = [makeRun('a', { family: 'ultralytics.detect', settings: { parameters: { augmentation: 'standard' } } }), makeRun('b', { family: 'rfdetr.detect', settings: { parameters: {} } })];
    const augmentation = setting('Augmentation', runs);
    expect(augmentation.cells).toEqual(['standard', 'Not used']);
    expect(augmentation.differs).toBe(true);
  });

  it('differs only when the shown texts are not all equal', () => {
    const same = [makeRun('a', { settings: { parameters: { epochs: 50 } } }), makeRun('b', { settings: { parameters: { epochs: 50 } } })];
    expect(setting('Epochs', same).differs).toBe(false);
  });
});

describe('the curve cards', () => {
  it('gives each run its letter and series colour, oldest first', () => {
    const runs = ['a', 'b', 'c', 'd', 'e'].map((id) => makeRun(id, { epochs: points([{ map5095: 0.5 }]) }));
    const card = chartCards(contract, runs, { yolo26n: 'YOLOv8n' }).find((candidate) => candidate.title === 'Accuracy (mAP)')!;
    const spec = card.specFor('map5095');
    expect(spec.series.map((series) => series.endLabel)).toEqual(['A', 'B', 'C', 'D', 'E']);
    expect(spec.series.map((series) => series.colorToken)).toEqual(['--series-1', '--series-2', '--series-3', '--series-4', '--series-5']);
    // The legend names the run by its letter and its base model, so colour is never the only cue.
    expect(spec.series.map((series) => series.label)).toEqual(['A YOLOv8n', 'B YOLOv8n', 'C YOLOv8n', 'D YOLOv8n', 'E YOLOv8n']);
  });

  it('does not draw a run whose family lacks the metric', () => {
    const runs = [makeRun('a', { family: 'ultralytics.detect', epochs: points([{ map5095: 0.9 }]) }), makeRun('b', { family: 'ultralytics.classify', epochs: points([{ top1Accuracy: 0.8 }]) })];
    const card = chartCards(contract, runs).find((candidate) => candidate.title === 'Accuracy (mAP)')!;
    const spec = card.specFor('map5095');
    expect(spec.series).toHaveLength(1);
    expect(spec.series[0]!.endLabel).toBe('A');
  });

  it('carries the loss-scales sentence on the loss card only when the base models differ', () => {
    const lossCard = (runs: CompareRun[]) => chartCards(contract, runs).find((candidate) => candidate.title === 'Loss')!;
    expect(lossCard([makeRun('a', { modelId: 'x' }), makeRun('b', { modelId: 'x' })]).note).toBeUndefined();
    expect(lossCard([makeRun('a', { modelId: 'x' }), makeRun('b', { modelId: 'y' })]).note).toBe("Loss scales differ between base models: read each line's shape, not its height.");
  });

  it('draws one line per run with the epoch on the x axis', () => {
    const runs = [makeRun('a', { epochs: points([{ map5095: 0.1 }, { map5095: 0.2 }]) }), makeRun('b', { epochs: points([{ map5095: 0.3 }, { map5095: 0.4 }]) })];
    const card = chartCards(contract, runs).find((candidate) => candidate.title === 'Accuracy (mAP)')!;
    const spec = card.specFor('map5095');
    expect(spec.x.values).toEqual([1, 2]);
    expect(spec.series.map((series) => series.values)).toEqual([[0.1, 0.2], [0.3, 0.4]]);
  });
});