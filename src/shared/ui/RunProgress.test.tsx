import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { RunProgress, runStatusText, runTimeLeft } from './RunProgress.tsx';

const run = (over: Partial<Parameters<typeof RunProgress>[0]['run']> = {}) => ({ state: 'RUNNING', stage: 'tracking', percent: 34, ...over });

describe('runStatusText', () => {
  it('names the stage and the percent while a run works', () => {
    expect(runStatusText(run())).toBe('Tracking · 34%');
    expect(runStatusText(run({ stage: 'quality', percent: 93 }))).toBe('Checking quality · 93%');
  });

  it('shows no number until one has been reported, and never reaches 100 before the end', () => {
    expect(runStatusText(run({ percent: 0, stage: 'downloading' }))).toBe('Downloading the video…');
    // The stages of an evaluation (#264).
    expect(runStatusText(run({ stage: 'cutting', percent: 12 }))).toBe('Preparing frames · 12%');
    expect(runStatusText(run({ stage: 'predicting', percent: 46 }))).toBe('Predicting · 46%');
    expect(runStatusText(run({ stage: 'scoring', percent: 80 }))).toBe('Scoring · 80%');
    expect(runStatusText(run({ stage: 'uploading', percent: 95 }))).toBe('Saving · 95%');
    expect(runStatusText(run({ percent: 100 }))).toBe('Tracking · 99%');
  });

  it('says picture or video in the downloading line when the page overrides the stage labels', () => {
    expect(runStatusText(run({ percent: 0, stage: 'downloading' }), undefined, { downloading: 'Downloading the picture' })).toBe('Downloading the picture…');
    expect(runStatusText(run({ percent: 0, stage: 'downloading' }))).toBe('Downloading the video…');
  });

  it('says where a queued run stands', () => {
    expect(runStatusText({ state: 'QUEUED', percent: 0, queuePosition: 2 })).toBe('Queued · 2nd in line');
    expect(runStatusText({ state: 'QUEUED', percent: 0, queuePosition: 1 })).toBe('Queued · 1st in line');
    expect(runStatusText({ state: 'QUEUED', percent: 0, queuePosition: 4 })).toBe('Queued · 4th in line');
    expect(runStatusText({ state: 'QUEUED', percent: 0 })).toBe('Queued');
  });

  it('says Waiting to retry while a failed run waits for its next attempt', () => {
    expect(runStatusText({ state: 'QUEUED', percent: 0, error: 'The job failed unexpectedly.' })).toBe('Waiting to retry');
    expect(runStatusText({ state: 'QUEUED', percent: 0, queuePosition: 2, error: 'The job failed unexpectedly.' })).toBe('Waiting to retry');
    expect(runStatusText({ state: 'RETRYING', percent: 0, error: 'The job failed unexpectedly.' })).toBe('Waiting to retry');
    expect(runStatusText({ state: 'RETRYING', percent: 0 })).toBe('Waiting to retry');
    expect(runStatusText({ state: 'QUEUED', percent: 0, error: null })).toBe('Queued');
  });

  it('says how a run ended', () => {
    expect(runStatusText({ state: 'COMPLETED', percent: 100 })).toBe('Done');
    expect(runStatusText({ state: 'FAILED', percent: 40 })).toBe('Failed');
    expect(runStatusText({ state: 'CANCELLED', percent: 40 })).toBe('Stopped');
    expect(runStatusText({ state: 'CANCELLING', percent: 40 })).toBe('Stopping…');
  });
});

describe('runTimeLeft', () => {
  const now = Date.parse('2026-11-19T10:01:00Z');

  it('waits until the estimate is steady: 10% done or 30 seconds of running', () => {
    const early = run({ percent: 4, etaSeconds: 600, startedAt: '2026-11-19T10:00:50Z' });
    expect(runTimeLeft(early, now)).toBeNull();
    expect(runTimeLeft({ ...early, percent: 12 }, now)).not.toBeNull();
    expect(runTimeLeft({ ...early, startedAt: '2026-11-19T10:00:00Z' }, now)).not.toBeNull();
  });

  it('shows nothing without an estimate or after the end', () => {
    expect(runTimeLeft(run({ percent: 50 }), now)).toBeNull();
    expect(runTimeLeft(run({ percent: 50, etaSeconds: 60, ended: true }), now)).toBeNull();
  });
});

describe('RunProgress', () => {
  it('is one progress bar named for what it shows, with no spinner', () => {
    const { container } = render(<RunProgress run={run()} title="Tracking" />);
    const bar = screen.getByRole('progressbar', { name: 'Tracking: Tracking · 34%' });
    expect(bar).toHaveAttribute('aria-valuenow', '34');
    expect(container.querySelector('.qc-spinner')).toBeNull();
    expect(container.querySelectorAll('[role="progressbar"]')).toHaveLength(1);
  });

  it('keeps a running bar short of full and fills a finished one', () => {
    const { rerender } = render(<RunProgress run={run({ percent: 100 })} />);
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '99');
    rerender(<RunProgress run={{ state: 'COMPLETED', percent: 100 }} />);
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
  });

  it('the compact form puts the status under a thin bar', () => {
    render(<RunProgress run={run()} variant="compact" />);
    expect(screen.getByText('Tracking · 34%')).toBeInTheDocument();
  });

  it('the full form wears the state in a badge, not a plain span', () => {
    const { container } = render(<RunProgress run={run()} title="Tracking" />);
    const badge = container.querySelector('.status-badge');
    expect(badge).not.toBeNull();
    expect(badge).toHaveTextContent('Tracking · 34%');
    expect(container.querySelector('.run-progress-status')).toBeNull();
  });
});
