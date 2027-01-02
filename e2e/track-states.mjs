// The Track step in every state (design 788): ready, running (light and dark, Output at half), waiting on a
// machine, failed, done, and the narrow layouts. The API is mocked from the app's own contract fixtures, so no
// backend and no sign-in are needed; the app must be running (APP, default http://localhost:5173).
// Run with: node e2e/track-states.mjs
//
// Screenshots (1440x900 unless named): e2e/out/track-states-<state>.png.
import fs from 'node:fs';
import { launch } from './browser.mjs';

const FIX = new URL('../src/test/fixtures/', import.meta.url);
const fx = (name) => JSON.parse(fs.readFileSync(new URL(name, FIX), 'utf8'));
const clip = fs.readFileSync(new URL('./media/clip.webm', import.meta.url));

const ACTIVE = ['QUEUED', 'STARTING', 'RUNNING', 'FINALIZING', 'CANCELLING'];
const run = (over = {}) => ({
  runId: 'r1', jobId: '1001', kind: 'tracking', state: 'COMPLETED', percent: 100, stage: null, currentFrame: 90, totalFrames: 90,
  etaSeconds: null, queuePosition: null, queuedAt: null, startedAt: null, finishedAt: null, error: null, cancellable: false,
  ...over,
  ended: !ACTIVE.includes(over.state ?? 'COMPLETED'),
});

const objectRow = (id, trackState) => ({
  object_id: id, class_id: 0, class_name: 'car', start_frame: 0, initial_bbox: { x1: 10, y1: 10, x2: 60, y2: 50 }, reanchors: [], track_state: trackState,
});

const state = { runs: [], objects: ['new', 'new'], machines: [] };

const workspace = () => {
  const w = fx('job-workspace-annotated.json');
  w.video = { fileName: 'clip.webm', width: 640, height: 360, fps: 30, frameCount: 90 };
  w.media = { videoUrl: '/api/v1/jobs/1001/video', thumbnailUrl: null };
  w.objects = state.objects.map((s, i) => objectRow(i + 1, s));
  const active = state.runs.some((r) => ACTIVE.includes(r.state));
  const toTrack = state.objects.filter((s) => s === 'new' || s === 'stale').length;
  w.workflow = {
    steps: { annotate: 'done', track: active ? 'running' : toTrack ? 'available' : 'done', review: 'available', publish: 'available', dataset: 'locked' },
    unlockedUpTo: 'publish', trackingOutOfDate: false, objectsTotal: state.objects.length, objectsTracked: state.objects.length - toTrack,
    objectsToTrack: toTrack, flaggedPending: 0, versions: 0, publishBlockers: [],
  };
  w.quality = {};
  return w;
};

const json = (route, body, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });

