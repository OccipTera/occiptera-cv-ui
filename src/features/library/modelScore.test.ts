import { describe, expect, it } from 'vitest';
import { modelScore } from './modelScore.ts';

describe('modelScore', () => {
  it('prefers mAP over accuracy when both are present', () => {
    expect(modelScore({ val_top1_accuracy: 0.9, map50: 0.7 })).toEqual({ value: 0.7, label: 'mAP50' });
  });
  it('falls back to mAP50-95', () => {
    expect(modelScore({ 'metrics/mAP50-95(B)': 0.4 })).toEqual({ value: 0.4, label: 'mAP50' });
  });
  it('reads val_top1_accuracy, then top1Accuracy, then top1', () => {
    expect(modelScore({ val_top1_accuracy: 0.92 })).toEqual({ value: 0.92, label: 'Top-1 accuracy' });
    expect(modelScore({ top1Accuracy: 0.8 })).toEqual({ value: 0.8, label: 'Top-1 accuracy' });
    expect(modelScore({ top1: 0.6 })).toEqual({ value: 0.6, label: 'Top-1 accuracy' });
  });
  it('is null when there is no numeric score', () => {
    expect(modelScore(null)).toBeNull();
    expect(modelScore(undefined)).toBeNull();
    expect(modelScore({})).toBeNull();
    expect(modelScore({ map50: 'x', val_top1_accuracy: null })).toBeNull();
  });
});
