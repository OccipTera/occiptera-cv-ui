// Real-browser check of the local-compute flow: add a machine, pick Linked Resources and one machine on Track,
// see the run wait for the machine, then move it to the cloud with "Run in the cloud instead".
import { launch } from './browser.mjs';
import fs from 'node:fs';

const FIX = new URL('../src/test/fixtures/', import.meta.url);
const fx = (name) => JSON.parse(fs.readFileSync(new URL(name, FIX), 'utf8'));

const machineId = 'AG01J0000000000000000FIXED';
const machine = fx('machines-list.json').items[0];

// What the server knows about the machine and the run.
const state = {
  machines: [], // empty until the connector pairs
  paired: false,
  starts: [],
  retargets: 0,
  // The saved where-to-run choices the app PATCHes to /me/preferences, and the start refusal the GPU flow asks for.
  savedBodies: [],
  computeTargets: {},
  refuseStart: false,
  // The run: queued on the machine until it is retargeted to the cloud.
  run: {
    runId: 'r1', jobId: '1001', kind: 'tracking', state: 'QUEUED', percent: 0, stage: null,
    currentFrame: null, totalFrames: null, queuePosition: 1, queuedAt: new Date().toISOString(),
    startedAt: null, finishedAt: null, error: null, cancellable: true, etaSeconds: null, ended: false,
    placement: { type: 'machine', machineId, machineName: machine.name, requested: machineId },
    waiting: { reason: 'offline', since: new Date().toISOString() },
  },
};

const objectRow = (id) => ({ object_id: id, class_id: 0, class_name: 'car', start_frame: 0, initial_bbox: { x1: 10, y1: 10, x2: 60, y2: 50 }, reanchors: [], track_state: 'new' });

const workspace = () => {
  const w = fx('job-workspace-annotated.json');
  w.video = { fileName: 'clip.webm', width: 640, height: 360, fps: 30, frameCount: 90 };
  w.media = { videoUrl: '/api/v1/jobs/1001/video' };
  w.objects = [objectRow(1)];
  w.workflow = {
    steps: { annotate: 'done', track: 'available', review: 'available', publish: 'available', dataset: 'locked' },
    unlockedUpTo: 'publish', trackingOutOfDate: false, objectsTotal: 1, objectsTracked: 0, objectsToTrack: 1,
    flaggedPending: 0, versions: 0, publishBlockers: [],
  };
  w.quality = {};
  return w;
};

const targets = {
  default: 'cloud',
  targets: [
    { type: 'cloud', available: true },
    { type: 'machine', machineId, name: machine.name, available: true },
    { type: 'machine', machineId: 'AG02STUDIO', name: 'Studio', available: true },
    { type: 'machine', machineId: 'AG03LAB', name: 'Lab box', available: false, reason: 'update_required' },
  ],
};

const json = (route, body, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });

const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1800, height: 1150 } });
await page.addInitScript(() => localStorage.setItem('onboarding_done', '1'));
const problems = [];
page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));

