// Real-browser check of the model licence line under the Base model choice (#242): the line, the Details
// panel, the warning, the not-recorded and loading states, the phone width, the source link rules and the
// free / licensed list. The models fixture now carries a licence per model, so the mock strips it (the
// 'not recorded' and javascript: / http: states need models without one).
import { launch } from './browser.mjs';
import fs from 'node:fs';

const FIX = new URL('../src/test/fixtures/', import.meta.url);
const fx = (name) => JSON.parse(fs.readFileSync(new URL(name, FIX), 'utf8'));

const contractFixture = fx('training-contract.json');
const modelsFixture = fx('training-models.json');
// The contract's own words for 'needs an agreement', so the check follows the fixture (which the API's contract test keeps current).
const hostedLabel = contractFixture.hostedUse.find((entry) => entry.id === 'needs-agreement').label;

// The licence states the mocks show: 'full' (the contract's licence record), 'none' (not recorded), 'string' (the old placeholder type).
const state = { licence: 'full', source: null, warning: null, extraModels: [], modelsDelay: 0 };

// The version the Train tool opens on: the address names it, and the versions list carries it as ready.
const versionDetail = { versionId: 'dsv_1', jobId: '1001', datasetId: 'ds_1', number: 1, name: 'v1', state: 'ready', frameCount: 90, classCounts: { car: 3 }, split: { train: 72, val: 18 } };

const contract = () => ({
  ...contractFixture,
  families: contractFixture.families.map((family) => ({
    ...family,
    licence:
      state.licence === 'full'
        ? { ...family.licence, ...(state.source ? { source: state.source } : {}), ...(state.warning ? { warning: state.warning } : {}) }
        : state.licence === 'string'
          ? 'AGPL-3.0'
          : null,
  })),
});
const models = () => [...modelsFixture.map((m) => ({ ...Object.fromEntries(Object.entries(m).filter(([key]) => key !== 'licence')), tier: 'free' })), ...state.extraModels];

const workspace = () => {
  const w = fx('job-workspace-annotated.json');
  w.video = { fileName: 'clip.webm', width: 640, height: 360, fps: 30, frameCount: 90 };
  w.media = { videoUrl: '/api/v1/jobs/1001/video', thumbnailUrl: null };
  w.workflow = { steps: { annotate: 'done', track: 'done', review: 'done', publish: 'done' }, unlockedUpTo: 'publish', trackingOutOfDate: false, objectsTotal: 1, objectsTracked: 1, objectsToTrack: 0, flaggedPending: 0, versions: 1, publishBlockers: [] };
  return w;
};

const json = (route, body, status = 200, headers = {}) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });

const browser = await launch();
// The mocks are 1440 px wide; the narrow state is 390 px, as its mock is.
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
  if (p === '/api/v1/datasets/ds_1') return json(route, { datasetId: 'ds_1', name: 'Street', sourceJobIds: ['1001'], jobDeleted: false, versionCount: 1 });
  if (p === '/api/v1/datasets/ds_1/versions') return json(route, { items: [versionDetail] });
  if (p === '/api/v1/datasets/ds_1/versions/dsv_1') return json(route, versionDetail);
  if (p === '/api/v1/datasets/ds_1/versions/dsv_1/outputs') return json(route, { items: [] });
  if (p === '/api/v1/compute/targets') return json(route, { default: 'cloud', targets: [{ type: 'cloud', available: true }] });
  if (p === '/api/v1/compute/machines') return json(route, { items: [] });
  if (p === '/api/v1/catalog/training-models') {
    if (state.modelsDelay) await new Promise((r) => setTimeout(r, state.modelsDelay));
    return json(route, models());
  }
  if (p === '/api/v1/catalog/training-contract') return json(route, contract());
  if (p.endsWith('/logs')) return json(route, { items: [], hasOlder: false, source: 'live' });
  if (p.endsWith('/events') || p.endsWith('/job-updates')) return json(route, { code: 'http.503' }, 503);
  return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
});

const fail = [];
const check = (ok, what) => { console.log(ok ? 'PASS' : 'FAIL', what); if (!ok) fail.push(what); };

const line = page.locator('.licence-line');
const warning = page.locator('.model-licence .preset-note');
const details = page.getByRole('button', { name: 'Details' });
const panel = page.locator('.licence-details');

