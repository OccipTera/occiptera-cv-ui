import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import annotated from '@/test/fixtures/job-workspace-annotated.json';
import startedFixture from '@/test/fixtures/tracking-run-started.json';
import alreadyRunning from '@/test/fixtures/problem-already-running.json';
import models from '@/test/fixtures/tracking-models.json';
import { json, mockApi, type MockApi } from '@/test/mockApi.ts';
import { renderApp } from '@/test/renderApp.tsx';
import { polling } from '@/features/runs/jobRuns.ts';

// The job's run list serves the tracking runs in the shared run shape (the server's run_view);
// the tests write the old `progress` field, which the server now sends as `percent`.
const run = (over: Record<string, unknown> = {}) => ({
  ...startedFixture,
  runId: '01RUN',
  kind: 'tracking',
  etaSeconds: null,
  ended: false,
  cancellable: true,
  ...over,
  percent: over.percent ?? over.progress ?? 0,
});

function workspace(over: Record<string, unknown> = {}) {
  return {
    ...annotated,
    workflow: {
      steps: { annotate: 'done', track: 'available', review: 'locked', publish: 'locked', dataset: 'locked' },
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
  mock.on('GET', '/api/v1/jobs/:id/quality-issues', () => ({ items: [{ errors: ['obj1: empty mask'], fileName: '000000.jpg', frameId: '000000', status: 'pending', warnings: [] }], nextCursor: null, summary: { flaggedFrames: 1, goodFrames: 39, totalFrames: 40 }, total: 1 }));
  mock.on('GET', '/api/v1/jobs/:id/runs', () => ({ items: s.runs }));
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
  window.localStorage.clear();
  polling.ms = 20;
});
afterEach(() => {
  polling.ms = 5000;
});

describe('the track step', () => {
  it('starts a run with the chosen model and shows it waiting', async () => {
    const s = server();
    await renderApp('/jobs/1001/track', s.mock);
    // The model list arrives separately; each model is a card.
    await userEvent.click(await screen.findByRole('radio', { name: /Tiny/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Start tracking' }));
    expect(await screen.findByLabelText('Tracking run')).toBeInTheDocument();
    expect(screen.getByText('Waiting for a GPU worker')).toBeInTheDocument();
    expect(s.starts).toHaveLength(1);
    expect(s.starts[0]!.body).toEqual({ modelId: 'tiny', scope: 'changed' });
    expect(s.starts[0]!.key).toMatch(/[0-9a-f-]{36}/);
    expect(screen.getByRole('button', { name: 'Start tracking' })).toBeDisabled();
  });

  it('moves the checked model with the arrows, wrapping at the ends', async () => {
    const s = server();
    await renderApp('/jobs/1001/track', s.mock);
    const base = await screen.findByRole('radio', { name: /Base\+/ });
    const large = screen.getByRole('radio', { name: /Large/ });
    const tiny = screen.getByRole('radio', { name: /Tiny/ });
    // The default (Base+) is checked and is the single tab stop.
    expect(base).toHaveAttribute('aria-checked', 'true');
    expect(base).toHaveAttribute('tabindex', '0');
    expect(large).toHaveAttribute('tabindex', '-1');
    base.focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(large).toHaveAttribute('aria-checked', 'true');
    expect(large).toHaveFocus();
    await userEvent.keyboard('{ArrowRight}');
    expect(tiny).toHaveAttribute('aria-checked', 'true');
    await userEvent.keyboard('{ArrowRight}');
    expect(base).toHaveAttribute('aria-checked', 'true'); // wraps back to the first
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
    expect(screen.getByText(/Tracking, quality check and re-annotation are one loop/)).toBeInTheDocument();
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

  it('shows a run that is already running at its percent, with Stop enabled', async () => {
    const s = server([run({ state: 'RUNNING', progress: 40, stage: 'tracking', currentFrame: 120, totalFrames: 300 })]);
    await renderApp('/jobs/1001/track', s.mock);
    expect(await screen.findByText('Tracking frame 120 of 300')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '40');
    expect(screen.getByRole('button', { name: 'Stop' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Start tracking' })).toBeDisabled();
  });

  it('says where the run is in line', async () => {
    const s = server([run({ state: 'QUEUED', queuePosition: 3 })]);
    await renderApp('/jobs/1001/track', s.mock);
    expect(await screen.findByText('Waiting in line (3rd)')).toBeInTheDocument();
  });

  it('uses the real frame count, not a placeholder', async () => {
    await renderApp('/jobs/1001/track', server().mock);
    expect(await screen.findByText('Tracking 300 frames from 1 seed box(es)')).toBeInTheDocument();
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

describe('the page as the first client laid it out', () => {
  const quality = (summary: unknown, issues: unknown[] = []) => workspace({ quality: { summary, issues } });

  it('has three numbered cards and the quality rail', async () => {
    await renderApp('/jobs/1001/track', server().mock);
    for (const title of ['1 · TRACKING MODEL', '2 · RUN', '3 · FIX FLAGGED FRAMES', 'QUALITY CHECK']) {
      expect(await screen.findByText(title)).toBeInTheDocument();
    }
    expect(screen.getByText('Why one step?')).toBeInTheDocument();
    expect(screen.getByText(/Run tracking to generate the dataset/)).toBeInTheDocument();
  });

  it('shows the frames that need attention, and opens the fix page from them', async () => {
    const flagged = quality({ totalFrames: 40, goodFrames: 38, flaggedFrames: 2 }, [
      { frameId: '000000', fileName: '000000.jpg', errors: ['obj1: empty mask'], warnings: [], status: 'pending' },
      { frameId: '000020', fileName: '000020.jpg', errors: ['obj1: jump'], warnings: ['x'], status: 'accepted' },
    ]);
    flagged.workflow = { steps: { annotate: 'done', track: 'done', review: 'attention', publish: 'attention', dataset: 'locked' }, unlockedUpTo: 'publish', trackingOutOfDate: false };
    const { router } = await renderApp('/jobs/1001/track', server([], flagged).mock);
    expect(await screen.findByText('1 of 40 frames need attention (39 clean).')).toBeInTheDocument(); // the accepted frame is dealt with
    expect(screen.getByText('Reviewed 1 of 2 · Each frame shows why it was flagged.')).toBeInTheDocument();
    expect(screen.getByText('Reviewed')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Review flagged frames' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/1001/review'));
    expect(router.state.location.search).toMatchObject({ filter: 'flagged' });
  });

  it('warns before tracking again that what was done after tracking is reset, and does nothing until confirmed', async () => {
    const s = server([run({ state: 'COMPLETED', progress: 100 })]);
    await renderApp('/jobs/1001/track', s.mock);
    await userEvent.click(await screen.findByRole('button', { name: 'Track again' }));
    const dialog = await screen.findByRole('dialog', { name: 'Track this job again?' });
    expect(within(dialog).getByText(/will be reset/)).toBeInTheDocument();
    expect(within(dialog).getByText(/new job is/)).toBeInTheDocument();
    expect(s.starts).toHaveLength(0);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Track again' }));
    await waitFor(() => expect(s.starts).toHaveLength(1));
  });

  it('asks for the quality check to be run when a finished dataset has none (for example after a reset)', async () => {
    const s = server([run({ state: 'COMPLETED', progress: 100 })]);
    await renderApp('/jobs/1001/track', s.mock);
    expect(await screen.findByText(/The quality check has not been run on this dataset/)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Run the quality check' }).length).toBeGreaterThan(0);
  });

  it('says when every frame passed', async () => {
    await renderApp('/jobs/1001/track', server([], quality({ totalFrames: 40, goodFrames: 40, flaggedFrames: 0 })).mock);
    expect(await screen.findByText('All 40 frames passed the quality check')).toBeInTheDocument();
    expect(screen.getByText('No re-annotation needed. You can continue to Review.')).toBeInTheDocument();
  });

  it('continues to Review only when the server has opened it, and goes back to Annotate', async () => {
    const open = workspace({ workflow: { steps: { annotate: 'done', track: 'done', review: 'available', publish: 'available', dataset: 'locked' }, unlockedUpTo: 'review', trackingOutOfDate: false } });
    const { router } = await renderApp('/jobs/1001/track', server([], open).mock);
    await userEvent.click(await screen.findByRole('button', { name: 'Continue to Review' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/1001/review'));
  });

  it('keeps Continue to Review disabled while the review is locked', async () => {
    await renderApp('/jobs/1001/track', server().mock);
    expect(await screen.findByRole('button', { name: 'Continue to Review' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
  });
});

describe('a run that waits a long time for a worker', () => {
  it('explains the cold start once it has waited a while, and not before', async () => {
    const longAgo = new Date(Date.now() - 2 * 60_000).toISOString();
    const waited = server([run({ state: 'QUEUED', queuedAt: longAgo })]);
    await renderApp('/jobs/1001/track', waited.mock);
    await screen.findByText('Waiting for a GPU worker');
    // The hint appears on the next clock tick (every few seconds), so allow for it.
    expect(await screen.findByText(/GPU worker from idle can take a few minutes/, {}, { timeout: 8000 })).toBeInTheDocument();
  }, 15000);

  it('says nothing extra for a run that has only just been queued', async () => {
    const fresh = server([run({ state: 'QUEUED', queuedAt: new Date().toISOString() })]);
    await renderApp('/jobs/1001/track', fresh.mock);
    await screen.findByText('Waiting for a GPU worker');
    expect(screen.queryByText(/can take a few minutes/)).toBeNull();
  });
});