await page.route('**/config.json', (r) => json(r, {
  apiBaseUrl: 'http://api.test',
  connectorDownloadUrl: 'https://connector.example.com/OccipLabConnectorSetup.exe',
  connectorDocsUrl: 'https://docs.example.com/connector',
}));
await page.route('http://api.test/**', async (route) => {
  const url = new URL(route.request().url());
  const p = url.pathname;
  const m = route.request().method();
  if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
  if (p === '/api/v1/auth/config') return json(route, { mode: 'disabled' });
  if (p === '/api/v1/me') return json(route, { userId: 1, displayName: 'Test User', status: 'active' });
  if (p === '/api/v1/me/preferences') {
    if (m === 'PATCH') {
      const body = route.request().postDataJSON();
      state.savedBodies.push(body);
      state.computeTargets = { ...state.computeTargets, ...(body.computeTargets ?? {}) };
      return json(route, { computeTargets: state.computeTargets });
    }
    return json(route, { computeTargets: state.computeTargets });
  }
  if (p === '/api/v1/me/notifications') return json(route, { items: [], unreadCount: 0, nextCursor: null });
  if (p === '/api/v1/me/activity') return json(route, { items: [], recent: [], activitySeenAt: null });
  if (p === '/health/ready') return json(route, { status: 'ready' });
  if (p === '/api/v1/jobs' && m === 'GET') return json(route, { items: [], total: 0, nextCursor: null });
  if (p === '/api/v1/jobs/1001' && m === 'GET') return json(route, workspace());
  if (p === '/api/v1/catalog/tracking-models') return json(route, fx('tracking-models.json'));
  // The compute routes.
  if (p === '/api/v1/compute/machines') return json(route, { items: state.machines });
  if (p === '/api/v1/compute/targets') return json(route, targets);
  if (p === '/api/v1/compute/workloads') return json(route, fx('compute-workloads.json'));
  if (p === '/api/v1/compute/pairing-codes' && m === 'POST') {
    // Pairing the code connects the machine on the next list read.
    state.paired = true;
    state.machines = [machine];
    return json(route, { code: 'PAIR-1234', command: 'occiplab-connector pair PAIR-1234', expiresAt: new Date(Date.now() + 5 * 60_000).toISOString() }, 201);
  }
  // The run list and the run's own view (placement and waiting live on the view).
  // The job has no run until one is started (an active run would lock the picker).
  if (p === '/api/v1/jobs/1001/runs' && m === 'GET') return json(route, { items: state.starts.length ? [state.run] : [] });
  if (p === '/api/v1/jobs/1001/tracking-runs/r1') return json(route, state.run);
  if (p === '/api/v1/jobs/1001/tracking-runs' && m === 'POST') {
    const body = route.request().postDataJSON();
    if (state.refuseStart) return json(route, { code: 'compute.device_busy', title: 'Conflict', detail: 'The pinned GPU is busy.', status: 409 }, 409);
    state.starts.push(body);
    return json(route, state.run, 202);
  }
  if (p === '/api/v1/jobs/1001/runs/r1/retarget' && m === 'POST') {
    state.retargets += 1;
    // The run moves to the cloud: no placement, no waiting.
    state.run = { ...state.run, state: 'QUEUED', placement: null, waiting: null };
    return json(route, state.run, 200);
  }
  if (p === '/api/v1/jobs/1001/quality-issues') return json(route, { items: [], summary: null, total: 0, nextCursor: null });
  if (p.endsWith('/logs')) return json(route, { items: [], hasOlder: false, source: 'live' });
  if (p.endsWith('/events') || p.endsWith('/job-updates')) return json(route, { code: 'http.503' }, 503);
  return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
});

const fail = [];
const check = (ok, what) => { console.log(ok ? 'PASS' : 'FAIL', what); if (!ok) fail.push(what); };

// 1. Add a machine: the code is made, and the machine appears once it pairs.
await page.goto((process.env.APP ?? 'http://localhost:5173') + '/settings/machines');
await page.waitForSelector('.machines-page', { timeout: 15000 });
await page.waitForSelector('.machines-empty', { timeout: 15000 });
await page.screenshot({ path: 'e2e/out/compute-empty.png' });
await page.getByRole('button', { name: 'Add a machine' }).first().click();
const dialog = page.getByRole('dialog', { name: 'Add a machine' });
await dialog.getByText('Download the connector').waitFor({ timeout: 15000 });
// The download link points at the configured connector.
check((await dialog.getByRole('link', { name: 'Download for Windows' }).getAttribute('href')) === 'https://connector.example.com/OccipLabConnectorSetup.exe', 'the download link uses the configured connector URL');
await dialog.getByText('PAIR-1234', { exact: true }).waitFor({ timeout: 15000 });
check((await dialog.getByText('PAIR-1234', { exact: true }).getAttribute('aria-label')) === 'Pairing code PAIR-1234', 'the pairing code has an accessible name');
await dialog.getByRole('button', { name: 'Copy the pairing code' }).waitFor({ timeout: 15000 });
await page.screenshot({ path: 'e2e/out/compute-modal.png' });
// The machine paired: the modal turns to "connected" on the next list read.
await dialog.getByText('Desk PC is connected').waitFor({ timeout: 15000 });
check(true, 'the machine appears once it pairs');
await dialog.getByRole('button', { name: 'Done' }).click();
await page.waitForSelector('.machines-card', { timeout: 15000 });
check(true, 'the machine is in the list');
await page.screenshot({ path: 'e2e/out/compute-list.png' });

