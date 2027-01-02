// Real-browser check of the oriented-box (OBB) screens (#459): the third group of the base-model picker, the family
// hint and licence line, and the results of an OBB run (four tiles, the Box angle loss view, no mask chart or tiles),
// in both themes. The API is mocked from the contract fixtures; the angle-loss series is built here deterministically.
import { launch } from './browser.mjs';
import fs from 'node:fs';

const FIX = new URL('../src/test/fixtures/', import.meta.url);
const fx = (name) => JSON.parse(fs.readFileSync(new URL(name, FIX), 'utf8'));
const APP = process.env.APP ?? 'http://localhost:5173';

const round4 = (n) => Number(n.toFixed(4));

// #176: the sample-prediction pictures, drawn as simple SVG frames (synthetic data, like train.mjs).
const frame = (i) => {
  const sky = ['#b9d3ea', '#c9cfd6', '#d8c9b4'][i % 3];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720"><rect width="1280" height="270" fill="${sky}"/><rect y="270" width="1280" height="450" fill="#7d8a6b"/><path d="M560 270 H720 L1220 720 H60 Z" fill="#5b6067"/><rect x="${-120}" y="${-75}" width="240" height="150" fill="none" stroke="#2f7df6" stroke-width="6" transform="translate(${360 + i * 90} 500) rotate(${-30 + i * 14})"/></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
};
// The portrait picture (540x720) of the frame the portrait state opens, so the drawn picture really is portrait.
const portraitFrame = (i) => {
  const sky = ['#b9d3ea', '#c9cfd6', '#d8c9b4'][i % 3];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="540" height="720" viewBox="0 0 540 720"><rect width="540" height="270" fill="${sky}"/><rect y="270" width="540" height="450" fill="#7d8a6b"/><path d="M230 270 H310 L480 720 H60 Z" fill="#5b6067"/><rect x="80" y="430" width="160" height="150" fill="none" stroke="#2f7df6" stroke-width="6"/></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
};
const frameLinks = (count) => ({ items: Array.from({ length: count }, (_, i) => ({ index: i + 1, url: state.portrait && i === 3 ? portraitFrame(i) : frame(i) })) });

// What the mocked API serves for the run the screens show.
const state = { runModel: 'yolo26n', family: 'ultralytics.obb', runState: 'complete', sampleCount: 6, portrait: false };

// The version the Train tool opens on: the address names it, and the versions list carries it as ready.
const versionDetail = { versionId: 'dsv_1', jobId: '1001', datasetId: 'ds_1', number: 1, name: 'v1', state: 'ready', frameCount: 90, classCounts: { car: 3 }, split: { train: 72, val: 18 } };

/** The run's metrics: the detection fixture with the family set and the contract's angle-loss metrics added per epoch. */
const runMetrics = () => {
  const base = fx(`training-run-${state.runState}.json`);
  if (state.family === 'ultralytics.detect') return base;
  const metrics = { ...base, family: 'ultralytics.obb' };
  metrics.epochs = base.epochs.map((p) => ({
    ...p,
    trainAngleLoss: round4(0.9 * Math.exp(-p.epoch / 10) + 0.12),
    valAngleLoss: round4(0.85 * Math.exp(-p.epoch / 10) + 0.15),
  }));
  metrics.documents = {
    ...base.documents,
    'sample-predictions': { type: 'sample-predictions', version: 1, items: Array.from({ length: state.sampleCount }, (_, i) => ({ index: i + 1, file: `frame-${i + 1}.jpg` })) },
  };
  return metrics;
};

const modelDetail = () =>
  state.family === 'ultralytics.obb'
    ? { runId: 'run-1', jobId: '1001', datasetId: 'ds_1', datasetName: 'clip', versionId: 'dsv_1', versionName: 'first cut', versionNumber: 1, modelId: 'yolo26s-obb', status: 'COMPLETED', settings: { modelId: 'yolo26s-obb', epochs: 50, batchSize: 16, imageSize: 640 }, startedAt: '2026-11-19T10:00:00+00:00', finishedAt: '2026-11-19T11:00:00+00:00', finalMetrics: { map50: 0.71 }, hasWeights: true }
    : { runId: 'run-1', jobId: '1001', datasetId: 'ds_1', datasetName: 'clip', versionId: 'dsv_1', versionName: 'first cut', versionNumber: 1, modelId: 'yolo26n', status: 'COMPLETED', settings: { modelId: 'yolo26n', epochs: 10, batchSize: 16, imageSize: 640 }, startedAt: '2026-11-19T10:00:00+00:00', finishedAt: '2026-11-19T11:00:00+00:00', finalMetrics: { map50: 0.71 }, hasWeights: true };

