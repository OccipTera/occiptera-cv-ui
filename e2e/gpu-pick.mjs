// Screenshots of the GPU pick (workspace#75) in every mock state and both themes, for comparing with
// docs/design/75-gpu-picker/mocks/. The API is mocked per state (targets, saved choice, machines, workloads,
// the waiting run); the Track states crop the "Run tracking" card and the Train state crops the Setup column.
import { launch } from './browser.mjs';
import fs from 'node:fs';

const FIX = new URL('../src/test/fixtures/', import.meta.url);
const fx = (name) => JSON.parse(fs.readFileSync(new URL(name, FIX), 'utf8'));
const APP = process.env.APP ?? 'http://localhost:5173';

const DESK = 'AG01DESK';
const WORK = 'AG02WORK';
const STUDIO = 'AG03STUDIO';
const LAB = 'AG04LAB';

const dev = (deviceId, name, vramGb, freeGb, available = true, reason = null) => ({ deviceId, name, vramMb: vramGb * 1024, freeVramMb: freeGb * 1024, available, reason });
const d4090 = dev('gpu-4090', 'NVIDIA GeForce RTX 4090', 24, 22);
const d3060 = dev('gpu-3060', 'NVIDIA GeForce RTX 3060', 12, 11);
const d3060busy = dev('gpu-3060', 'NVIDIA GeForce RTX 3060', 12, 1.2, false, 'busy');
const dA2000 = dev('gpu-a2000', 'RTX A2000', 12, 12, false, 'disabled');
const d1650 = dev('gpu-1650', 'GTX 1650', 4, 4, false, 'too_small');
const dA5000 = dev('gpu-a5000', 'RTX A5000', 24, 20);
const dA4000 = dev('gpu-a4000', 'RTX A4000', 16, 15);
const d3080 = dev('gpu-3080', 'RTX 3080', 10, 9);
const d3080busy = dev('gpu-3080', 'RTX 3080', 10, 1.5, false, 'busy');

const machineTarget = (machineId, name, devices, available = true, reason = null) => ({ type: 'machine', machineId, name, available, reason, devices });
const cloudTarget = { type: 'cloud', available: true };
const labTarget = machineTarget(LAB, 'Lab box', [], false, 'update_required');
const deskTarget = (devices) => machineTarget(DESK, 'DESK-PC', devices);
const workTarget = (devices, available = true, reason = null) => machineTarget(WORK, 'WORKSTATION', devices, available, reason);
const studioTarget = (devices) => machineTarget(STUDIO, 'Studio', devices);

// The machines the connector reports (drives the unselected rows' GPU line and the "most free" number).
const machineList = (gpusByMachine) =>
  Object.entries(gpusByMachine).map(([name, gpus]) => ({ machineId: { 'DESK-PC': DESK, WORKSTATION: WORK, Studio: STUDIO, 'Lab box': LAB }[name], name, os: 'windows', connectorVersion: '1.0.0', online: true, status: 'idle', lastSeenAt: null, gpus, currentRun: null, allowedKinds: [] }));

const DESK_GPUS = [d4090, d3060];
const WORK_GPUS = [dA5000, dA4000];

