// Real-browser check of a tracking run's life on the Track step: tracking only what changed, re-tracking everything (with its warning),
// progress that never shows 100% while running, a reload in the middle of a run, stopping a run, and one bar from tracking through
// the quality check that follows it.
import { launch } from './browser.mjs';
import fs from 'node:fs';

const FIX = new URL('../src/test/fixtures/', import.meta.url);
const fx = (name) => JSON.parse(fs.readFileSync(new URL(name, FIX), 'utf8'));

const ACTIVE = ['QUEUED', 'STARTING', 'RUNNING', 'FINALIZING', 'CANCELLING'];
// The job's run list, in the shared run shape (the server's run_view).
const run = (over = {}) => ({
  runId: 'r1', jobId: '1001', kind: 'tracking', state: 'COMPLETED', percent: 100, stage: null, currentFrame: 90, totalFrames: 90,
  queuePosition: null, queuedAt: null, startedAt: null, finishedAt: null, error: null, cancellable: false, etaSeconds: null,
  ...over,
  ended: !ACTIVE.includes(over.state ?? 'COMPLETED'),
});
const state = { runs: [run()], starts: [], cancels: 0, cancelPolls: 0, objects: ['tracked', 'tracked'] };

const objectRow = (id, trackState) => ({
  object_id: id, class_id: 0, class_name: 'car', start_frame: 0, initial_bbox: { x1: 10, y1: 10, x2: 60, y2: 50 }, reanchors: [], track_state: trackState,
});

const workspace = () => {
  const w = fx('job-workspace-annotated.json');
  w.video = { fileName: 'clip.webm', width: 640, height: 360, fps: 30, frameCount: 90 };
  w.media = { videoUrl: '/api/v1/jobs/1001/video' };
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
  if (p === '/api/v1/me/preferences') return json(route, {});
  if (p === '/api/v1/me/notifications') return json(route, { items: [], unreadCount: 0, nextCursor: null });
  if (p === '/api/v1/me/activity') return json(route, { items: [], recent: [], activitySeenAt: null });
  if (p === '/health/ready') return json(route, { status: 'ready' });
  if (p === '/api/v1/jobs' && m === 'GET') return json(route, { items: [], total: 0, nextCursor: null });
  if (p === '/api/v1/jobs/1001' && m === 'GET') return json(route, workspace());
  if (p === '/api/v1/catalog/tracking-models') return json(route, fx('tracking-models.json'));
  if (p === '/api/v1/jobs/1001/runs' && m === 'GET') {
    // A stop takes a few polls to land, like a worker that acknowledges at its next checkpoint.
    if (state.runs[0]?.state === 'CANCELLING' && (state.cancelPolls += 1) >= 2) state.runs = [run({ state: 'CANCELLED', percent: 40 })];
    return json(route, { items: state.runs });
  }
  if (p === '/api/v1/jobs/1001/tracking-runs/preview') {
    const scope = url.searchParams.get('scope');
    const ids = scope === 'all' ? state.objects.map((_, i) => i + 1) : state.objects.flatMap((s, i) => (s === 'new' || s === 'stale' ? [i + 1] : []));
    return json(route, { scope, objectIds: ids, droppedCorrections: scope === 'all' ? 37 : 0 });
  }
  if (p === '/api/v1/jobs/1001/tracking-runs' && m === 'POST') {
    const body = route.request().postDataJSON();
    state.starts.push(body);
    state.objects = state.objects.map((s) => (body.scope === 'all' || s === 'new' || s === 'stale' ? 'tracking' : s));
    state.runs = [run({ runId: 'r2', state: 'RUNNING', percent: 20, stage: 'tracking', cancellable: true })];
    return json(route, state.runs[0], 202);
  }
  if (p.startsWith('/api/v1/jobs/1001/tracking-runs/') && p.endsWith('/cancel')) {
    state.cancels += 1;
    state.cancelPolls = 0;
    state.runs = [{ ...state.runs[0], state: 'CANCELLING' }];
    return json(route, state.runs[0]);
  }
  if (p === '/api/v1/jobs/1001/quality-issues') return json(route, { items: [], summary: null, total: 0, nextCursor: null });
  if (p.endsWith('/logs')) return json(route, { items: [], hasOlder: false, source: 'live' });
  if (p.endsWith('/events') || p.endsWith('/job-updates')) return json(route, { code: 'http.503' }, 503);
  return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
});

const fail = [];
const check = (ok, what) => { console.log(ok ? 'PASS' : 'FAIL', what); if (!ok) fail.push(what); };
const bar = () => page.locator('.run-progress [role="progressbar"], .track-running-card [role="progressbar"]').first();
const status = async () => (await page.locator('.run-progress-head .status-badge').first().innerText()).trim();
const open = async () => {
  await page.goto((process.env.APP ?? 'http://localhost:5173') + '/jobs/1001/track');
  await page.waitForSelector('.track-rail', { timeout: 15000 });
};

