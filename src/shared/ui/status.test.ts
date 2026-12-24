import { describe, expect, it } from 'vitest';
import { statusOf } from './status.ts';

describe('statusOf with an upload running in this tab', () => {
  it('shows the upload percent while bytes are sending', () => {
    expect(statusOf({ status: 'DRAFT', upload: { phase: 'uploading', percent: 43 } })).toEqual({ key: 'running', label: 'Uploading 43%' });
  });

  it('says just Uploading when nothing has been sent yet', () => {
    expect(statusOf({ status: 'DRAFT', upload: { phase: 'uploading', percent: 0 } })).toEqual({ key: 'running', label: 'Uploading' });
  });

  it('rounds the percent and never shows 100 while the upload runs', () => {
    expect(statusOf({ status: 'DRAFT', upload: { phase: 'uploading', percent: 42.6 } })).toEqual({ key: 'running', label: 'Uploading 43%' });
    expect(statusOf({ status: 'DRAFT', upload: { phase: 'uploading', percent: 100 } })).toEqual({ key: 'running', label: 'Uploading 99%' });
  });

  it('shows Checking video once every byte has been sent', () => {
    expect(statusOf({ status: 'DRAFT', upload: { phase: 'verifying', percent: 100 } })).toEqual({ key: 'running', label: 'Checking video' });
  });

  it('wins over the upload-incomplete line while the upload runs', () => {
    expect(statusOf({ status: 'DRAFT', uploadIncomplete: true, upload: { phase: 'uploading', percent: 43 } })).toEqual({ key: 'running', label: 'Uploading 43%' });
  });

  it('leaves the failed, cancelled, queued and active statuses alone', () => {
    expect(statusOf({ status: 'FAILED', upload: { phase: 'uploading', percent: 43 } })).toEqual({ key: 'failed', label: 'Failed' });
    expect(statusOf({ status: 'CANCELLED', upload: { phase: 'uploading', percent: 43 } })).toEqual({ key: 'stopped', label: 'Stopped' });
    expect(statusOf({ status: 'QUEUED', upload: { phase: 'uploading', percent: 43 } })).toEqual({ key: 'queued', label: 'Queued' });
    expect(statusOf({ status: 'TRACKING', percent: 42, upload: { phase: 'uploading', percent: 43 } })).toEqual({ key: 'running', label: 'Tracking 42%' });
  });
});