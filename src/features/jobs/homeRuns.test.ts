import { describe, expect, it } from 'vitest';
import { mockApi } from '@/test/mockApi.ts';
import { API_BASE } from '@/test/renderApp.tsx';
import { createApi } from '@/shared/api/client.ts';
import { endedRuns, parseRunItems, recentRunsOptions, runKindLine, runName, runsOnText, type HomeRun } from './homeRuns.ts';

const run = (over: Partial<HomeRun> = {}): HomeRun =>
  parseRunItems([{ runId: 'r1', jobId: '1', kind: 'tracking', state: 'COMPLETED', percent: 100, ended: true, title: '', ...over }])[0]!;

describe('the recent runs of Home', () => {
  it('keeps the ended rows, newest first, and at most eight', () => {
    const items = Array.from({ length: 10 }, (_, i) => run({ runId: `r${i}`, ended: true, finishedAt: `2026-12-${String(i + 1).padStart(2, '0')}T00:00:00Z` }));
    items.push(run({ runId: 'live', ended: false, finishedAt: null }));
    const recent = endedRuns(items);
    expect(recent).toHaveLength(8);
    expect(recent[0]!.runId).toBe('r9');
    expect(recent.every((item) => item.ended)).toBe(true);
  });

  it('sorts by the finished time, falling back to the queued one', () => {
    const items = [
      run({ runId: 'a', finishedAt: '2026-12-01T00:00:00Z' }),
      run({ runId: 'b', finishedAt: null, queuedAt: '2026-12-03T00:00:00Z' }),
      run({ runId: 'c', finishedAt: '2026-12-02T00:00:00Z' }),
    ];
    expect(endedRuns(items).map((item) => item.runId)).toEqual(['b', 'c', 'a']);
  });

  it('drops entries it cannot describe and reads the list shape', () => {
    expect(parseRunItems({ items: [{ runId: 'r1', jobId: '1', kind: 'tracking', state: 'RUNNING', percent: 0, ended: false }, 'nonsense'] })).toHaveLength(1);
    expect(parseRunItems(undefined)).toEqual([]);
  });

  it('reads the runs endpoint through the query options', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/runs', () => ({ items: [run({ runId: 'old', finishedAt: '2026-12-01T00:00:00Z' }), run({ runId: 'new', finishedAt: '2026-12-09T00:00:00Z' }), run({ runId: 'live', ended: false })] }));
    const api = createApi({ baseUrl: API_BASE, fetch: mock.fetch as typeof fetch });
    const rows = await recentRunsOptions(api).queryFn!({ signal: new AbortController().signal } as never);
    expect(rows.map((item) => item.runId)).toEqual(['new', 'old']);
    expect(mock.callsTo('/api/v1/runs')[0]!.url.searchParams.get('limit')).toBe('12');
  });
});

describe('the words a run row wears', () => {
  it('names a run by its job, else its dataset, else its title', () => {
    expect(runName({ kind: 'tracking', jobName: 'traffic', datasetName: 'ds', title: 't', jobId: '1' })).toBe('traffic');
    expect(runName({ kind: 'training', jobName: null, datasetName: 'Street', title: 't', jobId: '1' })).toBe('Street');
    expect(runName({ kind: 'evaluation', jobName: null, datasetName: null, title: 'Eval', jobId: '1' })).toBe('Eval');
    expect(runName({ kind: 'publish', jobName: 'Street cars', datasetName: 'Street', versionName: 'v2', jobId: '1' })).toBe('Street v2 · Street cars');
  });

  it('says what the kind is, with the dataset and version when there are', () => {
    expect(runKindLine({ kind: 'training', datasetName: 'segment_sample_DATA', versionName: 'v1' })).toBe('Training on segment_sample_DATA v1');
    expect(runKindLine({ kind: 'training', datasetName: null, versionName: null })).toBe('Training');
    expect(runKindLine({ kind: 'tracking', datasetName: null, versionName: null })).toBe('Tracking');
    expect(runKindLine({ kind: 'export', datasetName: 'Street', versionName: 'v1' })).toBe('Export Street v1');
  });

  it('names the GPU when the placement does, with the machine in the title', () => {
    expect(runsOnText({ type: 'machine', machineId: 'm', machineName: 'DESKTOP', deviceId: 'g', deviceName: 'RTX 3090', requested: 'any' })).toEqual({ text: 'RTX 3090', title: 'DESKTOP' });
    expect(runsOnText({ type: 'machine', machineId: 'm', machineName: 'DESKTOP', deviceId: null, deviceName: null, requested: 'any' })).toEqual({ text: 'DESKTOP' });
    expect(runsOnText({ type: 'cloud', machineId: null, machineName: null, deviceId: null, deviceName: null, requested: 'any' })).toEqual({ text: 'Cloud GPU' });
    expect(runsOnText(null)).toEqual({ text: 'Cloud GPU' });
  });
});