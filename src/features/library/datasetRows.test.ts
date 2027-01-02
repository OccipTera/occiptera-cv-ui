import { describe, expect, it } from 'vitest';
import { runItemSchema, type HomeRun } from '@/features/jobs/homeRuns.ts';
import type { components } from '@/shared/api/schema';
import { boxColor, classRows, factLine, fromLine, healthWords, noPicturesReason, runRightText, samplePictures, trainTarget } from './datasetRows.ts';

const PALETTE = ['var(--accent)', '#e2557a', '#4f8ef7'];

type Dataset = components['schemas']['DatasetView'];

function dataset(over: Record<string, unknown>): Dataset {
  return {
    datasetId: 'ds_1', name: 'street', createdAt: '2026-11-10T10:00:00+00:00', updatedAt: '2026-11-18T10:00:00+00:00', sourceJobIds: ['1001'],
    sourceVideo: 'street.mp4', jobDeleted: false, versionCount: 2, frameCount: 240, classCounts: { '0': 10, '1': 4 }, outputsCount: 3,
    newestVersion: { versionId: 'dsv_2', jobId: '1001', datasetId: 'ds_1', number: 2, name: 'v2', state: 'ready', createdAt: '2026-11-18T10:00:00+00:00', frameCount: 240, notes: '', source: 'draft' },
    ...over,
  } as Dataset;
}

function run(over: Record<string, unknown>): HomeRun {
  return runItemSchema.parse({ runId: 'r1', jobId: '1001', kind: 'training', state: 'COMPLETED', percent: 100, ...over });
}

describe('the dataset row helpers', () => {
  it('words the health as the warning count, Passed, or Not checked', () => {
    expect(healthWords(null)).toEqual({ tone: 'muted', text: 'Not checked' });
    expect(healthWords(undefined)).toEqual({ tone: 'muted', text: 'Not checked' });
    expect(healthWords({ state: 'ready', warnings: 0 })).toEqual({ tone: 'ok', text: 'Passed' });
    expect(healthWords({ state: 'ready', warnings: 1 }).text).toBe('1 warning');
    expect(healthWords({ state: 'ready', warnings: 4 }).text).toBe('4 warnings');
  });

  it('names the version and where the dataset came from under the name', () => {
    expect(fromLine(dataset({ jobName: 'Street cars' }))).toBe('v2, from Street cars');
    expect(fromLine(dataset({ jobName: null, sourceVideo: 'street.mp4' }))).toBe('v2, from street.mp4');
    expect(fromLine(dataset({ jobName: null, sourceVideo: null, sourceJobIds: [] }))).toBe('v2');
    expect(fromLine(dataset({ jobDeleted: true, jobName: 'Street cars' }))).toBe('v2, job deleted');
  });

  it('says why there are no pictures', () => {
    expect(noPicturesReason(dataset({}))).toBe('No pictures yet');
    expect(noPicturesReason(dataset({ jobDeleted: true }))).toBe('The source job was deleted');
  });

  it('writes the fact line of the preview with the size in a readable unit', () => {
    expect(factLine(dataset({ sizeBytes: 1572864 }))).toBe('240 images, 2 classes, 1.5 MB');
    expect(factLine(dataset({ sizeBytes: null, classCounts: { '0': 10 } }))).toBe('240 images, 1 class, —');
  });

  it('orders the classes largest first and colours them from the job, falling back to the palette', () => {
    const rows = classRows(dataset({ classCounts: { car: 4, truck: 9, boat: 1 }, classColors: { truck: '#22c55e' } }), PALETTE);
    expect(rows.map((row) => row.name)).toEqual(['truck', 'car', 'boat']);
    expect(rows[0]!.color).toBe('#22c55e');
    expect(rows[1]!.color).toBeTruthy();
  });

  it('keeps the four pictures the preview shows', () => {
    const samples = Array.from({ length: 6 }, (_, i) => ({ frame: i, split: 'train', jobId: '1001', previewUrl: null, boxes: [], findings: [] }));
    expect(samplePictures(dataset({ samples }))).toHaveLength(4);
    expect(samplePictures(dataset({ samples: null }))).toHaveLength(0);
  });

  it('colours a box by the class name when the job has a colour, else by its id', () => {
    expect(boxColor('car', 0, { car: '#ef4444' }, PALETTE)).toBe('#ef4444');
    expect(boxColor('car', 1, null, PALETTE)).toBeTruthy();
    expect(boxColor(null, 0, null, PALETTE)).toBeTruthy();
  });

  it('puts the score, the progress or the status on the right of a latest-run row', () => {
    expect(runRightText(run({ score: 0.712, scoreName: 'mAP50' }))).toBe('mAP50 0.71');
    expect(runRightText(run({ state: 'RUNNING', percent: 68, ended: false, score: null }))).toBe('68%');
    expect(runRightText(run({ state: 'FAILED', ended: true, score: null }))).toBe('Failed');
    expect(runRightText(run({ state: 'COMPLETED', ended: true, score: null }))).toBe('Completed');
  });

  it('gives the Train link its version, or the reason it is off', () => {
    expect(trainTarget(dataset({}))).toEqual({ versionId: 'dsv_2', reason: '' });
    expect(trainTarget(dataset({ newestVersion: { versionId: 'dsv_3', jobId: '1001', datasetId: 'ds_1', number: 3, name: 'v3', state: 'publishing', createdAt: '2026-11-19T10:00:00+00:00', frameCount: 0, notes: '', source: 'draft' } }))).toEqual({ versionId: 'dsv_3', reason: 'The newest version is publishing.' });
    expect(trainTarget(dataset({ newestVersion: null })).reason).toBe('There is no version yet.');
  });
});