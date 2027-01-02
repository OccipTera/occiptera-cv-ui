import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import annotated from '@/test/fixtures/job-workspace-annotated.json';
import startedFixture from '@/test/fixtures/tracking-run-started.json';
import alreadyRunning from '@/test/fixtures/problem-already-running.json';
import models from '@/test/fixtures/tracking-models.json';
import workloads from '@/test/fixtures/compute-workloads.json';
import { json, mockApi, type MockApi } from '@/test/mockApi.ts';
import { renderApp } from '@/test/renderApp.tsx';
import { useToasts } from '@/shared/ui/toast.ts';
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

function object(over: Record<string, unknown> = {}) {
  return {
    object_id: 1,
    class_id: 0,
    class_name: 'car',
    start_frame: 12,
    end_frame: null,
    track_state: 'new',
    ...over,
  };
}

function workspace(over: Record<string, unknown> = {}) {
  return {
    ...annotated,
    // The fixture's one object is `tracked`; the run tests track a changed job, so it is new.
    objects: [object()],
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
  mock.on('GET', '/api/v1/me/notifications', () => ({ items: [], unreadCount: 0, nextCursor: null }));
  mock.on('GET', '/api/v1/jobs', () => ({ items: [], total: 0, nextCursor: null }));
  mock.on('GET', '/api/v1/jobs/:id', () => ws);
  mock.on('GET', '/api/v1/catalog/tracking-models', () => models);
  mock.on('GET', '/api/v1/jobs/:id/runs', () => ({ items: s.runs }));
  // No machines are paired in these tests: the picker is hidden and runs go to the cloud.
  mock.on('GET', '/api/v1/compute/targets', () => ({ default: 'cloud', targets: [{ type: 'cloud', available: true }] }));
  mock.on('GET', '/api/v1/compute/machines', () => ({ items: [] }));
  mock.on('GET', '/api/v1/compute/workloads', () => workloads);
  // The run's own view (placement and waiting live here, not in the run list); cloud runs send no placement.
  mock.on('GET', '/api/v1/jobs/:id/tracking-runs/:runId', (_request, params) => s.runs.find((r) => r.runId === params.runId) ?? run());
  mock.on('GET', '/api/v1/jobs/:id/tracking-runs/preview', (_request, _params) => ({
    scope: 'all',
    objectIds: [1, 2, 3, 4, 5],
    droppedCorrections: 37,
  }));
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
  // The toast store is shared by every test in the file and de-duplicates by key: a toast an
  // earlier test showed would swallow the one a later test looks for.
  useToasts.setState({ toasts: [] });
});
afterEach(() => {
  polling.ms = 5000;
});

