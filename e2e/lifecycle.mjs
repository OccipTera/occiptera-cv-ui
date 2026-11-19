// Real-browser check of a tracking run's life on the Track step: stopping a run, progress that never shows 100% while running, a reload
// in the middle of a run, and tracking again on a job that already has results (warning, reset of the later steps).
import { launch } from './browser.mjs';
import fs from 'node:fs';

const FIX = new URL('../src/test/fixtures/', import.meta.url);
const fx = (name) => JSON.parse(fs.readFileSync(new URL(name, FIX), 'utf8'));

// The job's run list, in the shared run shape (the server's run_view); the script writes the old
// `progress` field, which the server now sends as `percent`.
const run = (over = {}) => ({
  runId: 'r1', jobId: '1001', kind: 'tracking', state: 'COMPLETED', percent: 100, stage: null, currentFrame: 90, totalFrames: 90,
  queuePosition: null, queuedAt: null, startedAt: null, finishedAt: null, error: null, ended: true, cancellable: false,
  ...over,
  percent: over.percent ?? over.progress ?? 100,
  ended: over.state ? !['COMPLETED', 'FAILED', 'CANCELLED'].includes(over.state) : true,
});
const state = { runs: [run()], starts: 0, cancels: 0, cancelPolls: 0, results: true, checked: true, checks: 0 };

const workspace = () => {
  const w = fx('job-workspace-annotated.json');
  w.video = { fileName: 'clip.webm', width: 640, height: 360, fps: 30, frameCount: 90 };
  w.media = { videoUrl: '/api/v1/jobs/1001/video' };
  const active = state.runs.some((r) => ['QUEUED', 'STARTING', 'RUNNING', 'FINALIZING', 'CANCELLING'].includes(r.state));
  // Results exist only until a new run replaces them: the later steps lock while it runs.
  w.workflow = state.results && !active
    ? { steps: { annotate: 'done', track: 'done', fix: 'done', review: 'done', train: 'available' }, unlockedUpTo: 'train', trackingOutOfDate: false }
    : { steps: { annotate: 'done', track: active ? 'running' : 'available', fix: 'locked', review: 'locked', train: 'locked' }, unlockedUpTo: 'track', trackingOutOfDate: false };
  w.quality = state.results && state.checked && !active ? { summary: { totalFrames: 90, goodFrames: 90, flaggedFrames: 0 }, issues: [] } : {};
  return w;
};

const json = (route, body, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });

const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1800, height: 1150 } });
await page.addInitScript(() => {
  localStorage.setItem('onboarding_done', '1');
  if (!localStorage.getItem('cvf.lockedDatasetPaths')) localStorage.setItem('cvf.lockedDatasetPaths', JSON.stringify({ 1001: ['train'] }));
});
const problems = [];
page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));

await page.route('**/config.json', (r) => json(r, { apiBaseUrl: 'http://api.test' }));
await page.route('http://api.test/**', async (route) => {
  const p = new URL(route.request().url()).pathname;
  const m = route.request().method();
  if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
  if (p === '/api/v1/auth/config') return json(route, { mode: 'disabled' });
  if (p === '/api/v1/me') return json(route, { userId: 1, displayName: 'Test User', status: 'active' });
  if (p === '/api/v1/me/preferences') return json(route, {});
  if (p === '/api/v1/me/activity') return json(route, { items: [] });
  if (p === '/health/ready') return json(route, { status: 'ready' });
  if (p === '/api/v1/jobs' && m === 'GET') return json(route, { items: [], total: 0, nextCursor: null });
  if (p === '/api/v1/jobs/1001' && m === 'GET') return json(route, workspace());
  if (p === '/api/v1/catalog/tracking-models') return json(route, fx('tracking-models.json'));
  if (p === '/api/v1/jobs/1001/runs' && m === 'GET') {
    // A stop takes a few polls to land, like a worker that acknowledges at its next checkpoint.
    if (state.runs[0]?.state === 'CANCELLING' && (state.cancelPolls += 1) >= 2) state.runs = [run({ state: 'CANCELLED', progress: 40 })];
    return json(route, { items: state.runs });
  }
  if (p === '/api/v1/jobs/1001/tracking-runs' && m === 'POST') {
    state.starts += 1;
    state.runs = [run({ runId: 'r2', state: 'RUNNING', progress: 20, stage: 'tracking' })];
    return json(route, state.runs[0], 202);
  }
  if (p === '/api/v1/jobs/1001/tracking-runs/r1/cancel' || p === '/api/v1/jobs/1001/tracking-runs/r2/cancel') {
    state.cancels += 1;
    state.cancelPolls = 0;
    state.runs = [{ ...state.runs[0], state: 'CANCELLING' }];
    return json(route, state.runs[0]);
  }
  if (p === '/api/v1/jobs/1001/quality-checks' && m === 'POST') {
    state.checks += 1;
    state.runs = [{ runId: 'q1', jobId: '1001', kind: 'quality', state: 'QUEUED', percent: 0, stage: null, currentFrame: null, totalFrames: null, etaSeconds: null, queuePosition: null, queuedAt: null, startedAt: null, finishedAt: null, error: null, ended: false, cancellable: true }, ...state.runs];
    return json(route, { runId: 'q1', state: 'QUEUED', progress: 0 }, 202);
  }
  if (p === '/api/v1/jobs/1001/quality-issues') return json(route, { items: [], summary: null, total: 0, nextCursor: null });
  if (p.endsWith('/logs')) return json(route, { items: [], hasOlder: false, source: 'live' });
  if (p.endsWith('/events') || p.endsWith('/job-updates')) return json(route, { code: 'http.503' }, 503);
  return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
});