const json = (route, body, status = 200, headers = {}) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });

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
  if (p === '/api/v1/datasets/ds_1') return json(route, { datasetId: 'ds_1', name: 'Street', sourceJobIds: ['1001'], jobDeleted: false, versionCount: 1 });
  if (p === '/api/v1/datasets/ds_1/versions') return json(route, { items: [versionDetail] });
  if (p === '/api/v1/datasets/ds_1/versions/dsv_1') return json(route, versionDetail);
  if (p === '/api/v1/datasets/ds_1/versions/dsv_1/outputs') {
    const run1 = state.runState === 'running'
      ? { outputId: 'run-1', tool: 'train', kind: 'training', jobId: '1001', versionId: 'dsv_1', settings: { modelId: state.runModel }, state: 'TRAINING', percent: 46, createdAt: '2026-11-14T10:00:00+00:00', endedAt: null, error: null, result: null }
      : { outputId: 'run-1', tool: 'train', kind: 'training', jobId: '1001', versionId: 'dsv_1', settings: { modelId: state.runModel }, state: 'COMPLETED', percent: 100, createdAt: '2026-11-14T10:00:00+00:00', endedAt: '2026-11-14T10:30:00+00:00', error: null, result: { modelRunId: 'run-1' } };
    return json(route, { items: [run1] });
  }
  if (p === '/api/v1/compute/targets') return json(route, { default: 'cloud', targets: [{ type: 'cloud', available: true }] });
  if (p === '/api/v1/compute/machines') return json(route, { items: [] });
  if (p === '/api/v1/catalog/training-models') return json(route, fx('training-models.json'));
  if (p === '/api/v1/catalog/training-contract') return json(route, fx('training-contract.json'));
  if (p === '/api/v1/models/run-1') return json(route, modelDetail());
  if (p === '/api/v1/training-runs/run-1') return json(route, { runId: 'run-1', status: state.runState === 'running' ? 'TRAINING' : 'COMPLETED', metrics: runMetrics() });
  if (p === '/api/v1/training-runs/run-1/artifacts/predictions') return json(route, frameLinks(state.sampleCount));
  if (p.endsWith('/logs')) return json(route, { items: [], hasOlder: false, source: 'live' });
  if (p.endsWith('/events') || p.endsWith('/job-updates')) return json(route, { code: 'http.503' }, 503);
  return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
});

const fail = [];
const check = (ok, what) => {
  console.log(ok ? 'PASS' : 'FAIL', what);
  if (!ok) fail.push(what);
};

// One screenshot per state, in both themes.
async function shot(name) {
  await page.waitForTimeout(400);
  await page.screenshot({ path: `e2e/out/obb-${name}.png`, fullPage: true });
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'dark';
  });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `e2e/out/obb-${name}-dark.png`, fullPage: true });
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'light';
  });
  await page.waitForTimeout(400);
}

const contract = fx('training-contract.json');
const obbFamily = contract.families.find((f) => f.id === 'ultralytics.obb');
const obbTask = contract.tasks.find((t) => t.id === 'obb');
const theme = (t) => page.evaluate((v) => { document.documentElement.dataset.theme = v; }, t);

// The picker: the groups in contract order (mock: picker-licence-tags-obb-open).
await page.setViewportSize({ width: 1440, height: 1050 });
await page.goto(`${APP}/tools/train?dataset=ds_1&version=dsv_1`);
await page.waitForSelector('.train-tool-view', { timeout: 15000 });
await page.waitForTimeout(800);
await page.getByRole('button', { name: 'Base model' }).click();
await page.waitForSelector('.model-picker-pop', { timeout: 5000 });
await page.waitForTimeout(300);
const groups = await page.locator('.model-picker-group-label').allTextContents();
check(JSON.stringify(groups.map((g) => g.trim())) === JSON.stringify(contract.tasks.map((t) => t.label)), 'picker-open: the groups are in contract order (' + groups.join('|') + ')');
const obbGroup = page.getByRole('group', { name: obbTask.label });
const obbOptions = await obbGroup.getByRole('option').allTextContents();
check(obbOptions.length === 3 && obbOptions.every((o) => /-obb/.test(o) && o.includes('AGPL-3.0')), 'picker-open: the third group lists the three OBB models with their licence line (' + obbOptions.join(', ') + ')');
await shot('picker-open');