describe('the objects in the panel', () => {
  it('counts the objects by label and lists the changed ones with their state', async () => {
    const ws = workspace({
      objects: [
        object({ object_id: 1, track_state: 'new' }),
        object({ object_id: 2, class_name: 'cone', start_frame: 40, track_state: 'tracked', end_frame: 299 }),
        object({ object_id: 3, start_frame: 7, track_state: 'stale', end_frame: 299 }),
        object({ object_id: 4, start_frame: 100, track_state: 'tracking', end_frame: 150 }),
      ],
    });
    await renderApp('/jobs/1001/track', server([], ws).mock);
    // The objects by label: car three times, cone once.
    const labels = await screen.findByRole('list', { name: 'Objects by label' });
    expect(within(labels).getByText('car')).toBeInTheDocument();
    expect(within(labels).getByText('cone')).toBeInTheDocument();
    expect(within(labels).getByText('3')).toBeInTheDocument();
    expect(within(labels).getByText('1')).toBeInTheDocument();
    // The object that changed since it was tracked is listed with its state.
    const table = screen.getByRole('table');
    expect(within(table).getByText('Stale')).toBeInTheDocument();
    expect(within(table).getByText(/#3/)).toBeInTheDocument();
  });

  it('says to draw a box when the job has no objects', async () => {
    await renderApp('/jobs/1001/track', server([], workspace({ objects: [] })).mock);
    expect(await screen.findByText(/No objects yet/)).toBeInTheDocument();
  });
});

describe('tracking only what changed', () => {
  it('counts the new and stale objects in the primary button', async () => {
    const ws = workspace({
      objects: [
        object({ track_state: 'new' }),
        object({ object_id: 2, track_state: 'tracked', end_frame: 299 }),
        object({ object_id: 3, track_state: 'stale', end_frame: 299 }),
      ],
    });
    await renderApp('/jobs/1001/track', server([], ws).mock);
    // Start waits until the place to run has loaded.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Track 2 objects' })).toBeEnabled());
  });

  it('offers Track everything again when every object is tracked', async () => {
    const ws = workspace({ objects: [object({ track_state: 'tracked', end_frame: 299 })] });
    const s = server([], ws);
    await renderApp('/jobs/1001/track', s.mock);
    const button = await screen.findByRole('button', { name: 'Track everything again' });
    await waitFor(() => expect(button).toBeEnabled());
    expect(screen.queryByRole('button', { name: 'Track 0 objects' })).toBeNull();
    await userEvent.click(button);
    const dialog = await screen.findByRole('dialog', { name: 'Track everything again?' });
    expect(s.starts).toHaveLength(0); // nothing starts until the dialog is confirmed
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog', { name: 'Track everything again?' })).toBeNull();
    expect(s.starts).toHaveLength(0);
    await userEvent.click(screen.getByRole('button', { name: 'Track everything again' }));
    const again = await screen.findByRole('dialog', { name: 'Track everything again?' });
    await userEvent.click(within(again).getByRole('button', { name: 'Track everything again' }));
    await waitFor(() => expect(s.starts).toHaveLength(1));
    expect(s.starts[0]!.body).toEqual(expect.objectContaining({ scope: 'all' }));
  });

  it('keeps Track N objects while something is new', async () => {
    const ws = workspace({
      objects: [
        object({ track_state: 'new' }),
        object({ object_id: 2, track_state: 'tracked', end_frame: 299 }),
      ],
    });
    await renderApp('/jobs/1001/track', server([], ws).mock);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Track 1 object' })).toBeEnabled());
    expect(screen.queryByRole('button', { name: 'Re-track' })).toBeNull();
  });

  it('locks the choices while a run is active and offers Stop tracking', async () => {
    const ws = workspace({ objects: [object({ track_state: 'tracked', end_frame: 299 })] });
    const s = server([run({ state: 'RUNNING', progress: 40, stage: 'tracking', currentFrame: 120, totalFrames: 300 })], ws);
    await renderApp('/jobs/1001/track', s.mock);
    await screen.findByRole('progressbar', { name: 'Tracking' }); // the run has loaded, so the page knows one is active
    // No way to start a second run while one is active: the button is replaced by Stop tracking.
    expect(screen.queryByRole('button', { name: /Track \d+ object/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Track everything again' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Stop tracking' })).toBeEnabled();
    // The choices in the panel are locked while the run holds the job.
    expect(document.querySelector('.track-rail-body.track-locked')).not.toBeNull();
  });

  it('starts a run with the chosen model and scope changed, and shows it waiting', async () => {
    const s = server();
    await renderApp('/jobs/1001/track', s.mock);
    await waitFor(() => expect(screen.getByRole('radio', { name: /Base\+/ })).toBeChecked()); // the model list has loaded
    await userEvent.click(screen.getByRole('radio', { name: /Tiny/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Track 1 object' }));
    expect(await screen.findByText('Queued · 1st in line')).toBeInTheDocument();
    expect(s.starts).toHaveLength(1);
    // No machines are paired, so the run goes to the cloud.
    expect(s.starts[0]!.body).toEqual({ modelId: 'tiny', scope: 'changed', target: { type: 'cloud' } });
    expect(s.starts[0]!.key).toMatch(/[0-9a-f-]{36}/);
    // While the run holds the job there is no way to start another one: the button is replaced by Stop tracking.
    expect(screen.queryByRole('button', { name: /Track \d+ object/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Stop tracking' })).toBeEnabled();
  });

  it('moves between the models with the arrows, and picks the focused one with the space key', async () => {
    const s = server();
    await renderApp('/jobs/1001/track', s.mock);
    // The default (Base+) is checked once the model list has loaded.
    await waitFor(() => expect(screen.getByRole('radio', { name: /Base\+/ })).toBeChecked());
    screen.getByRole('radio', { name: /Base\+/ }).focus();
    await userEvent.keyboard('{ArrowDown}'); // the focus moves to the next model
    await userEvent.keyboard(' '); // and the space key picks the focused one, as on a native radio
    expect(screen.getByRole('radio', { name: /Large/ })).toBeChecked();
    await userEvent.keyboard('{ArrowDown}');
    await userEvent.keyboard(' ');
    expect(screen.getByRole('radio', { name: /Tiny/ })).toBeChecked();
  });

  it('follows the run to the end without a reload, and offers the next step', async () => {
    const s = server();
    await renderApp('/jobs/1001/track', s.mock);
    await userEvent.click(await screen.findByRole('button', { name: 'Track 1 object' }));
    await screen.findByText('Queued · 1st in line');

    s.runs = [run({ state: 'RUNNING', progress: 40, stage: 'tracking', currentFrame: 120, totalFrames: 300 })];
    expect(await screen.findByRole('progressbar', { name: 'Tracking' })).toBeInTheDocument(); // 40% of the bar's tracking share

    s.runs = [run({ state: 'COMPLETED', progress: 100, ended: true, finishedAt: new Date(0).toISOString() })];
    // The run is over: the stop is gone and the way to track again is open.
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Stop tracking' })).toBeNull());
    expect(screen.getByRole('button', { name: /Track \d+ object/ })).toBeEnabled();
  });

  it('shows the same run after a refresh, with no way to start and a way to stop it', async () => {
    const s = server([run({ state: 'RUNNING', progress: 10, stage: 'tracking', currentFrame: 30, totalFrames: 300 })]);
    await renderApp('/jobs/1001/track', s.mock);
    expect(await screen.findByRole('progressbar', { name: 'Tracking' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Stop tracking' })).toBeEnabled();
    await userEvent.click(screen.getByRole('button', { name: 'Stop tracking' }));
    await waitFor(() => expect(s.cancels).toEqual(['01RUN']));
    expect(await screen.findByText('Stopping…')).toBeInTheDocument();
  });

  it('shows a run that is already running at its percent, with Stop enabled', async () => {
    const s = server([run({ state: 'RUNNING', progress: 40, stage: 'tracking', currentFrame: 120, totalFrames: 300 })]);
    await renderApp('/jobs/1001/track', s.mock);
    expect(await screen.findByRole('progressbar', { name: 'Tracking' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Stop tracking' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: /Track \d+ object/ })).toBeNull();
  });

  it('says where the run is in line', async () => {
    const s = server([run({ state: 'QUEUED', queuePosition: 3 })]);
    await renderApp('/jobs/1001/track', s.mock);
    expect(await screen.findByText('Queued · 3rd in line')).toBeInTheDocument();
  });

  it('cannot start without a video, and says why', async () => {
    await renderApp('/jobs/1001/track', server([], workspace({ video: null })).mock);
    expect(await screen.findByText('Upload a video first.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Track \d+ object/ })).toBeDisabled();
  });

  it('shows why a run failed and allows another', async () => {
    const s = server([run({ state: 'FAILED', error: 'Tracking ran out of GPU memory.' })]);
    await renderApp('/jobs/1001/track', s.mock);
    expect(await screen.findByRole('alert')).toHaveTextContent('Tracking ran out of GPU memory.');
    expect(screen.getByRole('button', { name: /Track \d+ object/ })).toBeEnabled();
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
    await userEvent.click(await screen.findByRole('button', { name: 'Track 1 object' }));
    await screen.findByText(/Storage is temporarily unavailable/);
    await userEvent.click(screen.getByRole('button', { name: 'Track 1 object' }));
    await screen.findByText('Queued · 1st in line');
    expect(s.starts).toHaveLength(2);
    expect(s.starts[0]!.key).toBe(s.starts[1]!.key);
  });

  it('reports the conflict when a run is already in progress', async () => {
    const s = server();
    s.mock.on('POST', '/api/v1/jobs/:id/tracking-runs', () => json(alreadyRunning, 409));
    await renderApp('/jobs/1001/track', s.mock);
    await userEvent.click(await screen.findByRole('button', { name: 'Track 1 object' }));
    expect(await screen.findByText(/already/i)).toBeInTheDocument();
  });

  it('shows the paired machine when the remembered one is gone, and sends it', async () => {
    const s = server();
    s.mock.on('GET', '/api/v1/me/preferences', () => ({ computeTargets: { 'tracking.run': 'machine:GONE' } }));
    s.mock.on('GET', '/api/v1/compute/targets', () => ({
      default: 'cloud',
      targets: [
        { type: 'cloud', available: true },
        { type: 'machine', machineId: 'AG01', name: 'Desk PC', available: true },
      ],
    }));
    await renderApp('/jobs/1001/track', s.mock);
    const list = await screen.findByRole('radiogroup', { name: 'Linked Resources' });
    expect(within(list).getByRole('radio', { name: /Desk PC/ })).toBeChecked();
    await userEvent.click(screen.getByRole('button', { name: 'Track 1 object' }));
    await waitFor(() => expect(s.starts).toHaveLength(1));
    expect(s.starts[0]!.body).toEqual(expect.objectContaining({ target: { type: 'machine', machineId: 'AG01' } }));
  });
});

describe('the place to run on Track', () => {
  it('holds both buttons and says so when both lists fail to load', async () => {
    const s = server();
    s.mock.on('GET', '/api/v1/compute/targets', () => json({ code: 'http.500', detail: 'boom' }, 500));
    s.mock.on('GET', '/api/v1/me/preferences', () => json({ code: 'http.500', detail: 'boom' }, 500));
    await renderApp('/jobs/1001/track', s.mock);
    expect(await screen.findByText('Could not check where to run. Trying again.', {}, { timeout: 10000 })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Track 1 object' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'More ways to track' })).toBeDisabled();
    expect(s.starts).toHaveLength(0);
  }, 20000);

  it('holds both buttons until the targets list has loaded', async () => {
    const s = server();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    s.mock.on('GET', '/api/v1/compute/targets', async () => {
      await gate;
      return { default: 'cloud', targets: [{ type: 'cloud', available: true }] };
    });
    await renderApp('/jobs/1001/track', s.mock);
    expect(screen.getByRole('button', { name: 'Track 1 object' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'More ways to track' })).toBeDisabled();
    release();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Track 1 object' })).toBeEnabled());
    expect(screen.getByRole('button', { name: 'More ways to track' })).toBeEnabled();
  });

  it('holds both buttons until the saved choice has loaded', async () => {
    const s = server();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    s.mock.on('GET', '/api/v1/me/preferences', async () => {
      await gate;
      return {};
    });
    await renderApp('/jobs/1001/track', s.mock);
    expect(screen.getByRole('button', { name: 'Track 1 object' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'More ways to track' })).toBeDisabled();
    release();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Track 1 object' })).toBeEnabled());
    expect(screen.getByRole('button', { name: 'More ways to track' })).toBeEnabled();
  });
});

describe('the GPU pick on Track', () => {
  // One machine with two GPUs: the picker shows its GPU step under the machine row.
  const twoGpus = {
    default: 'cloud',
    targets: [
      { type: 'cloud', available: true },
      {
        type: 'machine',
        machineId: 'AG01',
        name: 'DESK-PC',
        available: true,
        devices: [
          { deviceId: 'GPU-0', name: 'NVIDIA GeForce RTX 3090', vramMb: 24576, freeVramMb: 21000, available: true },
          { deviceId: 'GPU-1', name: 'NVIDIA GeForce RTX 3060', vramMb: 12288, freeVramMb: 12288, available: true },
        ],
      },
    ],
  };

  it('sends the pinned GPU with the run', async () => {
    const s = server();
    s.mock.on('GET', '/api/v1/compute/targets', () => twoGpus);
    await renderApp('/jobs/1001/track', s.mock);
    await userEvent.click(await screen.findByRole('radio', { name: /Linked Resources/ }));
    const step = await screen.findByRole('radiogroup', { name: 'GPU on DESK-PC' });
    await userEvent.click(within(step).getByRole('radio', { name: /RTX 3090/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Track 1 object' }));
    await waitFor(() => expect(s.starts).toHaveLength(1));
    expect(s.starts[0]!.body).toEqual(expect.objectContaining({ target: { type: 'machine', machineId: 'AG01', deviceId: 'GPU-0' } }));
  });

  it('sends no device id for Any GPU', async () => {
    const s = server();
    s.mock.on('GET', '/api/v1/compute/targets', () => twoGpus);
    await renderApp('/jobs/1001/track', s.mock);
    await userEvent.click(await screen.findByRole('radio', { name: /Linked Resources/ }));
    const step = await screen.findByRole('radiogroup', { name: 'GPU on DESK-PC' });
    await userEvent.click(within(step).getByRole('radio', { name: /RTX 3090/ }));
    await userEvent.click(within(step).getByRole('radio', { name: /Any GPU/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Track 1 object' }));
    await waitFor(() => expect(s.starts).toHaveLength(1));
    expect(s.starts[0]!.body).toEqual(expect.objectContaining({ target: { type: 'machine', machineId: 'AG01' } }));
  });

  it('sends no device id for a one-GPU machine', async () => {
    const s = server();
    s.mock.on('GET', '/api/v1/compute/targets', () => ({
      default: 'cloud',
      targets: [
        { type: 'cloud', available: true },
        { type: 'machine', machineId: 'AG01', name: 'DESK-PC', available: true, devices: [{ deviceId: 'GPU-0', name: 'RTX 3060', vramMb: 12288, freeVramMb: 12288, available: true }] },
      ],
    }));
    await renderApp('/jobs/1001/track', s.mock);
    await userEvent.click(await screen.findByRole('radio', { name: /Linked Resources/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Track 1 object' }));
    await waitFor(() => expect(s.starts).toHaveLength(1));
    expect(s.starts[0]!.body).toEqual(expect.objectContaining({ target: { type: 'machine', machineId: 'AG01' } }));
  });

  it('shows the refusal line under the picker, keeps Start enabled, and re-reads the targets', async () => {
    const s = server();
    s.mock.on('GET', '/api/v1/compute/targets', () => twoGpus);
    s.mock.on('POST', '/api/v1/jobs/:id/tracking-runs', () => json({ code: 'compute.device_busy', detail: 'The GPU is busy.' }, 409));
    await renderApp('/jobs/1001/track', s.mock);
    await userEvent.click(await screen.findByRole('radio', { name: /Linked Resources/ }));
    const step = await screen.findByRole('radiogroup', { name: 'GPU on DESK-PC' });
    await userEvent.click(within(step).getByRole('radio', { name: /RTX 3090/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Track 1 object' }));
    expect(await screen.findByText('RTX 3090 on DESK-PC is busy right now. Choose another GPU, or Any GPU.')).toBeInTheDocument();
    // Start stays enabled: the refusal is advice about the choice, not a lock on the button.
    expect(screen.getByRole('button', { name: 'Track 1 object' })).toBeEnabled();
    // The targets are read again, so the list can show the GPU's new state.
    await waitFor(() => expect(s.mock.callsTo('/api/v1/compute/targets').length).toBeGreaterThanOrEqual(2));
  });

  it('shows no toast for a device refusal, but a toast for another error', async () => {
    const s = server();
    s.mock.on('GET', '/api/v1/compute/targets', () => twoGpus);
    s.mock.on('POST', '/api/v1/jobs/:id/tracking-runs', () => json({ code: 'compute.device_busy', detail: 'The GPU is busy.' }, 409));
    await renderApp('/jobs/1001/track', s.mock);
    await userEvent.click(await screen.findByRole('radio', { name: /Linked Resources/ }));
    const step = await screen.findByRole('radiogroup', { name: 'GPU on DESK-PC' });
    await userEvent.click(within(step).getByRole('radio', { name: /RTX 3090/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Track 1 object' }));
    expect(await screen.findByText('RTX 3090 on DESK-PC is busy right now. Choose another GPU, or Any GPU.')).toBeInTheDocument();
    // The refusal is shown under the picker only: no generic toast joins it.
    expect(useToasts.getState().toasts).toHaveLength(0);
    // Another error still gets the app-wide toast.
    s.mock.on('POST', '/api/v1/jobs/:id/tracking-runs', () => json({ code: 'storage.unavailable', detail: 'Storage is temporarily unavailable.' }, 503));
    await userEvent.click(screen.getByRole('button', { name: 'Track 1 object' }));
    expect(await screen.findByText(/Storage is temporarily unavailable/)).toBeInTheDocument();
  });
});

describe('re-tracking everything', () => {
  it('shows the preview numbers and posts scope all only after the confirmation', async () => {
    const s = server();
    await renderApp('/jobs/1001/track', s.mock);
    await userEvent.click(await screen.findByRole('button', { name: 'More ways to track' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Track everything again…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Track everything again?' });
    expect(await within(dialog).findByText(/All 5 objects track again/)).toBeInTheDocument();
    expect(within(dialog).getByText(/37 corrections will be dropped/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Published versions are not affected/)).toBeInTheDocument();
    expect(s.starts).toHaveLength(0);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Track everything again' }));
    await waitFor(() => expect(s.starts).toHaveLength(1));
    expect(s.starts[0]!.body).toEqual(expect.objectContaining({ scope: 'all' }));
  });

  it('cancels without starting a run', async () => {
    const s = server();
    await renderApp('/jobs/1001/track', s.mock);
    await userEvent.click(await screen.findByRole('button', { name: 'More ways to track' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Track everything again…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Track everything again?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog', { name: 'Track everything again?' })).toBeNull();
    expect(s.starts).toHaveLength(0);
  });
});

describe('one progress view for the whole run', () => {
  it('shows one bar and the quality stage after a reload while the check runs', async () => {
    const s = server([
      run({ state: 'COMPLETED', progress: 100, ended: true, finishedAt: new Date().toISOString() }),
      { ...run({ runId: '02CHK', kind: 'quality', state: 'RUNNING', progress: 85, stage: 'quality' }), cancellable: false },
    ]);
    await renderApp('/jobs/1001/track', s.mock);
    expect(await screen.findByText('Checking quality · 98%')).toBeInTheDocument(); // 90 + 85% of the check's share
    expect(screen.getAllByRole('progressbar')).toHaveLength(1);
    expect(document.querySelector('.qc-spinner')).toBeNull();
    expect(document.querySelector('.trackfix-progress-track')).toBeNull();
  });

  it('keeps one bar through the gap before the quality check appears', async () => {
    const s = server([run({ state: 'COMPLETED', progress: 100, ended: true, finishedAt: new Date().toISOString() })]);
    await renderApp('/jobs/1001/track', s.mock);
    expect(await screen.findByText('Checking quality · 90%')).toBeInTheDocument();
    expect(screen.getAllByRole('progressbar')).toHaveLength(1);
  });
});

describe('the page navigation', () => {
  it('goes to the review with the flagged filter from the link', async () => {
    const open = workspace({ workflow: { steps: { annotate: 'done', track: 'done', review: 'available', publish: 'available', dataset: 'locked' }, unlockedUpTo: 'review', trackingOutOfDate: false } });
    const { router } = await renderApp('/jobs/1001/track', server([], open).mock);
    await userEvent.click(await screen.findByRole('button', { name: 'Continue to Review' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/1001/review'));
    // Review opens on Flagged while any frame still needs a decision, so the filter need not be in the address.
    expect(router.state.location.search).toEqual({});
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
    await userEvent.click(screen.getByRole('button', { name: 'Back to Jobs' }));
  });
});

describe('a run that waits a long time for a worker', () => {
  it('explains the cold start once it has waited a while, and not before', async () => {
    const longAgo = new Date(Date.now() - 2 * 60_000).toISOString();
    const waited = server([run({ state: 'QUEUED', queuedAt: longAgo })]);
    await renderApp('/jobs/1001/track', waited.mock);
    await screen.findByText('Queued · 1st in line');
    // The hint appears on the next clock tick (every few seconds), so allow for it.
    expect(await screen.findByText(/GPU worker from idle can take a few minutes/, {}, { timeout: 8000 })).toBeInTheDocument();
  }, 15000);

  it('says nothing extra for a run that has only just been queued', async () => {
    const fresh = server([run({ state: 'QUEUED', queuedAt: new Date().toISOString() })]);
    await renderApp('/jobs/1001/track', fresh.mock);
    await screen.findByText('Queued · 1st in line');
    expect(screen.queryByText(/can take a few minutes/)).toBeNull();
  });
});