// The fresh page with the first model chosen: the licence line and the family warning (mock licence-line-detect).
await page.goto((process.env.APP ?? 'http://localhost:5173') + '/tools/train?dataset=ds_1&version=dsv_1');
await page.waitForSelector('.train-tool-view', { timeout: 15000 });
await line.waitFor({ timeout: 15000 });
check((await line.count()) === 1, 'line-detect: one licence line under the Base model field');
check((await line.textContent())?.includes('AGPL-3.0') && (await line.textContent())?.includes(hostedLabel), 'line-detect: the line names the code and the hosted use');
check((await warning.count()) === 0, 'line-detect: the compact line keeps the family warning behind its Details toggle');
check((await details.getAttribute('aria-expanded')) === 'false', 'line-detect: Details starts closed');
await page.screenshot({ path: 'e2e/out/licence-line-detect.png' });
await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
await page.waitForTimeout(400);
await page.screenshot({ path: 'e2e/out/licence-line-detect-dark.png' });
await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
await page.waitForTimeout(400);

// The Details panel open (mock licence-line-details-open): the codes, the five obligations, the checked date, the source link.
await details.click();
check((await details.getAttribute('aria-expanded')) === 'true', 'details-open: Details reports aria-expanded true');
check((await warning.count()) === 1 && ((await warning.textContent()) ?? '').startsWith('A model trained with this family is covered by AGPL-3.0.'), 'details-open: the family warning shows with the record open');
check((await panel.count()) === 1, 'details-open: the panel is shown');
check((await panel.locator('li').count()) === 5, 'details-open: five obligations are listed');
check((await panel.getByText('Terms checked 21 Dec 2026').count()) === 1, 'details-open: the terms date reads 21 Dec 2026');
const source = panel.getByRole('link');
check((await source.count()) === 1 && (await source.getAttribute('href')) === 'https://www.ultralytics.com/licensing', 'details-open: the https source is a link to the vendor page');
check((await source.getAttribute('rel')) === 'noopener noreferrer' && (await source.getAttribute('target')) === '_blank', 'details-open: the link opens in a new tab, safely');
await page.screenshot({ path: 'e2e/out/licence-line-details-open.png' });
await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
await page.waitForTimeout(400);
await page.screenshot({ path: 'e2e/out/licence-line-details-open-dark.png' });
await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
await page.waitForTimeout(400);
await details.click();
check((await details.getAttribute('aria-expanded')) === 'false', 'details-open: Details closes again');

// The segmentation model shows the same line (mock licence-line-segment).
await page.getByRole('button', { name: 'Base model' }).click();
await page.getByRole('option', { name: 'yolo26s-seg' }).click();
await line.waitFor({ timeout: 5000 });
check((await line.count()) === 1 && (await line.textContent())?.includes('AGPL-3.0'), 'line-segment: the segmentation model shows the same line');
await details.click();
check((await warning.count()) === 1, 'line-segment: the family warning shows with the record open');
await details.click();
await page.screenshot({ path: 'e2e/out/licence-line-segment.png' });
await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
await page.waitForTimeout(400);
await page.screenshot({ path: 'e2e/out/licence-line-segment-dark.png' });
await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
await page.waitForTimeout(400);

// No licence recorded (mock licence-not-recorded): the muted line, no Details, no warning.
state.licence = 'none';
await page.reload();
await page.waitForSelector('.train-tool-view', { timeout: 15000 });
await page.getByText('Licence not recorded yet').waitFor({ timeout: 8000 }).catch(async () => { await page.screenshot({ path: 'e2e/out/debug-none.png' }); console.log(await page.locator('.train-tool-view').innerText()); });
check((await page.getByText('Licence not recorded yet').count()) === 1, 'not-recorded: the muted line says so');
check((await details.count()) === 0, 'not-recorded: no Details toggle');
check((await warning.count()) === 0, 'not-recorded: no warning');
await page.screenshot({ path: 'e2e/out/licence-not-recorded.png' });
await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
await page.waitForTimeout(400);
await page.screenshot({ path: 'e2e/out/licence-not-recorded-dark.png' });
await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
await page.waitForTimeout(400);
state.licence = 'full';