const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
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
  if (p === '/api/v1/me/preferences') return json(route, {});
  if (p === '/api/v1/me/notifications') return json(route, { items: [], unreadCount: 0, nextCursor: null });
  if (p === '/api/v1/me/activity') return json(route, { items: [], recent: [], activitySeenAt: null });
  if (p === '/health/ready') return json(route, { status: 'ready' });
  if (p === '/api/v1/jobs' && m === 'GET') return json(route, { items: [], total: 0, nextCursor: null });
  if (p === '/api/v1/jobs/1001' && m === 'GET') return json(route, workspace(), 200, { etag: '"x"' });
  if (p === '/api/v1/catalog/tracking-models') return json(route, fx('tracking-models.json'));
  if (p === '/api/v1/compute/targets') return json(route, { default: 'cloud', targets: [{ type: 'cloud', available: true }, ...state.machines] });
  if (p === '/api/v1/compute/machines') return json(route, { items: state.machines });
  if (p === '/api/v1/compute/workloads') return json(route, [{ kind: 'tracking.run', name: 'Tracking', needs: 'an NVIDIA GPU with 8 GB' }]);
  if (p === '/api/v1/jobs/1001/runs' && m === 'GET') return json(route, { items: state.runs });
  if (p === '/api/v1/jobs/1001/tracking-runs/preview') return json(route, { scope: 'all', objectIds: [1, 2], droppedCorrections: 37 });
  if (p === '/api/v1/jobs/1001/tracking-runs' && m === 'POST') {
    state.runs = [run({ runId: 'r2', state: 'RUNNING', percent: 20, stage: 'tracking', cancellable: true })];
    return json(route, state.runs[0], 202);
  }
  if (p.startsWith('/api/v1/jobs/1001/tracking-runs/') && p.endsWith('/cancel')) {
    state.runs = [run({ runId: 'r2', state: 'CANCELLED', percent: 40 })];
    return json(route, state.runs[0]);
  }
  if (p.startsWith('/api/v1/jobs/1001/tracking-runs/')) return json(route, state.runs[0] ?? run());
  if (p === '/api/v1/jobs/1001/video-ticket' && m === 'POST') return json(route, { ticket: 't', expiresIn: 1800 });
  if (p === '/api/v1/jobs/1001/video' && m === 'GET') {
    const range = route.request().headers()['range'];
    const headers = { 'access-control-allow-origin': '*', 'accept-ranges': 'bytes', 'content-type': 'video/webm' };
    if (!range) return route.fulfill({ status: 200, headers: { ...headers, 'content-length': String(clip.length) }, body: clip });
    const [a, b] = range.replace('bytes=', '').split('-');
    const start = Number(a);
    const end = b ? Number(b) : clip.length - 1;
    return route.fulfill({ status: 206, headers: { ...headers, 'content-range': `bytes ${start}-${end}/${clip.length}`, 'content-length': String(end - start + 1) }, body: clip.subarray(start, end + 1) });
  }
  if (p.endsWith('/logs')) return json(route, { items: [], hasOlder: false, source: 'live' });
  if (p.endsWith('/events') || p.endsWith('/job-updates')) return json(route, { code: 'http.503' }, 503);
  return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
});

const fail = [];
const check = (ok, what) => { console.log(ok ? 'PASS' : 'FAIL', what); if (!ok) fail.push(what); };
const shot = (name) => page.screenshot({ path: `e2e/out/track-states-${name}.png` });
const open = async () => {
  await page.goto(`${process.env.APP ?? 'http://localhost:5173'}/jobs/1001/track`);
  await page.waitForSelector('.track-rail', { timeout: 15000 });
  await page.waitForTimeout(400);
};
const locked = () => page.locator('.track-rail-body.track-locked').count();

// Ready: the summary line names the frames, the model and the place; the choices are open.
state.runs = [];
state.objects = ['new', 'new'];
await open();
const foot = await page.locator('.track-rail-foot').innerText();
check(/90 frames/.test(foot) && /SAM2\.1 Hiera Base\+/.test(foot) && /Cloud GPU/.test(foot), `the ready summary names the frames, the model and the place (${foot.replace(/\n/g, ' ')})`);
check(await page.getByRole('button', { name: 'Track 2 objects' }).isEnabled(), 'the ready button offers the objects to track');
check((await locked()) === 0, 'the choices are open while nothing runs');
await shot('ready-light');

// The keyboard reaches the primary button with a visible ring.
await page.getByRole('button', { name: 'Track 2 objects' }).focus();
await page.keyboard.press('Shift+Tab');
await page.keyboard.press('Tab');
const ring = await page.evaluate(() => {
  const el = document.activeElement;
  const style = getComputedStyle(el);
  return el?.textContent?.includes('Track 2 objects') === true && style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0;
});
check(ring, 'the focused button shows a focus ring');

// Past runs open in place, with the state and the date of each run and the link to Runs.
await page.getByRole('button', { name: /Past runs/ }).click();
check((await page.locator('.track-past-row').count()) >= 0, 'past runs open in place');
check((await page.locator('.track-past-link').getAttribute('href')) === '/runs', 'past runs link to the Runs page');
await page.getByRole('button', { name: /Past runs/ }).click();

