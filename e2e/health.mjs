// Real-browser check of dataset health (#266): the Health box on the dataset page (checking, warnings, clean, not checked, failed) and the
// health report (warnings, no masks, job deleted, loading) at 1440x900 and 1440x2300, light and dark, then Open in Review landing on its frame.
// Screenshots: e2e/out/dataset-health-box-<state>[-dark].png and health-report-<state>[-dark].png (the mocks' names).
import { launch } from './browser.mjs';
import fs from 'node:fs';

const FIX = new URL('../src/test/fixtures/', import.meta.url);
const fx = (name) => JSON.parse(fs.readFileSync(new URL(name, FIX), 'utf8'));
const APP = process.env.APP ?? 'http://localhost:5173';
const json = (route, body, status = 200, headers = {}) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });

const hoursAgo = (h) => new Date(Date.now() - h * 3600_000).toISOString();
const ready = fx('dataset-health-ready.json');
ready.finishedAt = hoursAgo(2);
ready.report.createdAt = hoursAgo(2);
const clean = structuredClone(ready);
clean.report.headline = null;
clean.report.summary.warnings = 0;
clean.report.summary.notes = 0;
clean.report.checks = clean.report.checks.filter((c) => c.status === 'passed');
const noMasks = structuredClone(ready);
noMasks.report.checks = noMasks.report.checks.map((c) => (c.id === 'masks' ? { ...c, status: 'skipped', reason: 'This version has no masks.', count: 0, total: 0 } : c));
noMasks.report.summary.warnings = 3;
noMasks.report.flagged = noMasks.report.flagged.filter((f) => !f.reasons.some((r) => /mask/i.test(r)));
const none = { state: 'none', percent: null, error: null, startedAt: null, finishedAt: null, report: null };
const running = { state: 'running', percent: 46, error: null, startedAt: new Date(Date.now() - 40_000).toISOString(), finishedAt: null, report: null };
const failed = { state: 'failed', percent: null, error: 'The source video could not be opened.', startedAt: null, finishedAt: null, report: null };

const version = { versionId: 'dsv_3', jobId: '1001', datasetId: 'ds_1', number: 3, name: 'v3', notes: '', createdAt: hoursAgo(2), source: 'draft', state: 'ready', error: null, frameCount: 1240, classCounts: { 0: 1880, 1: 640, 2: 95 }, classNames: { 0: 'forklift', 1: 'person', 2: 'pallet' }, split: { train: 992, val: 248 }, readiness: [] };
const env = { health: ready, jobDeleted: false, hold: null, posts: 0 };
const dataset = () => ({ datasetId: 'ds_1', name: 'Forklift yard', createdAt: version.createdAt, updatedAt: version.createdAt, sourceJobIds: env.jobDeleted ? [] : ['1001'], sourceVideo: 'yard.mp4', jobDeleted: env.jobDeleted, versionCount: 3, newestVersion: version, frameCount: 1240, classCounts: version.classCounts, outputsCount: 0 });

const workspace = () => {
  const w = fx('job-workspace-annotated.json');
  w.video = { fileName: 'clip.webm', width: 1280, height: 720, fps: 30, frameCount: 300 };
  w.media = { videoUrl: '/api/v1/jobs/1001/video', thumbnailUrl: null };
  w.workflow = { steps: { annotate: 'done', track: 'done', review: 'available', publish: 'available', dataset: 'locked' }, unlockedUpTo: 'publish', trackingOutOfDate: false, objectsTotal: 1, objectsTracked: 1, objectsToTrack: 0, flaggedPending: 4, versions: 1, publishBlockers: [] };
  w.quality = { summary: { totalFrames: 300, goodFrames: 296, flaggedFrames: 4 }, issues: [] };
  return w;
};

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
  if (p === '/api/v1/datasets/ds_1') return json(route, dataset());
  if (p === '/api/v1/datasets/ds_1/versions') return json(route, { items: [version, { ...version, versionId: 'dsv_2', number: 2, name: 'v2', frameCount: 1180, createdAt: hoursAgo(72) }, { ...version, versionId: 'dsv_1', number: 1, name: 'v1', frameCount: 960, createdAt: hoursAgo(216) }] });
  if (p === '/api/v1/datasets/ds_1/versions/dsv_3') return json(route, version);
  if (p === '/api/v1/datasets/ds_1/versions/dsv_3/health') {
    if (m === 'POST') { env.posts += 1; env.health = running; return json(route, { ...running, state: 'queued', percent: 0 }, 202); }
    if (env.hold) await env.hold;
    return json(route, env.health);
  }
  if (p.endsWith('/outputs')) return json(route, { items: [] });
  if (p === '/api/v1/jobs/1001' && m === 'GET') return json(route, workspace(), 200, { etag: '"x"' });
  if (p === '/api/v1/jobs/1001/dataset/files/content') return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'image/png' }, body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64') });
  if (p === '/api/v1/jobs/1001/review/frames') {
    const from = Number(url.searchParams.get('from') ?? 0);
    const count = Number(url.searchParams.get('count') ?? 32);
    return json(route, { frames: Array.from({ length: Math.max(0, Math.min(count, 300 - from)) }, (_, n) => ({ frame: from + n, imageUrl: '/api/v1/jobs/1001/dataset/files/content?path=previews/000000.jpg', boxes: [], overrides: {} })) });
  }
  if (p.endsWith('/quality-issues')) return json(route, { items: [], total: 0, summary: { totalFrames: 300, goodFrames: 300, flaggedFrames: 0 }, nextCursor: null });
  if (p.endsWith('/logs')) return json(route, { items: [], hasOlder: false, source: 'live' });
  if (p.endsWith('/events') || p.endsWith('/job-updates')) return json(route, { code: 'http.503' }, 503);
  return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
});