// 2. On Track, choose Linked Resources, then Desk PC explicitly (not "any") and start: the run waits for that machine.
await page.goto((process.env.APP ?? 'http://localhost:5173') + '/jobs/1001/track');
await page.waitForSelector('.trackfix-view', { timeout: 15000 });
const picker = page.getByRole('radiogroup', { name: 'Where to run' });
await picker.waitFor({ timeout: 15000 });
await picker.getByRole('radio', { name: /Linked Resources/ }).click();
const list = page.getByRole('radiogroup', { name: 'Linked Resources' });
await list.waitFor({ timeout: 15000 });
check(await list.getByRole('radio', { name: /Any of my machines/ }).isChecked(), 'any is the default row, as drawn');
check(await list.getByRole('radio', { name: /Lab box/ }).isDisabled(), 'a machine that cannot run it is disabled with its reason');
await page.screenshot({ path: 'e2e/out/compute-picker.png' });
await list.getByRole('radio', { name: /Desk PC/ }).click();
await page.getByRole('button', { name: /Track 1 object/ }).click();
await page.getByText('Waiting for Desk PC').waitFor({ timeout: 15000 });
check(true, 'the run waits for the machine');
check(state.starts.length === 1 && state.starts[0].target?.type === 'machine' && state.starts[0].target?.machineId === machineId, 'the start sent the machine target');

// 3. "Run in the cloud instead" moves the run to the cloud.
await page.getByRole('button', { name: 'Run in the cloud instead' }).click();
await page.getByText('Tracking moves to the cloud.').waitFor({ timeout: 15000 });
check(state.retargets === 1, 'the run was retargeted to the cloud');

await page.screenshot({ path: 'e2e/out/compute.png' });

