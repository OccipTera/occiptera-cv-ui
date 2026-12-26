export interface ModelScore {
  value: number;
  label: 'mAP50' | 'Top-1 accuracy';
}

const KEYS: Array<[string, ModelScore['label']]> = [
  ['map50', 'mAP50'],
  ['val_mAP50', 'mAP50'],
  ['metrics/mAP50(B)', 'mAP50'],
  ['map5095', 'mAP50'],
  ['metrics/mAP50-95(B)', 'mAP50'],
  ['val_top1_accuracy', 'Top-1 accuracy'],
  ['top1Accuracy', 'Top-1 accuracy'],
  ['top1', 'Top-1 accuracy'],
];

/** The main number of a finished run: mAP50 for a detector, top-1 accuracy for a classifier; null if it reported neither. */
export function modelScore(metrics: Record<string, unknown> | null | undefined): ModelScore | null {
  if (!metrics) return null;
  for (const [key, label] of KEYS) {
    const value = metrics[key];
    if (typeof value === 'number') return { value, label };
  }
  return null;
}
