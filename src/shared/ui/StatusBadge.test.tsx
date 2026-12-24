import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StatusBadge } from './StatusBadge.tsx';
import { statusOf, type StatusKey } from './status.ts';

const DEFAULT_WORDS: Record<StatusKey, string> = {
  draft: 'Draft',
  queued: 'Queued',
  running: 'Running',
  'needs-you': 'Needs you',
  ready: 'Ready',
  published: 'Published',
  failed: 'Failed',
  stopped: 'Stopped',
};

describe('StatusBadge', () => {
  it.each(Object.entries(DEFAULT_WORDS))('shows the default word for the %s status', (key, word) => {
    render(<StatusBadge status={key as StatusKey} />);
    expect(screen.getByText(word)).toBeInTheDocument();
  });

  it('uses the label instead of the default word', () => {
    render(<StatusBadge status="running" label="Tracking 42%" />);
    expect(screen.getByText('Tracking 42%')).toBeInTheDocument();
    expect(screen.queryByText('Running')).not.toBeInTheDocument();
  });
});

describe('statusOf', () => {
  it('maps FAILED to failed "Failed"', () => {
    expect(statusOf({ status: 'FAILED' })).toEqual({ key: 'failed', label: 'Failed' });
  });

  it('maps CANCELLED to stopped', () => {
    expect(statusOf({ status: 'CANCELLED' })).toEqual({ key: 'stopped', label: 'Stopped' });
  });

  it('maps QUEUED to queued', () => {
    expect(statusOf({ status: 'QUEUED' })).toEqual({ key: 'queued', label: 'Queued' });
  });

  it('maps a QUEUED draft to draft', () => {
    expect(statusOf({ status: 'QUEUED', draft: true })).toEqual({ key: 'draft', label: 'Draft' });
  });

  it('maps a QUEUED job that is not a draft to queued', () => {
    expect(statusOf({ status: 'QUEUED', draft: false })).toEqual({ key: 'queued', label: 'Queued' });
  });

  it('maps a queued stage to queued even while the status is TRACKING', () => {
    expect(statusOf({ status: 'TRACKING', stage: 'queued' })).toEqual({ key: 'queued', label: 'Queued' });
  });

  it('keeps a running draft showing its progress', () => {
    expect(statusOf({ status: 'TRACKING', draft: true, percent: 42 })).toEqual({ key: 'running', label: 'Tracking 42%' });
  });

  it('maps TRACKING at 42% to running "Tracking 42%"', () => {
    expect(statusOf({ status: 'TRACKING', percent: 42 })).toEqual({ key: 'running', label: 'Tracking 42%' });
  });

  it('never shows 100% while a run is in progress', () => {
    expect(statusOf({ status: 'TRACKING', percent: 100 })).toEqual({ key: 'running', label: 'Tracking 99%' });
  });

  it('uses the stage verb for training runs', () => {
    expect(statusOf({ status: 'TRACKING', stage: 'training', percent: 34 })).toEqual({ key: 'running', label: 'Training 34%' });
  });

  it('maps flagged frames to needs-you with the count', () => {
    expect(statusOf({ status: 'COMPLETED', flagged: 4 })).toEqual({ key: 'needs-you', label: '4 to review' });
  });

  it('maps an unfinished upload to needs-you "Upload not finished"', () => {
    expect(statusOf({ status: 'DRAFT', uploadIncomplete: true })).toEqual({ key: 'needs-you', label: 'Upload not finished' });
  });

  it('maps published versions to published with the version number', () => {
    expect(statusOf({ status: 'COMPLETED', publishedVersions: 2 })).toEqual({ key: 'published', label: 'Published v2' });
  });

  it('maps COMPLETED to ready', () => {
    expect(statusOf({ status: 'COMPLETED' })).toEqual({ key: 'ready', label: 'Ready' });
  });

  it('maps DRAFT to draft', () => {
    expect(statusOf({ status: 'DRAFT' })).toEqual({ key: 'draft', label: 'Draft' });
  });

  it('lets a failed run beat flagged frames', () => {
    expect(statusOf({ status: 'FAILED', flagged: 4 })).toEqual({ key: 'failed', label: 'Failed' });
  });
});