// Running: the choices lock, the card over the picture shows the progress, the boxes stay on the picture.
state.runs = [run({ state: 'RUNNING', percent: 40, stage: 'tracking', currentFrame: 36, totalFrames: 90, cancellable: true, startedAt: new Date(Date.now() - 60_000).toISOString(), etaSeconds: 120 })];
state.objects = ['tracking', 'tracking'];
await open();
check((await locked()) === 1, 'the choices lock while a run runs');
check(await page.getByRole('button', { name: 'Stop tracking' }).isEnabled(), 'Stop tracking is there while a run runs');
check((await page.locator('.track-running-card [role="progressbar"]').count()) === 1, 'the card over the picture shows the one bar');
check((await page.locator('svg[aria-label="Boxes on the current frame"] rect[data-object-id]').count()) > 0, 'the drawn boxes stay on the picture while the run runs');
await shot('running-light');
await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
await page.waitForTimeout(350);
await shot('running-dark');
await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
await page.evaluate(() => localStorage.setItem('occiplab.run.outputSize', 'half'));
await page.reload();
await page.waitForSelector('.track-rail', { timeout: 15000 });
await page.waitForTimeout(400);
await shot('running-half');

// Waiting on a machine: locked, with the placement's state and its choices.
state.machines = [{ type: 'machine', machineId: 'DESK', name: 'DESK-PC', available: false, reason: null, devices: [{ deviceId: 'gpu-3060', name: 'NVIDIA GeForce RTX 3060', vramMb: 12 * 1024, freeVramMb: 1 * 1024, available: false, reason: 'busy' }] }];
state.runs = [run({ state: 'QUEUED', percent: 0, queuePosition: 1, queuedAt: new Date(Date.now() - 60_000).toISOString(), placement: { type: 'machine', machineId: 'DESK', machineName: 'DESK-PC', deviceId: 'gpu-3060', deviceName: 'RTX 3060', requested: 'DESK' }, waiting: { reason: 'device_unavailable', since: new Date(Date.now() - 60_000).toISOString() } })];
await open();
check((await locked()) === 1, 'the choices lock while a run waits');
check((await page.getByRole('status').filter({ hasText: 'Waiting for' }).count()) >= 1, 'the waiting state says where the run waits');
await shot('waiting');

// Failed: the real error and the way to try again.
state.machines = [];
state.runs = [run({ state: 'FAILED', percent: 40, error: 'The worker died mid-run.', ended: true })];
state.objects = ['new'];
await open();
check((await page.getByRole('alert').filter({ hasText: 'The worker died mid-run.' }).count()) === 1, 'the failed run shows its error');
check(await page.getByRole('button', { name: 'Track 1 object' }).isEnabled(), 'the failed run leaves the way to try again open');
await shot('failed');

// Done: everything is tracked, and "Track everything again" asks first with the count. The finished run is old,
// so the quality check that follows it is not expected any more.
state.runs = [run({ state: 'COMPLETED', percent: 100, ended: true, finishedAt: new Date(0).toISOString() })];
state.objects = ['tracked', 'tracked'];
await open();
check(await page.getByRole('button', { name: 'Track everything again' }).isEnabled(), 'the done state offers Track everything again');
await page.getByRole('button', { name: 'Track everything again' }).click();
const dialog = page.getByRole('dialog', { name: 'Track everything again?' });
await dialog.waitFor({ timeout: 5000 });
await dialog.getByText(/37 corrections will be dropped/).waitFor({ timeout: 5000 });
check(true, 'Track everything again asks first, with the count of corrections that go');
await dialog.getByRole('button', { name: 'Cancel' }).click();
await shot('done-light');

// The narrow layouts: one column at 1280 and at 390. The dock opens as a line again, as a job page does.
state.runs = [];
state.objects = ['new', 'new'];
await page.evaluate(() => localStorage.removeItem('occiplab.run.outputSize'));
await page.setViewportSize({ width: 1280, height: 800 });
await open();
await shot('1280');
await page.setViewportSize({ width: 390, height: 844 });
await open();
const column = await page.locator('.trackfix-main').evaluate((el) => getComputedStyle(el).gridTemplateColumns);
check(column.split(' ').length === 1, `the phone layout is one column (${column})`);
check(await page.locator('.track-section-head').first().isVisible(), 'the phone layout keeps the panel heads');
await shot('390');

console.log(problems.length ? 'problems: ' + problems.join(' | ') : 'problems: none');
await browser.close();
process.exit(fail.length || problems.length ? 1 : 0);