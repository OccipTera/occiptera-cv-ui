// Real-browser check of the readiness advice (#165): the panel on the dataset page and the line in the Train form, in the states
// of docs/design/165-dataset-readiness/mocks at 1440x900, light and dark. Screenshots: e2e/out/readiness-*.png (the mocks' names).
import { launch } from './browser.mjs';
import fs from 'node:fs';

const FIX = new URL('../src/test/fixtures/', import.meta.url);
const fx = (name) => JSON.parse(fs.readFileSync(new URL(name, FIX), 'utf8'));
const APP = process.env.APP ?? 'http://localhost:5173';
const json = (route, body, status = 200, headers = {}) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });

const warn = (code, reason, nextStep, classIds = []) => ({ code, severity: 'warn', reason, nextStep, classIds });
const note = (code, reason, nextStep) => ({ code, severity: 'info', reason, nextStep, classIds: [] });
const PALLET = warn('class_rare', 'pallet has 12 labelled boxes, under a quarter of the average of 227 per class. The model will often miss it.', 'Label more pallets in the job and publish again, or remove the class if you do not need it.', ['2']);
const SMALL = note('small_dataset', '142 frames are labelled. That is enough to try, but expect a rough first model.', 'Train now to see where it struggles, then add frames where it misses.');
const version = (over) => ({ versionId: 'dsv_1', jobId: '1001', datasetId: 'ds_1', number: 1, name: 'v1', notes: '', createdAt: new Date(Date.now() - 7200000).toISOString(), source: 'draft', state: 'ready', error: null, ...over });
const VERSIONS = {
  warnings: version({ name: 'v2', number: 2, frameCount: 142, classCounts: { 0: 410, 1: 260, 2: 12 }, classNames: { 0: 'forklift', 1: 'person', 2: 'pallet' }, split: { train: 114, val: 28 }, readiness: [PALLET, SMALL] }),
  'single-class': version({ frameCount: 640, classCounts: { 0: 1920 }, classNames: { 0: '0' }, split: { train: 512, val: 128 }, readiness: [
    warn('unnamed_class', 'Class 0 is named "0", so the trained model will report what it finds as "0".', 'Rename the class in the job and publish again.', ['0']),
    note('single_class', 'Only one class is labelled (0). The model will find it but cannot tell it apart from other objects.', 'That is fine if this is all you need. To tell things apart, label a second class in the job and publish again.'),
  ] }),
  ok: version({ name: 'v3', number: 3, frameCount: 640, classCounts: { 0: 410, 1: 360, 2: 290 }, classNames: { 0: 'forklift', 1: 'person', 2: 'pallet' }, split: { train: 512, val: 128 }, readiness: [] }),
};
const state = { which: 'warnings', running: false };

const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.addInitScript(() => localStorage.setItem('onboarding_done', '1'));
const problems = [];
page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));

await page.route('**/config.json', (r) => json(r, { apiBaseUrl: 'http://api.test' }));
await page.route('http://api.test/**', async (route) => {
  const p = new URL(route.request().url()).pathname;
  const m = route.request().method();
  const v = VERSIONS[state.which];
  if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
  if (p === '/api/v1/auth/config') return json(route, { mode: 'disabled' });
  if (p === '/api/v1/me') return json(route, { userId: 1, displayName: 'Test User', status: 'active' });
  if (p === '/api/v1/me/preferences') return json(route, {});
  if (p === '/api/v1/me/notifications') return json(route, { items: [], unreadCount: 0, nextCursor: null });
  if (p === '/api/v1/me/activity') return json(route, { items: [], recent: [], activitySeenAt: null });
  if (p === '/health/ready') return json(route, { status: 'ready' });
  if (p === '/api/v1/jobs' && m === 'GET') return json(route, { items: [], total: 0, nextCursor: null });
  if (p === '/api/v1/datasets/ds_1') return json(route, { datasetId: 'ds_1', name: v.number === 1 && state.which === 'single-class' ? 'HIGH_RES_DATA' : 'Warehouse aisle 3', createdAt: v.createdAt, updatedAt: v.createdAt, sourceJobIds: ['1001'], sourceVideo: 'aisle3.mp4', jobDeleted: false, versionCount: 1, newestVersion: null, frameCount: v.frameCount, classCounts: v.classCounts, outputsCount: 0 });
  if (p === '/api/v1/datasets/ds_1/versions') return json(route, { items: [v] });
  if (p === `/api/v1/datasets/ds_1/versions/${v.versionId}`) return json(route, v);
  if (p.endsWith('/outputs')) {
    if (state.running) return json(route, { items: [{ outputId: 'run-1', tool: 'train', kind: 'training', jobId: '1001', versionId: v.versionId, settings: { modelId: 'yolo26n' }, state: 'TRAINING', percent: 46, createdAt: '2026-11-14T10:00:00+00:00', endedAt: null, error: null, result: null }] });
    return json(route, { items: [] });
  }
  if (p === '/api/v1/training-runs/run-1') return json(route, { runId: 'run-1', status: 'TRAINING', metrics: fx('training-run-running.json') });
  if (p === '/api/v1/compute/targets') return json(route, { default: 'cloud', targets: [{ type: 'cloud', available: true }, { type: 'machine', machineId: 'AG01', name: 'Studio PC', available: true }] });
  if (p === '/api/v1/compute/machines') return json(route, { items: [{ machineId: 'AG01', name: 'Studio PC', os: 'windows', connectorVersion: '1.0.0', online: true, status: 'idle', gpus: [{ name: 'RTX 3060', vramMb: 6144, freeVramMb: 6144, disabled: false }] }] });
  if (p === '/api/v1/catalog/training-models') return json(route, fx('training-models.json'));
  if (p === '/api/v1/catalog/training-contract') return json(route, fx('training-contract.json'));
  if (p.endsWith('/logs')) return json(route, { items: [], hasOlder: false, source: 'live' });
  if (p.endsWith('/events') || p.endsWith('/job-updates')) return json(route, { code: 'http.503' }, 503);
  return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
});

