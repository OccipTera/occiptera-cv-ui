import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CHECK_GRACE_MS, checkIsStarting, isActiveRun, parseRuns, polling, runPollIntervalMs } from './jobRuns.ts';

const run = (over: Record<string, unknown> = {}) => ({
  runId: 'run-1',
  jobId: '1001',
  kind: 'tracking',
  state: 'RUNNING',
  percent: 40,
  stage: null,
  currentFrame: null,
  totalFrames: null,
  etaSeconds: null,
  queuePosition: null,
  queuedAt: null,
  startedAt: null,
  finishedAt: null,
  error: null,
  ended: false,
  cancellable: true,
  ...over,
});

beforeEach(() => {
  polling.ms = 5000;
});
afterEach(() => {
  polling.ms = 5000;
});

describe('parsing the run list', () => {
  it('reads the server answer and keeps entries it does not know', () => {
    const runs = parseRuns({
      items: [
        run({ kind: 'tracking' }),
        { ...run({ runId: 'run-2', kind: 'something-new', state: 'WORKING' }), extraField: 'kept' },
        { runId: 'nope' },
        null,
        42,
      ],
    });
    expect(runs.map((r) => r.runId)).toEqual(['run-1', 'run-2']);
    expect(runs[1]!.kind).toBe('something-new'); // an unknown kind is not dropped
    expect(runs[1]!.state).toBe('WORKING'); // and an unknown state
  });

  it('answers empty for an answer it cannot read', () => {
    expect(parseRuns(null)).toEqual([]);
    expect(parseRuns('nope')).toEqual([]);
    expect(parseRuns({ items: 'nope' })).toEqual([]);
    expect(parseRuns({})).toEqual([]);
  });

  it('keeps a bare list as well, in case the server shape changes', () => {
    expect(parseRuns([run()]).map((r) => r.runId)).toEqual(['run-1']);
  });

  it('fills the missing optional fields with the schema defaults, not with guesses', () => {
    const [minimal] = parseRuns({ items: [{ runId: 'run-1', jobId: '1001', kind: 'quality', state: 'RUNNING' }] });
    expect(minimal).toEqual({
      runId: 'run-1',
      jobId: '1001',
      kind: 'quality',
      state: 'RUNNING',
      percent: 0,
      ended: false,
      cancellable: false,
    }); // the optional fields are not invented
    expect(minimal?.stage).toBeUndefined();
    expect(minimal?.currentFrame).toBeUndefined();
  });
});

describe('which runs are still moving', () => {
  it('tells the active states from the ended ones', () => {
    for (const state of ['QUEUED', 'RETRYING', 'STARTING', 'RUNNING', 'FINALIZING', 'CANCELLING', 'PREPARING', 'TRAINING']) expect(isActiveRun(run({ state }))).toBe(true);
    for (const state of ['COMPLETED', 'FAILED', 'CANCELLED']) expect(isActiveRun(run({ state }))).toBe(false);
    expect(isActiveRun(null)).toBe(false);
    expect(isActiveRun(undefined)).toBe(false);
  });

  it('treats a state this build does not know as still moving, like the server does', () => {
    expect(isActiveRun(run({ state: 'SOMETHING-NEW' }))).toBe(true);
  });
});

describe('the polling interval', () => {
  it('never polls while nothing is running', () => {
    expect(runPollIntervalMs([])).toBe(false);
    expect(runPollIntervalMs([run({ state: 'COMPLETED' })])).toBe(false);
    expect(runPollIntervalMs([run({ state: 'FAILED' }), run({ state: 'CANCELLED' })])).toBe(false);
  });

  it('falls back to a slow safety poll while the job stream is live, and still never polls when idle', () => {
    expect(runPollIntervalMs([run({ state: 'RUNNING' })], Date.now(), true)).toBe(30_000);
    expect(runPollIntervalMs([run({ state: 'STARTING' })], Date.now(), true)).toBe(30_000);
    expect(runPollIntervalMs([run({ state: 'COMPLETED' })], Date.now(), true)).toBe(false);
  });

  it('polls every 5 s while a run is going or waiting', () => {
    expect(runPollIntervalMs([run({ state: 'RUNNING' })])).toBe(5000);
    expect(runPollIntervalMs([run({ state: 'QUEUED' })])).toBe(5000);
    expect(runPollIntervalMs([run({ state: 'RETRYING' })])).toBe(5000);
  });

  it('polls every 3 s while a run is starting, finishing or stopping', () => {
    for (const state of ['STARTING', 'FINALIZING', 'CANCELLING']) expect(runPollIntervalMs([run({ state })])).toBe(3000);
  });

  it('follows the fastest run when several are listed', () => {
    expect(runPollIntervalMs([run({ state: 'RUNNING' }), run({ state: 'CANCELLING' })])).toBe(3000);
    expect(runPollIntervalMs([run({ state: 'COMPLETED' }), run({ state: 'RUNNING' })])).toBe(5000);
  });

  it('follows the interval set for tests', () => {
    polling.ms = 20;
    expect(runPollIntervalMs([run({ state: 'RUNNING' })])).toBe(20);
    expect(runPollIntervalMs([run({ state: 'CANCELLING' })])).toBe(20); // never slower than the test set it
  });
});

describe('the quality check that follows tracking', () => {
  const NOW = Date.parse('2026-01-01T10:00:30Z');
  const tracked = (over: Record<string, unknown> = {}) => parseRuns([run({ runId: 'a-2', state: 'COMPLETED', ended: true, finishedAt: '2026-01-01T10:00:00Z', ...over })]);

  it('is "starting" in the moment after tracking finished and before the check is in the list', () => {
    expect(checkIsStarting(tracked(), NOW)).toBe(true);
    expect(runPollIntervalMs(tracked(), NOW)).toBe(3000); // keeps looking, so the check appears as soon as it exists
  });

  it('is not starting once the check is listed, or the window has passed, or tracking did not complete', () => {
    const check = run({ runId: 'a-3', kind: 'quality', state: 'RUNNING' });
    expect(checkIsStarting(parseRuns([...tracked(), check]), NOW)).toBe(false);
    expect(checkIsStarting(tracked(), NOW + CHECK_GRACE_MS)).toBe(false);
    expect(runPollIntervalMs(tracked(), NOW + CHECK_GRACE_MS)).toBe(false);
    expect(checkIsStarting(tracked({ state: 'FAILED' }), NOW)).toBe(false);
    expect(checkIsStarting(tracked({ finishedAt: null }), NOW)).toBe(false);
  });

  it('an older check does not count as the one this tracking run started', () => {
    const old = run({ runId: 'a-1', kind: 'quality', state: 'COMPLETED', ended: true });
    expect(checkIsStarting(parseRuns([...tracked(), old]), NOW)).toBe(true);
  });
});