const fail = [];
const check = (ok, what) => { console.log(ok ? 'PASS' : 'FAIL', what); if (!ok) fail.push(what); };
const shot = async (name, theme, size) => {
  await page.setViewportSize(size);
  await page.emulateMedia({ colorScheme: theme });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `e2e/out/${name}${theme === 'dark' ? '-dark' : ''}.png` });
};
const visit = async (path, ready) => { await page.goto(APP + path); await page.waitForSelector(ready, { timeout: 15000 }); await page.waitForTimeout(700); };
const BOX = { width: 1440, height: 900 };
const REPORT = { width: 1440, height: 2300 };

// The box.
const boxStates = { checking: running, warnings: ready, clean, 'not-checked': none, failed };
for (const [name, health] of Object.entries(boxStates)) {
  env.health = health;
  await visit('/datasets/ds_1', '.hb-box .box-head');
  const box = page.getByRole('region', { name: 'Health of the version' });
  if (name === 'warnings') {
    check((await box.getByText('4 warnings, 3 notes').count()) === 1, 'box warnings: the counts');
    check((await box.getByText('Validation frames are near copies of training frames').count()) === 1, 'box warnings: the headline');
    check((await box.getByRole('link', { name: 'Open health report' }).getAttribute('href')) === '/datasets/ds_1/dsv_3/health', 'box warnings: the link to the report');
  }
  if (name === 'checking') check((await box.getByRole('progressbar').getAttribute('aria-valuenow')) === '46', 'box checking: the progress');
  if (name === 'clean') check((await box.getByText('No problems found').count()) === 1, 'box clean: no problems');
  check((await page.locator('.hb-box').evaluate((el) => el.nextElementSibling?.getAttribute('aria-label'))) === 'Class balance of the version', `box ${name}: sits above Class balance`);
  for (const theme of ['light', 'dark']) await shot(`dataset-health-box-${name}`, theme, BOX);
}

// Check this version posts once and the box moves to checking.
env.health = none; env.posts = 0;
await visit('/datasets/ds_1', '.hb-box .box-head');
await page.getByRole('button', { name: 'Check this version' }).click();
await page.getByRole('progressbar', { name: 'Checking this version' }).waitFor({ timeout: 5000 });
check(env.posts === 1, 'Check this version: one POST and the box shows checking');

// The report.
const reportStates = { warnings: [ready, false], 'no-masks': [noMasks, false], 'job-deleted': [ready, true] };
for (const [name, [health, deleted]] of Object.entries(reportStates)) {
  env.health = health; env.jobDeleted = deleted;
  await visit('/datasets/ds_1/dsv_3/health', '.hr-callout');
  await page.waitForSelector('.hr-chart .chart-canvas svg', { timeout: 10000 });
  await page.waitForTimeout(500);
  check((await page.locator('.hr-chart .chart-canvas svg').count()) === 4, `report ${name}: four charts drawn`);
  if (name === 'job-deleted') {
    const btn = page.getByRole('button', { name: /Open frame 41 in Review/ });
    check((await btn.isDisabled()) && /was deleted/.test((await btn.getAttribute('aria-label')) ?? ''), 'report job-deleted: Open in Review is disabled with its reason');
  } else {
    check((await page.getByRole('link', { name: 'Open frame 41 in Review' }).getAttribute('href')) === '/jobs/1001/review?filter=all&frame=41', `report ${name}: Open in Review href`);
  }
  for (const theme of ['light', 'dark']) await shot(`health-report-${name}`, theme, REPORT);
}
// Loading: the answer is held back.
env.jobDeleted = false; env.health = ready;
let release; env.hold = new Promise((r) => { release = r; });
await page.goto(APP + '/datasets/ds_1/dsv_3/health');
await page.waitForSelector('.hr .skeleton', { timeout: 10000 });
await page.waitForTimeout(400);
for (const theme of ['light', 'dark']) await shot('health-report-loading', theme, REPORT);
env.hold = null; release();

// Open in Review opens Review on that frame, with every frame in view.
await page.setViewportSize(BOX);
await visit('/datasets/ds_1/dsv_3/health', '.hr-callout');
await page.getByRole('link', { name: 'Open frame 112 in Review' }).click();
await page.getByText(/Frame 113 of 300/).waitFor({ timeout: 10000 });
check(page.url().includes('/jobs/1001/review') && page.url().includes('frame=112'), 'Open in Review: the address names the frame');
check((await page.getByRole('radio', { name: /All frames/ }).getAttribute('aria-checked')) === 'true', 'Open in Review: All frames in view');
for (const [value, shown] of [['-1', 'Frame 1 of 300'], ['abc', 'Frame 1 of 300'], ['120', 'Frame 121 of 300']]) {
  await page.goto(`${APP}/jobs/1001/review?${value === "120" ? "" : "filter=all&"}frame=${value}`);
  await page.getByText(shown).waitFor({ timeout: 10000 });
  check(true, `review ?frame=${value} opens on ${shown}`);
}

check(problems.length === 0, 'no page errors ' + problems.join('; '));
await browser.close();
if (fail.length) { console.log('FAILED:', fail.length); process.exit(1); }
console.log('all passed');
