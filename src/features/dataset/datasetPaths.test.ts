import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_LOCKED_DATASET_PATHS, useDatasetPaths } from './datasetPaths.ts';

const KEY = 'cvf.lockedDatasetPaths';

beforeEach(() => {
  window.localStorage.clear();
  useDatasetPaths.setState({ locked: {} });
});

describe('the locked dataset paths', () => {
  it('keeps at most three open per job, and the fourth is refused', () => {
    const { toggle } = useDatasetPaths.getState();
    expect(toggle('1', 'train')).toBe(true);
    expect(toggle('1', 'export')).toBe(true);
    expect(toggle('1', 'augment')).toBe(true);
    expect(toggle('1', 'pipeline')).toBe(false);
    expect(useDatasetPaths.getState().locked['1']).toEqual(['train', 'export', 'augment']);
  });

  it('unlocking makes room again, and unlocking is always allowed', () => {
    const { toggle, unlock } = useDatasetPaths.getState();
    toggle('1', 'train');
    toggle('1', 'export');
    toggle('1', 'augment');
    expect(toggle('1', 'pipeline')).toBe(false);
    unlock('1', 'export');
    expect(useDatasetPaths.getState().locked['1']).toEqual(['train', 'augment']);
    expect(toggle('1', 'pipeline')).toBe(true);
    // Toggling a locked path unlocks it.
    expect(toggle('1', 'pipeline')).toBe(true);
    expect(useDatasetPaths.getState().locked['1']).toEqual(['train', 'augment']);
  });

  it('remembers the locks in this browser, per job', () => {
    const { toggle } = useDatasetPaths.getState();
    toggle('1', 'export');
    toggle('2', 'train');
    const stored = JSON.parse(window.localStorage.getItem(KEY) ?? '{}') as Record<string, string[]>;
    expect(stored).toEqual({ 1: ['export'], 2: ['train'] });
  });

  it('a corrupt remembered value is dropped instead of thrown', async () => {
    for (const raw of ['not json', '42', 'null']) {
      window.localStorage.setItem(KEY, raw);
      vi.resetModules();
      const { useDatasetPaths: fresh } = await import('./datasetPaths.ts');
      expect(fresh.getState().locked).toEqual({});
      expect(fresh.getState().toggle('1', 'export')).toBe(true);
      expect(fresh.getState().locked['1']).toEqual(['export']);
    }
    // Shapes we never write are dropped too: a JSON array, a job whose value is not a list, unknown ids, repeats, too many.
    window.localStorage.setItem(KEY, '["train"]');
    vi.resetModules();
    expect((await import('./datasetPaths.ts')).useDatasetPaths.getState().locked).toEqual({});
    window.localStorage.setItem(
      KEY,
      JSON.stringify({ 1: 'train', 2: ['export', 'export', 'nonsense', 7], 3: ['train', 'export', 'augment', 'pipeline'] }),
    );
    vi.resetModules();
    const { useDatasetPaths: sanitized } = await import('./datasetPaths.ts');
    expect(sanitized.getState().locked['1']).toBeUndefined();
    expect(sanitized.getState().locked['2']).toEqual(['export']);
    expect(sanitized.getState().locked['3']).toHaveLength(MAX_LOCKED_DATASET_PATHS);
  });

  it('keeps the jobs apart: one job at the limit does not block another', () => {
    const { toggle } = useDatasetPaths.getState();
    for (const id of ['train', 'export', 'augment'] as const) expect(toggle('1', id)).toBe(true);
    expect(toggle('2', 'train')).toBe(true);
    expect(useDatasetPaths.getState().locked['2']).toEqual(['train']);
    expect(useDatasetPaths.getState().locked['1']).toHaveLength(MAX_LOCKED_DATASET_PATHS);
  });

  it('unlocking a path that is not locked changes nothing', () => {
    const { toggle, unlock } = useDatasetPaths.getState();
    toggle('1', 'export');
    unlock('1', 'train');
    expect(useDatasetPaths.getState().locked['1']).toEqual(['export']);
  });
});
