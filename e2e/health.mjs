// Real-browser check of the Health tab of the dataset page (#836): the states (ready with warnings, clean, none,
// running, failed, job deleted, loading) at 1440, 1280 and 390, light and dark; the old /health address landing on
// the tab; Show images landing on Images with the finding chosen; Check this version / Check again posting once.
// Screenshots: e2e/out/dataset-health-<state>-<theme>-<width>.png, and in SHOTS_DIR when it is set.
import { launch } from './browser.mjs';
import fs from 'node:fs';

const FIX = new URL('../src/test/fixtures/', import.meta.url);
const fx = (name) => JSON.parse(fs.readFileSync(new URL(name, FIX), 'utf8'));
const APP = process.env.APP ?? 'http://localhost:5173';
const SHOTS = process.env.SHOTS_DIR ?? '';
fs.mkdirSync('e2e/out', { recursive: true });
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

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
const none = { state: 'none', percent: 0, error: null, startedAt: null, finishedAt: null, report: null };
const running = { state: 'running', percent: 46, error: null, startedAt: new Date(Date.now() - 40_000).toISOString(), finishedAt: null, report: null };
const failed = { state: 'failed', percent: 0, error: 'The source video could not be opened.', startedAt: null, finishedAt: null, report: null };

const readiness = [
  { code: 'class_rare', severity: 'warn', reason: 'pallet has 12 labelled boxes, under a quarter of the average of 227 per class. The model will often miss it.', nextStep: 'Label more pallets in the job and publish again, or remove the class if you do not need it.', classIds: ['2'] },
  { code: 'small_dataset', severity: 'info', reason: '142 frames are labelled. That is enough to try, but expect a rough first model.', nextStep: 'Train now to see where it struggles, then add frames where it misses.', classIds: [] },
];
const version = { versionId: 'dsv_3', jobId: '1001', datasetId: 'ds_1', number: 3, name: 'v3', notes: '', createdAt: hoursAgo(2), source: 'draft', state: 'ready', error: null, frameCount: 1240, classCounts: { 0: 1880, 1: 640, 2: 95 }, classNames: { 0: 'forklift', 1: 'person', 2: 'pallet' }, split: { train: 992, val: 248 }, readiness };
const env = { health: ready, jobDeleted: false, hold: null, posts: 0 };
const dataset = () => ({ datasetId: 'ds_1', name: 'Forklift yard', createdAt: version.createdAt, updatedAt: version.createdAt, sourceJobIds: env.jobDeleted ? [] : ['1001'], sourceVideo: 'yard.mp4', jobDeleted: env.jobDeleted, versionCount: 3, newestVersion: version, frameCount: 1240, classCounts: version.classCounts, outputsCount: 0 });

// The images endpoint answers the finding the page asked for, so the chosen finding is visible in the filter and the gallery.
const FINDINGS = ['Near copy', 'Tiny box', 'No boxes', 'Empty mask'];
const IMAGES = Array.from({ length: 60 }, (_, frame) => ({ frame, split: frame % 2 === 0 ? 'train' : 'val', jobId: '1001', previewUrl: null, boxes: [], findings: frame % 6 === 0 ? [{ reason: FINDINGS[(frame / 6) % FINDINGS.length], detail: '' }] : [] }));
function imagesPage(query) {
  const finding = query.get('finding');
  let list = IMAGES;
  if (finding) list = list.filter((image) => image.findings.some((entry) => entry.reason === finding));
  return {
    items: list.slice(0, 48),
    total: list.length,
    nextCursor: null,
    filters: {
      splits: { train: 30, val: 30 },
      classes: [],
      findings: { checked: true, message: null, truncated: false, items: FINDINGS.map((reason) => ({ reason, images: IMAGES.filter((image) => image.findings.some((entry) => entry.reason === reason)).length })) },
    },
    frame: { width: 320, height: 180 },
    pictures: { available: false, message: null, reason: null },
    indexTruncated: false,
    skippedFiles: 0,
    skippedLines: 0,
  };
}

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
  if (p === '/api/v1/datasets/ds_1/versions') return json(route, { items: [version] });
  if (p === '/api/v1/datasets/ds_1/versions/dsv_3') return json(route, version);
  if (p === '/api/v1/datasets/ds_1/versions/dsv_3/health') {
    if (m === 'POST') { env.posts += 1; env.health = running; return json(route, { ...running, state: 'queued', percent: 0 }, 202); }
    if (env.hold) await env.hold;
    return json(route, env.health);
  }
  if (p === '/api/v1/datasets/ds_1/versions/dsv_3/images') return json(route, imagesPage(url.searchParams));
  if (p.endsWith('/outputs')) return json(route, { items: [] });
  if (p.endsWith('/logs')) return json(route, { items: [], hasOlder: false, source: 'live' });
  if (p.endsWith('/events') || p.endsWith('/job-updates')) return json(route, { code: 'http.503' }, 503);
  return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
});

