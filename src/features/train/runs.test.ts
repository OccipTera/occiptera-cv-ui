import { describe, expect, it } from 'vitest';
import type { ContractParameter } from './contract.ts';
import { earlierValue, isActiveRun, parseMetrics, trainingRunFrom } from './runs.ts';

const run = (over: Record<string, unknown> = {}) => ({
  runId: 'run-1',
  status: 'COMPLETED',
  percent: 100,
  jobId: '1001',
  modelId: 'yolo26n',
  modelPath: null,
  error: null,
  startedAt: '2026-11-14T01:00:00+00:00',
  finishedAt: '2026-11-14T02:00:00+00:00',
  ...over,
});

describe('the run list', () => {
  it('tells which statuses still move', () => {
    for (const status of ['PREPARING', 'QUEUED', 'STARTING', 'TRAINING', 'CANCELLING']) expect(isActiveRun(run({ status }))).toBe(true);
    for (const status of ['COMPLETED', 'FAILED', 'CANCELLED']) expect(isActiveRun(run({ status }))).toBe(false);
    expect(isActiveRun(null)).toBe(false);
    expect(isActiveRun(undefined)).toBe(false);
  });

});

describe('the run as the page reads it', () => {
  const jobRun = { runId: 'run-1', jobId: '1001', state: 'TRAINING', percent: 40, startedAt: '2026-11-14T01:00:00+00:00' };

  it('carries the time left and the place in the queue through', () => {
    expect(trainingRunFrom({ ...jobRun, etaSeconds: 900, queuePosition: 2 })).toMatchObject({ etaSeconds: 900, queuePosition: 2, startedAt: '2026-11-14T01:00:00+00:00' });
  });

  it('keeps them empty when the run has none', () => {
    expect(trainingRunFrom(jobRun)).toMatchObject({ etaSeconds: null, queuePosition: null });
    expect(trainingRunFrom(null)).toBeNull();
  });
});

describe('the per-epoch metrics', () => {
  it('keeps the points it can read and drops the rest', () => {
    const metrics = parseMetrics({
      epochs: [
        { epoch: 1, boxLoss: 1.2, map5095: 0.1, precision: 'nope' },
        { epoch: 2 },
        'nope',
        { epoch: 3, boxLoss: 0.9, map5095: 0.25 },
      ],
      finalMetrics: { box_loss: 0.9, map5095: 0.25 },
    });
    expect(metrics.epochs.map((e) => e.epoch)).toEqual([1, 2, 3]);
    // A point keeps every metric the server sent as a finite number, under its own id.
    expect(metrics.epochs[0]).toEqual({ epoch: 1, values: { boxLoss: 1.2, map5095: 0.1 } });
    expect(metrics.epochs[1]).toEqual({ epoch: 2, values: {} }); // a point without metrics stays without them
    expect(metrics.finalMetrics).toEqual({ box_loss: 0.9, map5095: 0.25 });
  });

  it('reads the family, the best epoch and the documents of a finished run', () => {
    const metrics = parseMetrics({
      epochs: [{ epoch: 1, trainBoxLoss: 1.2 }],
      family: 'ultralytics.detect',
      bestEpoch: 1,
      documents: { 'confusion-matrix': { type: 'confusion-matrix', version: 1, classes: ['a', 'b'], matrix: [[1, 0], [0, 1]] } },
    });
    expect(metrics.family).toBe('ultralytics.detect');
    expect(metrics.bestEpoch).toBe(1);
    expect(metrics.documents['confusion-matrix']?.matrix).toEqual([[1, 0], [0, 1]]);
  });

  it('refuses a confusion matrix that is not square', () => {
    const metrics = parseMetrics({
      epochs: [],
      documents: {
        'confusion-matrix': { type: 'confusion-matrix', version: 1, classes: ['a', 'b'], matrix: [[1, 0, 0]] },
        'other-thing': { type: 'other-thing', version: 1 },
      },
    });
    expect(metrics.documents).toEqual({});
  });

  it('keeps a sample-predictions document beside the confusion matrix', () => {
    const metrics = parseMetrics({
      epochs: [],
      documents: {
        'confusion-matrix': { type: 'confusion-matrix', version: 1, classes: ['a', 'b'], matrix: [[1, 0], [0, 1]] },
        'sample-predictions': { type: 'sample-predictions', version: 1, items: [{ index: 1, file: 'a.jpg' }, { index: 2, file: 'b.jpg' }] },
      },
    });
    expect(metrics.documents['confusion-matrix']?.matrix).toEqual([[1, 0], [0, 1]]);
    expect(metrics.samplePredictions?.items.map((item) => item.index)).toEqual([1, 2]);
  });

  it('refuses a sample-predictions document with seven pictures or a repeated index', () => {
    const items = (indexes: number[]) => indexes.map((index, i) => ({ index, file: `f${i}.jpg` }));
    const refused = (doc: Record<string, unknown>) => {
      const metrics = parseMetrics({ epochs: [], documents: { 'sample-predictions': doc } });
      expect(metrics.samplePredictions).toBeUndefined();
    };
    refused({ type: 'sample-predictions', version: 1, items: items([1, 2, 3, 4, 5, 6, 7]) });
    refused({ type: 'sample-predictions', version: 1, items: items([1, 1, 2]) });
    refused({ type: 'sample-predictions', version: 1, items: [] });
    refused({ type: 'sample-predictions', version: 1, items: items([0, 1]) });
  });

  it('answers empty for an answer it cannot read', () => {
    const empty = { epochs: [], finalMetrics: null, family: undefined, bestEpoch: null, documents: {}, sampleMasksListed: false, sampleClassesListed: false };
    expect(parseMetrics(null)).toEqual(empty);
    expect(parseMetrics('nope')).toEqual(empty);
    expect(parseMetrics({ epochs: 'nope' })).toEqual(empty);
  });
});

