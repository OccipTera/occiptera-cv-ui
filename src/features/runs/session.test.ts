import { describe, expect, it } from 'vitest';
import type { JobRun } from './jobRuns.ts';
import { trackingSession } from './session.ts';

const NOW = Date.parse('2026-11-19T10:10:00Z');

function run(over: Partial<JobRun>): JobRun {
  return {
    runId: 'r1', jobId: '1001', kind: 'tracking', state: 'RUNNING', percent: 0, stage: 'tracking', currentFrame: null,
    totalFrames: null, etaSeconds: null, queuePosition: null, queuedAt: null, startedAt: null, finishedAt: null,
    error: null, ended: false, cancellable: true, ...over,
  };
}

describe('trackingSession', () => {
  it('is null for a job that was never tracked', () => {
    expect(trackingSession([], NOW)).toBeNull();
    expect(trackingSession([run({ kind: 'quality' })], NOW)).toBeNull();
  });

  it('fills 90% of the bar while tracking runs', () => {
    const view = trackingSession([run({ percent: 50 })], NOW);
    expect(view?.percent).toBe(45);
    expect(view?.stage).toBe('tracking');
    expect(view?.ended).toBe(false);
  });

  it('keeps showing one running bar in the gap before the quality check appears', () => {
    const tracking = run({ state: 'COMPLETED', percent: 100, ended: true, finishedAt: '2026-11-19T10:09:50Z', stage: 'publishing' });
    const view = trackingSession([tracking], NOW);
    expect(view).toMatchObject({ state: 'RUNNING', stage: 'quality', ended: false, cancellable: false });
    expect(view?.percent).toBe(90);
  });

  it('fills the rest of the bar with the quality check, up to 99 until it ends', () => {
    const tracking = run({ state: 'COMPLETED', percent: 100, ended: true, finishedAt: '2026-11-19T10:09:50Z' });
    const check = run({ runId: 'r2', kind: 'quality', state: 'RUNNING', percent: 50, stage: 'quality' });
    expect(trackingSession([tracking, check], NOW)?.percent).toBeCloseTo(94.5);
    const full = trackingSession([tracking, { ...check, percent: 100 }], NOW);
    expect(full?.percent).toBeLessThan(100);
    expect(full?.ended).toBe(false);
  });

  it('is done at 100 once both are over', () => {
    const tracking = run({ state: 'COMPLETED', percent: 100, ended: true, finishedAt: '2026-11-19T09:00:00Z' });
    const check = run({ runId: 'r2', kind: 'quality', state: 'COMPLETED', percent: 100, ended: true });
    expect(trackingSession([tracking, check], NOW)).toMatchObject({ state: 'COMPLETED', percent: 100, ended: true });
  });

  it('shows a failed or stopped tracking run as it ended', () => {
    const failed = run({ state: 'FAILED', percent: 40, ended: true, error: 'No GPU' });
    expect(trackingSession([failed], NOW)).toMatchObject({ state: 'FAILED', percent: 40, error: 'No GPU' });
  });

  it('a quality check from an earlier pass does not extend a new tracking run', () => {
    const oldCheck = run({ runId: 'r0', kind: 'quality', state: 'RUNNING', percent: 10 });
    const tracking = run({ runId: 'r1', percent: 20 });
    expect(trackingSession([oldCheck, tracking], NOW)?.stage).toBe('tracking');
  });
});