const fail = [];
const check = (ok, what) => { console.log(ok ? 'PASS' : 'FAIL', what); if (!ok) fail.push(what); };
const SIZES = [
  ['1440', 1440, 900],
  ['1280', 1280, 800],
  ['390', 390, 844],
];
const shot = async (state, theme, width, height) => {
  await page.setViewportSize({ width, height });
  await page.emulateMedia({ colorScheme: theme });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `e2e/out/dataset-health-${state}-${theme}-${width}.png` });
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/dataset-health-${state}-${theme}-${width}.png` });
};
const visit = async (path, ready) => { await page.goto(APP + path); await page.waitForSelector(ready, { timeout: 15000 }); await page.waitForTimeout(700); };

// The states, in both themes at every width.
const states = { 'ready-warnings': ready, 'ready-clean': clean, none, running, failed };
for (const [name, health] of Object.entries(states)) {
  env.health = health;
  await visit('/datasets/ds_1?tab=health', '.ds-tab[aria-selected="true"]');
  const tab = page.getByRole('tab', { name: /Health/ });
  check((await tab.getAttribute('aria-selected')) === 'true', `health ${name}: the tab is selected`);
  if (name === 'ready-warnings') {
    check((await tab.textContent()).includes('4 warnings'), 'health ready-warnings: the tab counts the warnings');
    check((await page.getByRole('region', { name: 'Headline' }).count()) === 1, 'health ready-warnings: the headline callout');
    check((await page.getByRole('group', { name: 'Before training' }).count()) === 1, 'health ready-warnings: the readiness cards');
    check((await page.getByRole('link', { name: 'Fix labels in the job' }).count()) === 2, 'health ready-warnings: each card offers the job');
    check((await page.locator('.ht-charts .chart-canvas svg').count()) === 4, 'health ready-warnings: four charts drawn');
    check((await page.getByText(/4 warnings, 3 notes, 2 passed\. Checked/).count()) === 1, 'health ready-warnings: the summary line');
    check((await page.getByText(/Warnings never block training\./).count()) === 1, 'health ready-warnings: the never-blocks line');
  }
  if (name === 'ready-clean') {
    check((await page.getByText(/All checks passed\. Checked/).count()) === 1, 'health ready-clean: the summary line');
    check((await page.getByRole('region', { name: 'Headline' }).count()) === 0, 'health ready-clean: no headline');
    check((await tab.textContent()).includes('4 warnings') === false, 'health ready-clean: the tab counts nothing');
  }
  if (name === 'none') {
    check((await page.getByText('This version has not been checked yet.').count()) === 1, 'health none: the empty box');
    check((await page.getByRole('button', { name: 'Check this version' }).count()) === 1, 'health none: the button');
  }
  if (name === 'running') {
    check((await page.getByRole('progressbar', { name: 'Checking this version' }).getAttribute('aria-valuenow')) === '46', 'health running: the progress');
  }
  if (name === 'failed') {
    check((await page.getByText('The check could not finish: The source video could not be opened.').count()) === 1, 'health failed: the reason');
    check((await page.getByRole('button', { name: 'Check again' }).count()) === 1, 'health failed: Check again');
  }
  for (const theme of ['light', 'dark']) {
    for (const [label, width, height] of SIZES) await shot(name, theme, width, height);
  }
}

// The job deleted: the header says so and the readiness cards offer no way into the job.
env.health = ready; env.jobDeleted = true;
await visit('/datasets/ds_1?tab=health', '.ds-tab[aria-selected="true"]');
check((await page.getByText('The job this dataset was made in has been deleted. The dataset and its models are kept.').count()) === 1, 'job deleted: the header notice');
check((await page.getByRole('link', { name: 'Fix labels in the job' }).count()) === 0, 'job deleted: no link into the job');
env.jobDeleted = false;

// Loading: the answer is held back, the skeleton stands in.
let release; env.hold = new Promise((r) => { release = r; });
await page.goto(APP + '/datasets/ds_1?tab=health');
await page.waitForSelector('.ds-panel .skeleton', { timeout: 10000 });
check((await page.locator('.ds-panel [role="status"]').count()) >= 1, 'loading: the skeleton stands in');
env.hold = null; release();

// Check this version posts once and the tab moves to the running state.
env.health = none; env.posts = 0;
await visit('/datasets/ds_1?tab=health', '.ds-tab[aria-selected="true"]');
await page.getByRole('button', { name: 'Check this version' }).click();
await page.getByRole('progressbar', { name: 'Checking this version' }).waitFor({ timeout: 5000 });
check(env.posts === 1, 'Check this version: one POST and the tab shows the progress');
// Check again on a failed check posts once too.
env.health = failed;
await visit('/datasets/ds_1?tab=health', '.ds-tab[aria-selected="true"]');
await page.getByRole('button', { name: 'Check again' }).click();
await page.getByRole('progressbar', { name: 'Checking this version' }).waitFor({ timeout: 5000 });
check(env.posts === 2, 'Check again: one POST and the tab shows the progress');

// The old /health address lands on the dataset page with the Health tab open.
env.health = ready;
await page.goto(APP + '/datasets/ds_1/dsv_3/health');
await page.waitForFunction(() => location.pathname === '/datasets/ds_1', null, { timeout: 10000 });
const landed = new URL(page.url());
check(landed.searchParams.get('tab') === 'health' && landed.searchParams.get('version') === 'dsv_3', `the old address lands on the tab (${landed.search})`);
check((await page.getByRole('tab', { name: /Health/ }).getAttribute('aria-selected')) === 'true', 'the old address selects the Health tab');

// Show images lands on Images with the finding in the address and selected in the filter.
await visit('/datasets/ds_1?tab=health', '.ds-tab[aria-selected="true"]');
const row = page.getByRole('region', { name: 'Checks' }).getByText('Validation next to training').locator('xpath=ancestor::tr');
await row.getByRole('link', { name: 'Show images' }).click();
await page.waitForFunction(() => new URL(location.href).searchParams.get('tab') === 'images', null, { timeout: 10000 });
const shown = new URL(page.url());
check(shown.searchParams.get('finding') === 'Near copy' && shown.searchParams.get('version') === 'dsv_3', `Show images puts the finding in the address (${shown.search})`);
check((await page.getByRole('tab', { name: /Images/ }).getAttribute('aria-selected')) === 'true', 'Show images selects the Images tab');
check((await page.getByRole('combobox', { name: 'Finding' }).textContent()).includes('Near copy'), 'the finding filter shows the chosen finding');
check((await page.locator('.di-tile').count()) > 0, 'the gallery shows the images with that finding');

check(problems.length === 0, 'no page errors ' + problems.join('; '));
await browser.close();
if (fail.length) { console.log('FAILED:', fail.length); process.exit(1); }
console.log('problems: none');