describe('the sample-masks document', () => {
  const detection = (over: Record<string, unknown> = {}) => ({ classId: 0, confidence: 0.5, box: [0, 0, 1, 1], polygon: [[0, 0], [1, 0], [1, 1]], ...over });
  const item = (over: Record<string, unknown> = {}) => ({ index: 1, width: 1920, height: 1080, detections: [detection()], ...over });
  const doc = (over: Record<string, unknown> = {}) => ({ type: 'sample-masks', version: 1, classes: ['person', 'forklift', 'pallet'], items: [item()], ...over });

  it('reads a document whose coordinates, points and class ids are all in range', () => {
    const metrics = parseMetrics({ epochs: [], documents: { 'sample-masks': doc() } });
    expect(metrics.sampleMasksListed).toBe(true);
    expect(metrics.sampleMasks?.classes).toEqual(['person', 'forklift', 'pallet']);
    expect(metrics.sampleMasks?.items[0]?.detections[0]?.confidence).toBe(0.5);
    expect(metrics.sampleMasks?.items[0]?.width).toBe(1920);
  });

  it('refuses a polygon of two points, a coordinate outside 0..1, a classId outside the classes and a repeated index', () => {
    const refused = (document: Record<string, unknown>) => {
      const metrics = parseMetrics({ epochs: [], documents: { 'sample-masks': document } });
      expect(metrics.sampleMasks).toBeUndefined();
      expect(metrics.sampleMasksListed).toBe(true);
    };
    refused(doc({ items: [item({ detections: [detection({ polygon: [[0, 0], [1, 0]] })] })] }));
    refused(doc({ items: [item({ detections: [detection({ box: [0, 0, 1.2, 1] })] })] }));
    refused(doc({ items: [item({ detections: [detection({ classId: 3 })] })] }));
    refused(doc({ items: [item(), item({ index: 1 })] }));
    refused(doc({ items: [item({ detections: Array.from({ length: 51 }, () => detection()) })] }));
  });

  it('lists a sample-masks key even when the document cannot be read, and never reads it as a sample-predictions document', () => {
    const metrics = parseMetrics({ epochs: [], documents: { 'sample-masks': { type: 'sample-masks', version: 1, classes: ['a'], items: [] } } });
    expect(metrics.sampleMasksListed).toBe(true);
    expect(metrics.sampleMasks).toBeUndefined();
    expect(metrics.samplePredictions).toBeUndefined();
  });
});