// Per state: the targets, the saved choice, the workloads "needs", the machines list and (waiting) the run.
const STATES = {
  'gpu-any': { saved: { 'tracking.run': `machine:${DESK}` }, needs: 'an NVIDIA GPU with 8 GB', targets: [cloudTarget, deskTarget(DESK_GPUS), studioTarget([d3080]), labTarget], machines: { 'DESK-PC': DESK_GPUS, Studio: [d3080] } },
  'gpu-pinned': { saved: { 'tracking.run': `machine:${DESK}:gpu-3060` }, needs: 'an NVIDIA GPU with 8 GB', targets: [cloudTarget, deskTarget(DESK_GPUS), studioTarget([d3080]), labTarget], machines: { 'DESK-PC': DESK_GPUS, Studio: [d3080] } },
  'gpu-unavailable': { saved: { 'tracking.run': `machine:${DESK}:gpu-4090` }, needs: '8 GB', targets: [cloudTarget, deskTarget([d4090, d3060busy, dA2000, d1650]), studioTarget([d3080]), labTarget], machines: { 'DESK-PC': [d4090, d3060busy, dA2000, d1650], Studio: [d3080] } },
  'start-refused': { saved: { 'tracking.run': `machine:${DESK}:gpu-3060` }, needs: '8 GB', targets: [cloudTarget, deskTarget([d4090, d3060busy]), studioTarget([d3080]), labTarget], machines: { 'DESK-PC': [d4090, d3060busy], Studio: [d3080] }, refuseStart: true },
  'single-gpu': { saved: { 'tracking.run': `machine:${STUDIO}` }, needs: 'an NVIDIA GPU with 8 GB', targets: [cloudTarget, deskTarget(DESK_GPUS), studioTarget([d3080]), labTarget], machines: { 'DESK-PC': DESK_GPUS, Studio: [d3080] } },
  'single-gpu-busy': { saved: { 'tracking.run': `machine:${STUDIO}` }, needs: 'an NVIDIA GPU with 8 GB', targets: [cloudTarget, deskTarget(DESK_GPUS), studioTarget([d3080busy]), labTarget], machines: { 'DESK-PC': DESK_GPUS, Studio: [d3080busy] } },
  waiting: { saved: { 'tracking.run': `machine:${DESK}:gpu-3060` }, needs: 'an NVIDIA GPU with 8 GB', targets: [cloudTarget, deskTarget(DESK_GPUS), studioTarget([d3080]), labTarget], machines: { 'DESK-PC': DESK_GPUS, Studio: [d3080] }, run: true },
  'two-machines': { saved: { 'tracking.run': `machine:${WORK}` }, needs: 'an NVIDIA GPU with 8 GB', targets: [cloudTarget, deskTarget(DESK_GPUS), workTarget(WORK_GPUS), studioTarget([d3080]), labTarget], machines: { 'DESK-PC': DESK_GPUS, WORKSTATION: WORK_GPUS, Studio: [d3080] } },
  'two-machines-pinned': { saved: { 'tracking.run': `machine:${WORK}:gpu-a4000` }, needs: 'an NVIDIA GPU with 8 GB', targets: [cloudTarget, deskTarget(DESK_GPUS), workTarget(WORK_GPUS), studioTarget([d3080]), labTarget], machines: { 'DESK-PC': DESK_GPUS, WORKSTATION: WORK_GPUS, Studio: [d3080] } },
  'offline-machine': { saved: { 'tracking.run': `machine:${WORK}:gpu-a4000` }, needs: 'an NVIDIA GPU with 8 GB', targets: [cloudTarget, deskTarget(DESK_GPUS), workTarget(WORK_GPUS, false, 'offline'), studioTarget([d3080]), labTarget], machines: { 'DESK-PC': DESK_GPUS, WORKSTATION: WORK_GPUS, Studio: [d3080] } },
};

const mock = { targets: { default: 'cloud', targets: [] }, computeTargets: {}, machines: [], needs: 'an NVIDIA GPU with 8 GB', runs: [], refuseStart: false };

// The job the Track card sits on: a video and three objects, so the card offers "Track 3 objects" like the mock.
const objectRow = (id, name) => ({ object_id: id, class_id: 0, class_name: name, start_frame: 0, initial_bbox: { x1: 10, y1: 10, x2: 60, y2: 50 }, reanchors: [], track_state: 'new' });
const workspace = () => {
  const w = fx('job-workspace-annotated.json');
  w.video = { fileName: 'clip.webm', width: 640, height: 360, fps: 30, frameCount: 186 };
  w.media = { videoUrl: '/api/v1/jobs/1001/video' };
  w.objects = [objectRow(1, 'car'), objectRow(2, 'truck'), objectRow(3, 'bus')];
  w.workflow = { steps: { annotate: 'done', track: 'available', review: 'available', publish: 'available', dataset: 'locked' }, unlockedUpTo: 'publish', trackingOutOfDate: false, objectsTotal: 3, objectsTracked: 0, objectsToTrack: 3, flaggedPending: 0, versions: 0, publishBlockers: [] };
  w.quality = {};
  return w;
};

const json = (route, body, status = 200, headers = {}) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });

// The version the Train tool opens on: the address names it, and the versions list carries it as ready.
const versionDetail = { versionId: 'dsv_1', jobId: '1001', datasetId: 'ds_1', number: 1, name: 'v1', state: 'ready', frameCount: 90, classCounts: { car: 3 }, split: { train: 72, val: 18 } };

const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1800, height: 1150 } });
await page.addInitScript(() => localStorage.setItem('onboarding_done', '1'));
const problems = [];
page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));