// 4. The GPU flow: two machines with two GPUs each. Pin a GPU on the first, switch to the second (its step
// shows with "Any GPU" checked and the saved choice is that machine), pin there, start, get a refusal for the
// pinned GPU, then choose "Any GPU" and start without a deviceId. A one-GPU machine lists only its GPU.
state.starts.length = 0;
state.run = null;
state.refuseStart = false;
state.computeTargets = {};
targets.targets = [
  { type: 'cloud', available: true },
  { type: 'machine', machineId: 'AG01DESK', name: 'DESK-PC', available: true, devices: [
    { deviceId: 'gpu-4090', name: 'NVIDIA GeForce RTX 4090', vramMb: 24576, freeVramMb: 22528, available: true, reason: null },
    { deviceId: 'gpu-3060', name: 'NVIDIA GeForce RTX 3060', vramMb: 12288, freeVramMb: 11264, available: true, reason: null },
  ] },
  { type: 'machine', machineId: 'AG02WORK', name: 'WORKSTATION', available: true, devices: [
    { deviceId: 'gpu-a5000', name: 'RTX A5000', vramMb: 24576, freeVramMb: 20480, available: true, reason: null },
    { deviceId: 'gpu-a4000', name: 'RTX A4000', vramMb: 16384, freeVramMb: 15360, available: true, reason: null },
  ] },
];
await page.goto((process.env.APP ?? 'http://localhost:5173') + '/jobs/1001/track');
await page.reload();
await page.waitForSelector('.trackfix-view', { timeout: 15000 });
const gpuPicker = page.getByRole('radiogroup', { name: 'Where to run' });
await gpuPicker.waitFor({ timeout: 15000 });
await gpuPicker.getByRole('radio', { name: /Linked Resources/ }).click();
const gpuList = page.getByRole('radiogroup', { name: 'Linked Resources' });
await gpuList.waitFor({ timeout: 15000 });
await gpuList.getByRole('radio', { name: /DESK-PC/ }).click();
const deskStep = page.getByRole('radiogroup', { name: 'GPU on DESK-PC' });
await deskStep.waitFor({ timeout: 15000 });
check((await deskStep.getByRole('radio').count()) === 3, 'the GPU step shows Any GPU and both GPUs');
await deskStep.getByRole('radio', { name: /RTX 4090/ }).click();
await page.getByText('Runs on RTX 4090 only. Remembered for next time.').waitFor({ timeout: 15000 });
check(true, 'pinning a GPU says the run goes on that GPU only');
await gpuList.getByRole('radio', { name: /WORKSTATION/ }).click();
const workStep = page.getByRole('radiogroup', { name: 'GPU on WORKSTATION' });
await workStep.waitFor({ timeout: 15000 });
check(await workStep.getByRole('radio', { name: /Any GPU/ }).isChecked(), 'the other machine\'s step shows with Any GPU checked');
check(state.savedBodies.some((b) => b.computeTargets?.['tracking.run'] === 'machine:AG02WORK'), 'switching machine saves machine:<other id>');
await workStep.getByRole('radio', { name: /RTX A5000/ }).click();
await page.getByRole('button', { name: /Track 1 object/ }).click();
await page.waitForTimeout(600);
check(state.starts.length === 1 && state.starts[0].target?.machineId === 'AG02WORK' && state.starts[0].target?.deviceId === 'gpu-a5000', 'the start body names the machine and the pinned GPU');
// The pinned GPU goes busy and the start is refused: the line says so and Start stays enabled.
targets.targets[2].devices[0].available = false;
targets.targets[2].devices[0].reason = 'busy';
state.refuseStart = true;
await page.getByRole('button', { name: /Track 1 object/ }).click();
await page.getByText('RTX A5000 on WORKSTATION is busy right now. Choose another GPU, or Any GPU.').waitFor({ timeout: 15000 });
check(true, 'a refused start says the pinned GPU is busy');
check(await page.getByRole('button', { name: /Track 1 object/ }).isEnabled(), 'Start stays enabled after a refusal');
state.refuseStart = false;
await workStep.getByRole('radio', { name: /Any GPU/ }).click();
await page.getByRole('button', { name: /Track 1 object/ }).click();
await page.waitForTimeout(600);
check(state.starts.length === 2 && state.starts[1].target?.machineId === 'AG02WORK' && state.starts[1].target?.deviceId === undefined, 'Any GPU sends a start body without a deviceId');
// A one-GPU machine lists only its GPU, no "Any GPU" row.
targets.targets = [
  { type: 'cloud', available: true },
  { type: 'machine', machineId: 'AG03STUDIO', name: 'Studio', available: true, devices: [
    { deviceId: 'gpu-3080', name: 'RTX 3080', vramMb: 10240, freeVramMb: 9216, available: true, reason: null },
  ] },
];
await page.reload();
await page.waitForSelector('.trackfix-view', { timeout: 15000 });
const studioPicker = page.getByRole('radiogroup', { name: 'Where to run' });
await studioPicker.waitFor({ timeout: 15000 });
await studioPicker.getByRole('radio', { name: /Linked Resources/ }).click();
const studioStep = page.getByRole('radiogroup', { name: 'GPU on Studio' });
await studioStep.waitFor({ timeout: 15000 });
check((await studioStep.getByRole('radio').count()) === 1, 'a one-GPU machine lists only its GPU');
check((await studioStep.getByRole('radio', { name: /Any GPU/ }).count()) === 0, 'a one-GPU machine has no Any GPU row');

check(problems.length === 0, 'no page errors' + (problems.length ? ': ' + problems.join('; ') : ''));
await browser.close();
process.exit(fail.length ? 1 : 0);
