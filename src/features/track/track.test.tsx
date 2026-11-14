import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import annotated from '@/test/fixtures/job-workspace-annotated.json';
import startedFixture from '@/test/fixtures/tracking-run-started.json';
import alreadyRunning from '@/test/fixtures/problem-already-running.json';
import models from '@/test/fixtures/tracking-models.json';
import { json, mockApi, type MockApi } from '@/test/mockApi.ts';
import { renderApp } from '@/test/renderApp.tsx';
import { polling } from './runs.ts';

const run = (over: Record<string, unknown> = {}) => ({ ...startedFixture, runId: '01RUN', ...over });

function workspace(over: Record<string, unknown> = {}) {
  return {
    ...annotated,
    workflow: {
      steps: { annotate: 'done', track: 'available', fix: 'locked', review: 'locked', train: 'locked' },
      unlockedUpTo: 'track',
      trackingOutOfDate: false,
    },
    video: { fileName: 'clip.mp4', width: 1280, height: 720, fps: 30, frameCount: 300 },
    ...over,
  };
}

interface Server {
  mock: MockApi;
  runs: Array<Record<string, unknown>>;
  starts: Array<{ key: string | null; body: unknown }>;
  cancels: string[];
}

function server(initialRuns: Array<Record<string, unknown>> = [], ws: unknown = workspace()): Server {
  const mock = mockApi();
  const s: Server = { mock, runs: [...initialRuns], starts: [], cancels: [] };
  mock.on('GET', '/api/v1/jobs', () => ({ items: [], total: 0, nextCursor: null }));
  mock.on('GET', '/api/v1/jobs/:id', () => ws);
  mock.on('GET', '/api/v1/catalog/tracking-models', () => models);
  mock.on('GET', '/api/v1/jobs/:id/tracking-runs', () => s.runs);
  mock.on('POST', '/api/v1/jobs/:id/tracking-runs', async (request) => {
    s.starts.push({ key: request.headers.get('idempotency-key'), body: await request.json() });
    const created = run();
    s.runs = [created];
    return json(created, 202);
  });
  mock.on('POST', '/api/v1/jobs/:id/tracking-runs/:run/cancel', (_request, params) => {
    s.cancels.push(params.run!);
    s.runs = s.runs.map((r) => ({ ...r, state: 'CANCELLING' }));
    return run({ state: 'CANCELLING' });
  });
  return s;
}

beforeEach(() => {
  polling.ms = 20;
});
afterEach(() => {
  polling.ms = 2000;
});