// While the models are loading (mock licence-loading): no licence block at all.
state.modelsDelay = 4000;
await page.reload();
await page.waitForSelector('.train-tool-view', { timeout: 15000 });
check((await page.locator('.model-licence').count()) === 0, 'loading: no licence line while the models load');
await page.screenshot({ path: 'e2e/out/licence-loading.png' });
await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
await page.waitForTimeout(400);
await page.screenshot({ path: 'e2e/out/licence-loading-dark.png' });
await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
await page.waitForTimeout(400);
state.modelsDelay = 0;
await line.waitFor({ timeout: 15000 });

// The phone width (mock licence-line-narrow): the line wraps inside the column.
await page.setViewportSize({ width: 390, height: 900 });
await page.waitForTimeout(400);
check((await line.count()) === 1, 'line-narrow: the line is there at 390 px');
await page.screenshot({ path: 'e2e/out/licence-line-narrow.png' });
await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
await page.waitForTimeout(400);
await page.screenshot({ path: 'e2e/out/licence-line-narrow-dark.png' });
await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
await page.waitForTimeout(400);
await page.setViewportSize({ width: 1440, height: 900 });
await page.waitForTimeout(400);

// A javascript: source is plain text, never a link.
state.source = 'javascript:alert(1)';
await page.reload();
await page.waitForSelector('.train-tool-view', { timeout: 15000 });
await details.waitFor({ timeout: 15000 });
await details.click();
check((await panel.getByRole('link').count()) === 0, 'source: a javascript: source is not a link');
check((await panel.getByText('javascript:alert(1)').count()) === 1, 'source: the javascript: source shows as plain text');
state.source = null;

// Source links, escaping, the tier filter and the keyboard.
// http: source is text, not a link.
state.source = 'http://example.com/licence';
await page.reload();
await page.waitForSelector('.train-tool-view', { timeout: 15000 });
await details.waitFor({ timeout: 15000 });
await details.click();
check((await panel.getByRole('link').count()) === 0, 'an http: source is not a link');
check((await panel.getByText('http://example.com/licence').count()) === 1, 'the http: source shows as text');
state.source = null;
// HTML in the warning shows literally (the compact line keeps it behind its Details toggle).
state.warning = '<img src=x onerror="window.__xss=1"><b>bold</b>';
await page.reload();
await page.waitForSelector('.train-tool-view', { timeout: 15000 });
await details.waitFor({ timeout: 15000 });
await details.click();
await warning.waitFor({ timeout: 15000 });
check(((await warning.textContent()) ?? '').includes('<img src=x onerror="window.__xss=1"><b>bold</b>'), 'HTML in the warning shows as literal text');
check((await warning.locator('img, b').count()) === 0 && !(await page.evaluate(() => window.__xss)), 'no element or script came from the warning');
await page.screenshot({ path: 'e2e/out/licence-qa-html-warning.png' });
state.warning = null;
// A licensed model is hidden from the list.
state.extraModels = [{ ...modelsFixture[0], id: 'paid-model-x', name: 'paid-model-x', label: 'paid-model-x', tier: 'licensed' }];
await page.reload();
await page.waitForSelector('.train-tool-view', { timeout: 15000 });
await line.waitFor({ timeout: 15000 });
await page.getByRole('button', { name: 'Base model' }).click();
await page.waitForTimeout(300);
const optionText = await page.locator('body').innerText();
check(optionText.includes('yolo26s') && optionText.includes('yolo26m'), '(control) the open list shows the free models');
await page.keyboard.press('Escape');
check(!optionText.includes('paid-model-x'), 'a licensed model is not in the base model list');
state.extraModels = [];
// Details by keyboard.
await page.reload();
await page.waitForSelector('.train-tool-view', { timeout: 15000 });
await details.waitFor({ timeout: 15000 });
await details.focus();
await page.keyboard.press('Enter');
check((await details.getAttribute('aria-expanded')) === 'true', 'Enter opens Details');
await page.keyboard.press('Space');
check((await details.getAttribute('aria-expanded')) === 'false', 'Space closes Details');

console.log('problems:', problems.length ? problems.join('; ') : 'none');
check(problems.length === 0, 'no page errors ' + problems.join('; '));
await browser.close();
process.exit(fail.length ? 1 : 0);