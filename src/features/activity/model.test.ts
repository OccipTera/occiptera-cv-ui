import { describe, expect, it } from 'vitest';
import { tabTitle } from './model.ts';

const entry = (over: Record<string, unknown> = {}) => ({
  runId: 'R1', jobId: '1002', kind: 'tracking', state: 'RUNNING', percent: 34, ended: false, ...over,
});

describe('the tab title', () => {
  it('puts the percent of the run on the open job in the tab title, and nothing for other jobs', () => {
    const running = [entry({ percent: 34 })] as never;
    expect(tabTitle('OccipLab', 'Job#1002', running, '1002')).toBe('(34%) Tracking · Job#1002');
    expect(tabTitle('OccipLab', 'Job#7', running, '7')).toBe('OccipLab');
    expect(tabTitle('OccipLab', '', running, null)).toBe('OccipLab');
  });

  it('names a running publish in the tab title without a percent', () => {
    const running = [entry({ kind: 'publish', state: 'PUBLISHING', percent: 50 })] as never;
    expect(tabTitle('OccipLab', 'Job#1002', running, '1002')).toBe('Publish · Job#1002');
    expect(tabTitle('OccipLab', 'Job#7', running, '7')).toBe('OccipLab');
  });

  it('keeps the percent between 0 and 99', () => {
    expect(tabTitle('OccipLab', 'Job#1002', [entry({ percent: 140 })] as never, '1002')).toBe('(99%) Tracking · Job#1002');
    expect(tabTitle('OccipLab', 'Job#1002', [entry({ percent: -5 })] as never, '1002')).toBe('(0%) Tracking · Job#1002');
  });
});