// Choosing yolo26s-obb: the family hint, the licence line with the AGPL warning, the earlier runs (mock: picker-licence-tags-obb-chosen).
await page.getByRole('option', { name: /^yolo26s-obb/ }).click();
await page.waitForTimeout(500);
const hint = (await page.locator('.setpanel-plain').allTextContents()).join('|');
check(hint.includes(obbFamily.help), 'picker-chosen: the hint is the OBB family help');
const licenceText = await page.locator('.licence-line').first().innerText();
check(licenceText.includes('AGPL-3.0'), 'picker-chosen: the licence line says AGPL-3.0');
// The compact licence line keeps the family warning behind its Details toggle.
await page.getByRole('button', { name: 'Details' }).click();
check((await page.locator('.model-licence .preset-note').filter({ hasText: obbFamily.licence.warning }).count()) === 1, 'picker-chosen: the AGPL warning is shown');
await page.getByRole('button', { name: 'Details' }).click();
check((await page.locator('.train-tool-table tbody tr').count()) === 1, 'picker-chosen: the earlier runs table lists the run');
await shot('picker-chosen');

// The model page of an OBB run (mock: results-obb-complete).
state.runModel = 'yolo26s-obb';
await page.setViewportSize({ width: 1440, height: 2150 });
await page.goto(`${APP}/models/run-1`);
await page.waitForSelector('.res-tile', { timeout: 15000 });
await page.waitForFunction(() => document.querySelector('.chart-canvas svg path') != null, { timeout: 15000 });
await page.waitForTimeout(800);
check((await page.locator('.res-tile').count()) === 4, 'results-complete: the four global score tiles');
check((await page.getByText('Mask accuracy (mAP)', { exact: true }).count()) === 0, 'results-complete: no mask chart');
check((await page.getByText(/mask/i).count()) === 0, 'results-complete: no mask text anywhere');
const views = await page.getByRole('radio').allTextContents();
check(['Box position', 'Box angle', 'Class name'].every((v) => views.includes(v)) && !views.includes('Mask shape'), 'results-complete: the loss chart offers Box position, Box angle, Class name (' + views.join('|') + ')');
const titles = (await page.locator('figcaption.chart-title').allTextContents()).map((t) => t.trim());
check(['Loss', 'Precision and recall', 'Accuracy'].every((t) => titles.some((x) => x.startsWith(t))), 'results-complete: loss, precision/recall and accuracy charts (' + titles.join('|') + ')');
check((await page.getByText('Confusion matrix').count()) >= 1, 'results-complete: the confusion matrix');
check((await page.getByText('Sample predictions').count()) >= 1 && (await page.locator('.res-samples img').count()) === 6, 'results-complete: six sample prediction pictures');
await page.getByRole('radio', { name: 'Box angle' }).click();
await page.waitForTimeout(600);
check((await page.getByRole('radio', { name: 'Box angle' }).getAttribute('aria-checked')) === 'true', 'results-complete: the Box angle view can be chosen');
check((await page.locator('.chart-canvas svg path').count()) > 0, 'results-complete: the angle loss is drawn');
await shot('results-complete');

// The sample card and its larger view (mock: results-obb-sample-open).
await page.setViewportSize({ width: 1440, height: 900 });
await page.goto(`${APP}/models/run-1`);
await page.waitForSelector('.res-samples img', { timeout: 15000 });
await page.locator('.res-samples').first().scrollIntoViewIfNeeded();
await page.locator('.res-samples img').nth(3).click();
await page.waitForSelector('.modal-panel', { timeout: 5000 });
check((await page.getByRole('dialog').count()) === 1, 'sample-open: clicking a picture opens the larger view');
await shot('sample-open');
await page.keyboard.press('Escape');

// The running state of an OBB run (mock: results-obb-running): the Train tool says a run is in progress and Start is off.
state.runState = 'running';
await page.goto(`${APP}/tools/train?dataset=ds_1&version=dsv_1`);
await page.waitForSelector('.train-tool-view', { timeout: 15000 });
await page.waitForTimeout(800);
check((await page.locator('.train-tool-banner').count()) === 1, 'results-running: a run in progress shows the banner');
check((await page.getByRole('button', { name: 'Start training' }).isDisabled()), 'results-running: a run in progress locks Start');
await shot('results-running');
state.runState = 'complete';

// A detection run is unchanged: four tiles, no angle view.
state.family = 'ultralytics.detect';
state.runModel = 'yolo26n';
await page.goto(`${APP}/models/run-1`);
await page.waitForSelector('.res-tile', { timeout: 15000 });
await page.waitForTimeout(800);
check((await page.locator('.res-tile').count()) === 4, 'detection: four score tiles');
check((await page.getByRole('radio', { name: 'Box angle' }).count()) === 0, 'detection: no Box angle view');

check(problems.length === 0, 'no page errors ' + problems.join('; '));
await browser.close();
process.exit(fail.length ? 1 : 0);
