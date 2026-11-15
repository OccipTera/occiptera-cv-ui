import { create } from 'zustand';

export type DatasetPathId =
  | 'train'
  | 'export'
  | 'reinforcement-learning'
  | 'auto-label'
  | 'augment'
  | 'health-check'
  | 'evaluate'
  | 'test-video'
  | 'version-share'
  | 'pipeline';

export interface DatasetPath {
  id: DatasetPathId;
  glyph: string;
  title: string;
  /** `{frames}` is replaced with the job's frame count. */
  description: string;
}

/** The most paths that can be kept open (locked) in the step strip at once. */
export const MAX_LOCKED_DATASET_PATHS = 3;

export const DATASET_PATHS: readonly DatasetPath[] = [
  { id: 'train', glyph: 'Tr', title: 'Train a model', description: 'Fine-tune YOLOv8 on {frames} frames. Epochs, batch size and image size are editable.' },
  { id: 'export', glyph: 'Ex', title: 'Export dataset', description: 'YOLO, COCO JSON, Pascal VOC or mask PNGs, with a train/validation split.' },
  { id: 'reinforcement-learning', glyph: 'RL', title: 'Reinforcement learning', description: 'Refine a model using reward signals from your reviews: accepted vs. corrected masks.' },
  { id: 'auto-label', glyph: 'Al', title: 'Auto-label more videos', description: 'Pre-annotate new videos with a trained model, then fix only the misses.' },
  { id: 'augment', glyph: 'Au', title: 'Augment dataset', description: 'Flip, rotate, brightness, blur and more to expand your {frames} frames.' },
  { id: 'health-check', glyph: 'Hc', title: 'Dataset health check', description: 'Class balance, duplicate frames, tiny boxes and mask outliers.' },
  { id: 'evaluate', glyph: 'Ev', title: 'Evaluate a model', description: 'Score on held-out frames: mAP, IoU and per-class results.' },
  { id: 'test-video', glyph: 'Te', title: 'Test on a new video', description: 'Run a trained model on any clip and preview detections.' },
  { id: 'version-share', glyph: 'Vs', title: 'Version and share', description: 'Save a named dataset version, merge jobs, or share a link.' },
  { id: 'pipeline', glyph: 'Pi', title: 'Build a pipeline', description: 'Chain paths into one run, e.g. Augment → Train → Evaluate → Export.' },
];

export function getDatasetPath(id: string): DatasetPath | undefined {
  return DATASET_PATHS.find((path) => path.id === id);
}

const KEY = 'cvf.lockedDatasetPaths';

function read(): Record<string, DatasetPathId[]> {
  try {
    const raw = window.localStorage.getItem(KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    // Keep only what we could have written: per job, a short list of known path ids.
    const clean: Record<string, DatasetPathId[]> = {};
    for (const [jobId, ids] of Object.entries(parsed)) {
      if (!Array.isArray(ids)) continue;
      const known = ids.filter((id): id is DatasetPathId => typeof id === 'string' && getDatasetPath(id) !== undefined);
      if (known.length > 0) clean[jobId] = [...new Set(known)].slice(0, MAX_LOCKED_DATASET_PATHS);
    }
    return clean;
  } catch {
    return {};
  }
}

function write(value: Record<string, DatasetPathId[]>): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(value));
  } catch {
    // not remembered; it still works for this visit
  }
}

interface PathState {
  /** Paths kept open in the step strip, per job. */
  locked: Record<string, DatasetPathId[]>;
  /** Lock or unlock a path; returns false when three are already locked. */
  toggle: (jobId: string, id: DatasetPathId) => boolean;
  unlock: (jobId: string, id: DatasetPathId) => void;
}

/** Which dataset paths are kept open in the step strip. Remembered in this browser, per job. */
export const useDatasetPaths = create<PathState>((set, get) => ({
  locked: read(),
  toggle: (jobId, id) => {
    const current = get().locked[jobId] ?? [];
    if (current.includes(id)) {
      const next = { ...get().locked, [jobId]: current.filter((p) => p !== id) };
      write(next);
      set({ locked: next });
      return true;
    }
    if (current.length >= MAX_LOCKED_DATASET_PATHS) return false;
    const next = { ...get().locked, [jobId]: [...current, id] };
    write(next);
    set({ locked: next });
    return true;
  },
  unlock: (jobId, id) => {
    const next = { ...get().locked, [jobId]: (get().locked[jobId] ?? []).filter((p) => p !== id) };
    write(next);
    set({ locked: next });
  },
}));