const fail = [];
const check = (ok, what) => { console.log(ok ? 'PASS' : 'FAIL', what); if (!ok) fail.push(what); };
const shot = async (kind, state, theme) => {
  // Switch the way a user's system does, so the app's theme store follows and the logo changes with it.
  await page.emulateMedia({ colorScheme: theme });
  await page.waitForTimeout(300);
  const logo = (await page.locator('img.side-logo-image:visible').getAttribute('src')) ?? '';
  check(logo.endsWith(theme === 'dark' ? 'logo-dark-bg.svg' : 'logo-light-bg.svg'), `${kind} ${state} ${theme}: the ${theme} logo`);
  await page.screenshot({ path: `e2e/out/${kind}-readiness-${state}${theme === 'dark' ? '-dark' : ''}.png` });
};
const visit = async (path, ready) => { await page.goto(APP + path); await page.waitForSelector(ready, { timeout: 15000 }); await page.waitForTimeout(800); };

for (const which of ['warnings', 'single-class', 'ok']) {
  state.which = which;
  await visit('/datasets/ds_1?tab=overview', '.kpis');
  if (which === 'ok') {
    check((await page.getByText('Looks ready to train. Checked: frames, validation split and classes.').count()) === 1, 'dataset ok: the quiet line');
    check((await page.locator('.readiness').count()) === 0, 'dataset ok: no panel');
  } else {
    check((await page.locator('.readiness-item').count()) === 2, `dataset ${which}: two items in the panel`);
    check((await page.getByRole('link', { name: 'Fix labels in the job' }).getAttribute('href')) === '/jobs/1001/review', `dataset ${which}: the link to the job`);
  }
  if (which === 'warnings') check((await page.getByRole('img', { name: 'Too few boxes' }).count()) === 1 && (await page.getByText('pallet').first().count()) === 1, 'dataset warnings: pallet is named and marked');
  if (which === 'single-class') check((await page.locator('.pd-balance-name').first().textContent()) === '0', 'dataset single-class: the class shown is named "0"');
  // The Health tab shows the same warnings as cards.
  await visit('/datasets/ds_1?tab=health', '.ds-tab[aria-selected="true"]');
  check((await page.locator('.readiness-card').count()) === (which === 'ok' ? 0 : 2), `health ${which}: the warnings as cards`);
  if (which !== 'ok') check((await page.getByRole('link', { name: 'Fix labels in the job' }).count()) === 2, `health ${which}: each card links to the job`);
  for (const theme of ['light', 'dark']) await shot('dataset', which, theme);
}

// The Train form: collapsed, expanded, clean, running.
state.which = 'warnings';
await visit('/datasets/ds_1/dsv_1/train'.replace('dsv_1', VERSIONS.warnings.versionId), '.train-layout');
check((await page.locator('.train-setup').first().evaluate((el) => el.firstElementChild.classList.contains('readiness-line'))), 'train: the line is the first thing in Setup');
// The side rail's fold buttons are named "Show or hide …", so every Show/Hide lookup is scoped to the readiness line.
const line = page.locator('.readiness-line');
check((await line.getByRole('button', { name: 'Show' }).getAttribute('aria-expanded')) === 'false', 'train: collapsed by default');
for (const theme of ['light', 'dark']) await shot('train', 'collapsed', theme);
await line.getByRole('button', { name: 'Show' }).click();
check((await page.locator('.readiness-line .readiness-item').count()) === 2, 'train: Show lists the items');
check((await page.getByRole('button', { name: 'Start training' }).isEnabled()), 'train: Start training stays enabled with warnings showing');
for (const theme of ['light', 'dark']) await shot('train', 'expanded', theme);
state.which = 'ok';
await visit('/datasets/ds_1/dsv_1/train'.replace('dsv_1', VERSIONS.ok.versionId), '.train-layout');
check((await page.locator('.readiness-line').count()) === 0, 'train: no line when nothing is flagged');
for (const theme of ['light', 'dark']) await shot('train', 'clean', theme);
state.which = 'warnings'; state.running = true;
await visit('/datasets/ds_1/dsv_1/train?run=run-1', '.train-layout');
await line.getByRole('button', { name: 'Show' }).click();
check((await page.locator('.readiness-line .readiness-item').count()) === 2 && (await page.locator('.train-setup[data-locked]').count()) === 1, 'train running: the line stays readable while the form is locked');
await line.getByRole('button', { name: 'Hide' }).click(); // the mock train-readiness-running shows the line collapsed
check((await line.getByRole('button', { name: 'Show' }).getAttribute('aria-expanded')) === 'false', 'train running: collapsed for the screenshots');
for (const theme of ['light', 'dark']) await shot('train', 'running', theme);

check(problems.length === 0, 'no page errors ' + problems.join('; '));
await browser.close();
if (fail.length) { console.log('FAILED:', fail.length); process.exit(1); }
console.log('all passed');