await page.route('**/config.json', (r) => json(r, { apiBaseUrl: 'http://api.test' }));
await page.route('http://api.test/**', async (route) => {
  const url = new URL(route.request().url());
  const p = url.pathname;
  const m = route.request().method();
  if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
  if (p === '/api/v1/auth/config') return json(route, { mode: 'disabled' });
  if (p === '/api/v1/me') return json(route, { userId: 1, displayName: 'Test User', status: 'active' });
  if (p === '/api/v1/me/preferences') return json(route, { computeTargets: mock.computeTargets });
  if (p === '/api/v1/me/notifications') return json(route, { items: [], unreadCount: 0, nextCursor: null });
  if (p === '/api/v1/me/activity') return json(route, { items: [], recent: [], activitySeenAt: null });
  if (p === '/health/ready') return json(route, { status: 'ready' });
  if (p === '/api/v1/jobs' && m === 'GET') return json(route, { items: [], total: 0, nextCursor: null });
  if (p === '/api/v1/jobs/1001' && m === 'GET') return json(route, workspace(), 200, { etag: '"x"' });
  if (p === '/api/v1/catalog/tracking-models') return json(route, fx('tracking-models.json'));
  if (p === '/api/v1/catalog/training-models') return json(route, fx('training-models.json'));
  if (p === '/api/v1/catalog/training-contract') return json(route, fx('training-contract.json'));
  if (p === '/api/v1/compute/targets') return json(route, mock.targets);
  if (p === '/api/v1/compute/machines') return json(route, { items: mock.machines });
  if (p === '/api/v1/compute/workloads') return json(route, [{ kind: 'tracking.run', name: 'Tracking', needs: mock.needs }, { kind: 'training.run', name: 'Training', needs: mock.needs }]);
  if (p === '/api/v1/jobs/1001/runs' && m === 'GET') return json(route, { items: mock.runs });
  if (p === '/api/v1/jobs/1001/tracking-runs/r1') return json(route, mock.runs[0] ?? {});
  if (p === '/api/v1/jobs/1001/tracking-runs' && m === 'POST') return mock.refuseStart ? json(route, { code: 'compute.device_busy', title: 'Conflict', detail: 'The pinned GPU is busy.', status: 409 }, 409) : json(route, {}, 202);
  if (p === '/api/v1/datasets/ds_1') return json(route, { datasetId: 'ds_1', name: 'Street', sourceJobIds: ['1001'], jobDeleted: false, versionCount: 1 });
  if (p === '/api/v1/datasets/ds_1/versions') return json(route, { items: [versionDetail] });
  if (p === '/api/v1/datasets/ds_1/versions/dsv_1') return json(route, versionDetail);
  if (p === '/api/v1/datasets/ds_1/versions/dsv_1/outputs') return json(route, { items: [] });
  if (p.endsWith('/logs')) return json(route, { items: [], hasOlder: false, source: 'live' });
  if (p.endsWith('/events') || p.endsWith('/job-updates')) return json(route, { code: 'http.503' }, 503);
  return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
});

const TRACK_CARD = '.trackfix-card[aria-label="Tracking run"]';
const TRAIN_SETUP = 'aside.setpanel[aria-label="Settings"]';

async function shot(name, selector) {
  await page.locator(selector).first().screenshot({ path: `e2e/out/gpu-${name}.png` });
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await page.waitForTimeout(350);
  await page.locator(selector).first().screenshot({ path: `e2e/out/gpu-${name}-dark.png` });
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
  await page.waitForTimeout(250);
}

const waitingRun = {
  runId: 'r1', jobId: '1001', kind: 'tracking', state: 'QUEUED', percent: 0, stage: null, currentFrame: null, totalFrames: null,
  queuePosition: 1, queuedAt: new Date().toISOString(), startedAt: null, finishedAt: null, error: null, ended: false, cancellable: true,
  placement: { type: 'machine', machineId: DESK, machineName: 'DESK-PC', deviceId: 'gpu-3060', deviceName: 'RTX 3060', requested: DESK },
  waiting: { reason: 'device_unavailable', since: new Date().toISOString() },
};

for (const [name, cfg] of Object.entries(STATES)) {
  mock.targets = { default: 'cloud', targets: cfg.targets };
  mock.computeTargets = cfg.saved;
  mock.needs = cfg.needs;
  mock.machines = machineList(cfg.machines);
  mock.refuseStart = Boolean(cfg.refuseStart);
  mock.runs = cfg.run ? [waitingRun] : [];
  await page.goto(`${APP}/jobs/1001/track`);
  await page.reload();
  await page.waitForSelector(TRACK_CARD, { timeout: 15000 });
  await page.waitForTimeout(500);
  if (cfg.refuseStart) {
    await page.getByRole('button', { name: /Track 3 objects/ }).click();
    await page.getByRole('alert').filter({ hasText: 'is busy right now' }).waitFor({ timeout: 15000 });
  }
  await shot(name, TRACK_CARD);
}

// The Train page of a dataset version, with a pinned GPU on DESK-PC (mock: train-gpu-picker-train-pinned).
mock.targets = { default: 'cloud', targets: [cloudTarget, deskTarget(DESK_GPUS)] };
mock.computeTargets = { 'training.run': `machine:${DESK}:gpu-4090` };
mock.machines = machineList({ 'DESK-PC': DESK_GPUS });
mock.runs = [];
await page.goto(`${APP}/tools/train?dataset=ds_1&version=dsv_1`);
await page.reload();
await page.waitForSelector(TRAIN_SETUP, { timeout: 15000 });
await page.waitForTimeout(600);
await shot('train-pinned', TRAIN_SETUP);

console.log('problems:', problems.length ? problems.slice(0, 5) : 'none');
await browser.close();
process.exit(problems.length ? 1 : 0);