// A. Nothing new: the primary button offers Track everything again. Re-tracking everything warns first with real numbers, does nothing until confirmed, then sends scope all.
await open();
check(await page.getByRole('button', { name: 'Track everything again' }).isEnabled(), 'with every object tracked, "Track everything again" is available');
check((await page.locator('.track-labels li').count()) === 1 && (await page.locator('.track-labels').innerText()).includes('2'), 'the objects are counted by label');
await page.getByRole('button', { name: 'Track everything again' }).click(); // the primary button opens the warning; the menu below stays covered too
const dialog = page.getByRole('dialog', { name: 'Track everything again?' });
await dialog.waitFor({ timeout: 5000 });
await dialog.getByText(/corrections will be dropped/).waitFor({ timeout: 5000 }); // the count arrives after the dialog opens
const text = await dialog.innerText();
check(/37 corrections/.test(text) && /Published versions are not affected/.test(text), 'the warning says how many corrections go and that versions are safe');
await dialog.getByRole('button', { name: 'Cancel' }).click();
await page.waitForTimeout(300);
check(state.starts.length === 0, 'cancelling the warning starts nothing');
await page.getByRole('button', { name: 'More ways to track' }).click();
await page.getByRole('menuitem', { name: /Track everything again/ }).click();
await dialog.getByRole('button', { name: 'Track everything again' }).click();
await page.waitForSelector('.run-progress [role="progressbar"], .track-running-card [role="progressbar"]', { timeout: 8000 });
check(state.starts.length === 1 && state.starts[0].scope === 'all', 'confirming starts exactly one run, for everything');

// B. Only what changed: one new object, and "Track 1 object" sends scope changed.
state.runs = [run()];
state.objects = ['tracked', 'new'];
await open();
check(await page.getByRole('button', { name: 'Track 1 object' }).isEnabled(), 'one new object makes "Track 1 object" available');
await page.getByRole('button', { name: 'Track 1 object' }).click();
await page.waitForSelector('.track-running-card [role="progressbar"]', { timeout: 8000 });
check(state.starts.length === 2 && state.starts[1].scope === 'changed', 'tracking the new object sends scope "changed"');

// C. Progress: a running run never shows 100%; the bar survives a reload (it is the server's number, not the page's memory).
state.runs = [run({ runId: 'r2', state: 'FINALIZING', percent: 100, stage: 'publishing' })];
state.objects = ['tracking', 'tracking'];
await open();
const high = Number(await bar().getAttribute('aria-valuenow'));
check(high < 100, 'a run that is still saving does not show 100% (' + high + ')');
state.runs = [run({ runId: 'r2', state: 'RUNNING', percent: 60, stage: 'tracking', cancellable: true })];
await open();
check(Number(await bar().getAttribute('aria-valuenow')) === 60, 'a run in progress shows the run\'s own percent on the card after a reload (60)');
check((await page.locator('.run-progress [role="progressbar"], .track-running-card [role="progressbar"]').count()) === 1, 'there is exactly one progress bar');
check((await page.locator('.qc-spinner').count()) === 0, 'no spinner next to the bar');

// D. Stopping: the page follows the stop to the end; nothing is left hanging.
await page.getByRole('button', { name: 'Stop tracking' }).click();
await page.waitForFunction(() => /Stopping/.test(document.querySelector('.run-progress-head .status-badge')?.textContent ?? ''), null, { timeout: 8000 });
check(true, 'while the stop lands the page says Stopping');
// Once the run has ended the bar is gone and the way to track again is open.
await page.waitForFunction(() => !document.querySelector('.run-progress-head .status-badge'), null, { timeout: 15000 });
check(state.cancels === 1, 'one cancel request was sent');
check(await page.getByRole('button', { name: /Track everything again|Track \d+ object/ }).isEnabled(), 'the way to track is open once the run has ended');

// E. Tracking finished and the quality check follows: one bar says "Checking quality" instead of a second bar or a button.
state.objects = ['tracked', 'tracked'];
state.runs = [
  { ...run({ runId: 'q1', kind: 'quality', state: 'RUNNING', percent: 50, stage: 'checking', cancellable: true }) },
  run({ runId: 'r0', finishedAt: new Date().toISOString() }),
];
await open();
check((await status()).startsWith('Checking quality'), 'after tracking, the one bar says "Checking quality" (' + (await status()) + ')');
check((await page.locator('.run-progress [role="progressbar"], .track-running-card [role="progressbar"]').count()) === 1, 'still exactly one bar while the check runs');

console.log(problems.length ? 'problems: ' + problems.join(' | ') : 'problems: none');
await browser.close();
process.exit(fail.length ? 1 : 0);