describe('the track step', () => {
  it('starts a run with the chosen model and shows it waiting', async () => {
    const s = server();
    await renderApp('/jobs/1001/track', s.mock);
    await screen.findByRole('option', { name: /Tiny/ }); // the model list arrives separately
    await userEvent.selectOptions(screen.getByLabelText('Model'), 'tiny');
    await userEvent.click(screen.getByRole('button', { name: 'Start tracking' }));
    expect(await screen.findByLabelText('Tracking run')).toBeInTheDocument();
    expect(screen.getByText('Waiting for a GPU worker')).toBeInTheDocument();
    expect(s.starts).toHaveLength(1);
    expect(s.starts[0]!.body).toEqual({ modelId: 'tiny' });
    expect(s.starts[0]!.key).toMatch(/[0-9a-f-]{36}/);
    expect(screen.getByRole('button', { name: 'Start tracking' })).toBeDisabled();
  });

  it('follows the run to the end without a reload, and offers the next step', async () => {
    const s = server();
    await renderApp('/jobs/1001/track', s.mock);
    await userEvent.click(await screen.findByRole('button', { name: 'Start tracking' }));
    await screen.findByText('Waiting for a GPU worker');

    s.runs = [run({ state: 'RUNNING', progress: 40, stage: 'tracking', currentFrame: 120, totalFrames: 300 })];
    expect(await screen.findByText('Tracking frame 120 of 300')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '40');

    s.runs = [run({ state: 'COMPLETED', progress: 100 })];
    expect(await screen.findByText('Tracking finished')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Check the results in Fix' })).toHaveAttribute('href', '/jobs/1001/fix');
    expect(screen.getByRole('button', { name: 'Track again' })).toBeEnabled();
  });

  it('shows the same run after a refresh, with Start disabled and a way to stop it', async () => {
    const s = server([run({ state: 'RUNNING', progress: 10, stage: 'tracking', currentFrame: 30, totalFrames: 300 })]);
    await renderApp('/jobs/1001/track', s.mock);
    expect(await screen.findByText('Tracking frame 30 of 300')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start tracking' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Stop' }));
    await waitFor(() => expect(s.cancels).toEqual(['01RUN']));
    expect(await screen.findByText('Stopping…')).toBeInTheDocument();
  });

  it('says where the run is in line', async () => {
    const s = server([run({ state: 'QUEUED', queuePosition: 3 })]);
    await renderApp('/jobs/1001/track', s.mock);
    expect(await screen.findByText('Waiting in line (3rd)')).toBeInTheDocument();
  });

  it('uses the real frame count, not a placeholder', async () => {
    await renderApp('/jobs/1001/track', server().mock);
    expect(await screen.findByText(/300 frames and 1 object will be tracked/)).toBeInTheDocument();
  });

  it('cannot start without a video, and says why', async () => {
    await renderApp('/jobs/1001/track', server([], workspace({ video: null })).mock);
    expect(await screen.findByText('Upload a video first.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start tracking' })).toBeDisabled();
  });

  it('shows why a run failed and allows another', async () => {
    const s = server([run({ state: 'FAILED', error: 'Tracking ran out of GPU memory.' })]);
    await renderApp('/jobs/1001/track', s.mock);
    expect(await screen.findByRole('alert')).toHaveTextContent('Tracking ran out of GPU memory.');
    expect(screen.getByRole('button', { name: 'Track again' })).toBeEnabled();
  });

  it('warns when the boxes changed since the last run', async () => {
    const ws = workspace({ workflow: { steps: { annotate: 'done', track: 'available' }, unlockedUpTo: 'track', trackingOutOfDate: true } });
    await renderApp('/jobs/1001/track', server([run({ state: 'COMPLETED' })], ws).mock);
    expect(await screen.findByText(/boxes changed since the last tracking run/)).toBeInTheDocument();
  });

  it('a second click after a failed start reuses the same idempotency key', async () => {
    const s = server();
    let attempts = 0;
    s.mock.on('POST', '/api/v1/jobs/:id/tracking-runs', async (request) => {
      attempts += 1;
      s.starts.push({ key: request.headers.get('idempotency-key'), body: await request.json() });
      if (attempts === 1) return json({ code: 'storage.unavailable', detail: 'Storage is temporarily unavailable.' }, 503);
      s.runs = [run()];
      return json(run(), 202);
    });
    await renderApp('/jobs/1001/track', s.mock);
    await userEvent.click(await screen.findByRole('button', { name: 'Start tracking' }));
    await screen.findByText(/Storage is temporarily unavailable/);
    await userEvent.click(screen.getByRole('button', { name: 'Start tracking' }));
    await screen.findByLabelText('Tracking run');
    expect(s.starts).toHaveLength(2);
    expect(s.starts[0]!.key).toBe(s.starts[1]!.key);
  });

  it('reports the conflict when a run is already in progress', async () => {
    const s = server();
    s.mock.on('POST', '/api/v1/jobs/:id/tracking-runs', () => json(alreadyRunning, 409));
    await renderApp('/jobs/1001/track', s.mock);
    await userEvent.click(await screen.findByRole('button', { name: 'Start tracking' }));
    expect(await screen.findByText(/already/i)).toBeInTheDocument();
  });
});