describe('the crop-summary and sample-classes documents', () => {
  const crop = (over: Record<string, unknown> = {}) => ({
    type: 'crop-summary',
    version: 1,
    classes: ['car', 'bus', 'truck'],
    padding: 0.1,
    shape: 'square',
    minSide: 16,
    maxPerObject: 300,
    splitBy: 'object',
    perClass: [{ classId: 0, trainPictures: 10, valPictures: 2, trainObjects: 4, valObjects: 1 }],
    skipped: { tooSmall: 3, degenerate: 0, noObject: 0 },
    thinned: 5,
    classesWithoutValidation: [],
    ...over,
  });
  const sampleClasses = (over: Record<string, unknown> = {}) => ({
    type: 'sample-classes',
    version: 1,
    classes: ['car', 'bus'],
    items: [{ index: 1, trueClassId: 0, top: [{ classId: 0, confidence: 0.9 }] }],
    ...over,
  });

  it('reads a crop summary and a sample-classes document whose class ids are all in range', () => {
    const metrics = parseMetrics({ epochs: [], documents: { 'crop-summary': crop(), 'sample-classes': sampleClasses() } });
    expect(metrics.cropSummary?.classes).toEqual(['car', 'bus', 'truck']);
    expect(metrics.cropSummary?.perClass[0]?.valPictures).toBe(2);
    expect(metrics.sampleClasses?.items[0]?.top[0]?.confidence).toBe(0.9);
  });

  it('refuses a crop summary whose padding is above 0.5, a class id outside the classes and a repeated per-class row', () => {
    const refused = (doc: Record<string, unknown>) => {
      expect(parseMetrics({ epochs: [], documents: { 'crop-summary': doc } }).cropSummary).toBeUndefined();
    };
    refused(crop({ padding: 0.6 }));
    refused(crop({ perClass: [{ classId: 3, trainPictures: 1, valPictures: 0, trainObjects: 0, valObjects: 0 }] }));
    refused(crop({ perClass: [{ classId: 0, trainPictures: 1, valPictures: 0, trainObjects: 0, valObjects: 0 }, { classId: 0, trainPictures: 2, valPictures: 0, trainObjects: 0, valObjects: 0 }] }));
  });

  it('refuses a sample-classes document with four top guesses, a repeated index and a class id outside the classes', () => {
    const refused = (doc: Record<string, unknown>) => {
      expect(parseMetrics({ epochs: [], documents: { 'sample-classes': doc } }).sampleClasses).toBeUndefined();
    };
    refused(sampleClasses({ items: [{ index: 1, trueClassId: 0, top: [{ classId: 0, confidence: 0.9 }, { classId: 1, confidence: 0.05 }, { classId: 0, confidence: 0.03 }, { classId: 1, confidence: 0.02 }] }] }));
    refused(sampleClasses({ items: [{ index: 1, trueClassId: 0, top: [{ classId: 0, confidence: 0.9 }] }, { index: 1, trueClassId: 1, top: [{ classId: 1, confidence: 0.9 }] }] }));
    refused(sampleClasses({ items: [{ index: 1, trueClassId: 2, top: [{ classId: 0, confidence: 0.9 }] }] }));
  });

  it('ignores a document that does not read back', () => {
    const metrics = parseMetrics({ epochs: [], documents: { 'crop-summary': { type: 'crop-summary', version: 1 }, 'sample-classes': { type: 'sample-classes', version: 1, classes: ['car'], items: [] } } });
    expect(metrics.cropSummary).toBeUndefined();
    expect(metrics.sampleClasses).toBeUndefined();
    expect(metrics.documents).toEqual({});
  });
});

describe('the earlier run\'s settings', () => {
  const parameter = { id: 'imageSize', label: 'Image size', help: '', type: 'int', families: [], choices: [], legacyKey: 'imgsz' } satisfies ContractParameter;

  it('reads the parameters object first, then the legacy key, then the parameter id', () => {
    expect(earlierValue({ parameters: { imageSize: 512 }, imgsz: 256, imageSize: 128 }, parameter)).toBe(512);
    expect(earlierValue({ imgsz: 256, imageSize: 128 }, parameter)).toBe(256);
    expect(earlierValue({ imageSize: 128 }, parameter)).toBe(128);
    expect(earlierValue({}, parameter)).toBeUndefined();
  });

  it('skips a parameters entry that is not an object and null values', () => {
    expect(earlierValue({ parameters: 'nope', imgsz: 256 }, parameter)).toBe(256);
    expect(earlierValue({ parameters: { imageSize: null }, imgsz: 256 }, parameter)).toBe(256);
    expect(earlierValue({ parameters: { other: 1 } }, parameter)).toBeUndefined();
  });
});