const fail = [];
const check = (ok, what) => { console.log(ok ? 'PASS' : 'FAIL', what); if (!ok) fail.push(what); };
const percent = async () => (await page.locator('.trackfix-run-percent').first().innerText()).trim();
const title = async () => (await page.locator('.trackfix-run-title').first().innerText()).trim();
const open = async () => {
  await page.goto((process.env.APP ?? 'http://localhost:5173') + '/jobs/1001/track');
  await page.waitForSelector('.trackfix-run-percent', { timeout: 15000 });
};

// A. Tracking again on a job with results: warned first, nothing happens until confirmed, then the later steps reset.
await open();
check((await page.locator('.dataset-path-item').count()) === 1, 'the finished job shows its Use dataset path (Train) in the step strip');
await page.getByRole('button', { name: 'Track again' }).click();
const dialog = page.getByRole('dialog', { name: 'Track this job again?' });
await dialog.waitFor({ timeout: 5000 });
const text = await dialog.innerText();
check(/reset/i.test(text) && /new job/i.test(text), 'the warning says completed work is reset and recommends a new job');
await dialog.getByRole('button', { name: 'Cancel' }).click();
await page.waitForTimeout(300);
check(state.starts === 0, 'cancelling the warning starts nothing');
await page.getByRole('button', { name: 'Track again' }).click();
await dialog.getByRole('button', { name: 'Track again' }).click();
await page.waitForFunction(() => document.querySelector('.trackfix-run-title')?.textContent?.includes('Tracking'), null, { timeout: 8000 });
check(state.starts === 1, 'confirming starts exactly one run');
check((await page.locator('.dataset-path-item').count()) === 0, 'the Use dataset path is removed from the strip');
await page.waitForTimeout(500);
state.results = false;
await page.reload();
await page.waitForSelector('.trackfix-run-percent', { timeout: 15000 });
const locked = await page.locator('.step-strip-item.locked').count();
check(locked >= 2, 'the steps after Track are locked while the new run works (' + locked + ' locked)');
check((await page.getByText(/Tracking is running/).count()) === 1, 'the old quality result is not shown while the new run replaces it');

// B. Progress: a running run never shows 100%; the bar survives a reload (it is the server's number, not the page's memory).
state.runs = [run({ runId: 'r2', state: 'FINALIZING', progress: 100, stage: 'saving' })];
await open();
const high = await percent();
check(high !== '100%' && parseInt(high) <= 99, 'a run that is still saving does not show 100% (' + high + ')');
state.runs = [run({ runId: 'r2', state: 'RUNNING', progress: 60, stage: 'tracking' })];
await open();
check((await percent()) === '60%', 'a run in progress shows its percent after a reload (' + (await percent()) + ')');

// C. Stopping: the bar follows the stop to the end and resets; nothing is left hanging.
await page.getByRole('button', { name: 'Stop' }).click();
await page.waitForFunction(() => /Stopping/.test(document.querySelector('.trackfix-run-title')?.textContent ?? ''), null, { timeout: 8000 });
check(true, 'while the stop lands the page says Stopping');
await page.waitForFunction(() => /cancelled/i.test(document.querySelector('.trackfix-run-title')?.textContent ?? ''), null, { timeout: 15000 });
check(state.cancels === 1, 'one cancel request was sent');
check((await percent()) === '0%', 'after the stop the progress is back to 0% (' + (await percent()) + ')');
check(await page.getByRole('button', { name: /Track again|Start tracking/ }).isEnabled(), 'the run can be started again');
check(await page.getByRole('button', { name: 'Stop' }).isDisabled(), 'Stop is disabled once the run has ended');

// D. A finished dataset whose quality check is gone (after a reset): the page asks for the check instead of showing a green result.
state.runs = [run()];
state.results = true;
state.checked = false;
await open();
check((await page.getByText(/The quality check has not been run on this dataset/).count()) === 1, 'a reset check shows "quality check required", not the green result');
check((await page.getByText(/passed the quality check/).count()) === 0, 'no "all frames passed" message while there is no check');
await page.getByRole('button', { name: 'Run the quality check' }).first().click();
await page.waitForTimeout(500);
check(state.checks === 1, 'the button starts exactly one quality check');

// E. Tracking has just finished and the automatic check has not shown up in the run list yet: the page says it is starting, with no button to start a second one.
state.runs = [run({ finishedAt: new Date().toISOString() })];
state.results = true;
state.checked = false;
await open();
check((await page.getByText('Running the quality check…').count()) === 1, 'right after tracking the page says the quality check is running');
check((await page.getByText(/The quality check has not been run on this dataset/).count()) === 0, 'no "not been run" message while the automatic check is about to start');
check((await page.getByRole('button', { name: 'Run the quality check' }).first().isDisabled()), 'the manual button is not usable meanwhile');

console.log(problems.length ? 'problems: ' + problems.join(' | ') : 'problems: none');
await browser.close();
process.exit(fail.length ? 1 : 0);
