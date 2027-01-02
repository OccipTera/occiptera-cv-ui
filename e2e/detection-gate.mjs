// The detection gate (#293): screenshots of the Train page and the results panel of a DETECTION run, into the
// folder the OUT environment variable names (default e2e/out/gate), so the lead can run it before and after a
// change and compare the PNGs byte for byte. The API is mocked from the detection fixtures, as in train.mjs.
// Deterministic: the clock is frozen (the model page shows relative times), the charts are waited for, and every
// screenshot is taken 800 ms after the last render.
import { launch } from './browser.mjs';
import fs from 'node:fs';
import path from 'node:path';

const FIX = new URL('../src/test/fixtures/', import.meta.url);
const fx = (name) => JSON.parse(fs.readFileSync(new URL(name, FIX), 'utf8'));
const APP = process.env.APP ?? 'http://localhost:5173';
const OUT = process.env.OUT ?? 'e2e/out/gate';
fs.mkdirSync(OUT, { recursive: true });

// #176: the sample-prediction pictures, drawn as simple SVG frames (synthetic data, like train.mjs).
const frame = (i) => {
  const sky = ['#b9d3ea', '#c9cfd6', '#d8c9b4'][i % 3];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720"><rect width="1280" height="270" fill="${sky}"/><rect y="270" width="1280" height="450" fill="#7d8a6b"/><path d="M560 270 H720 L1220 720 H60 Z" fill="#5b6067"/><rect x="${120 + i * 90}" y="430" width="240" height="150" fill="none" stroke="#2f7df6" stroke-width="6"/></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
};
const frameLinks = () => ({ items: Array.from({ length: 6 }, (_, i) => ({ index: i + 1, url: frame(i) })) });

// The version the Train tool opens on: the address names it, and the versions list carries it as ready.
const versionDetail = { versionId: 'dsv_1', jobId: '1001', datasetId: 'ds_1', number: 1, name: 'v1', state: 'ready', frameCount: 90, classCounts: { car: 3 }, split: { train: 72, val: 18 } };

const json = (route, body, status = 200, headers = {}) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });

const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
await page.addInitScript(() => localStorage.setItem('onboarding_done', '1'));
// The model page shows "Started … ago": freeze the clock so two runs write the same words.
await page.clock.install({ time: new Date('2026-12-19T12:00:00Z') });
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
    return json(route, { items: [{ outputId: 'run-1', tool: 'train', kind: 'training', jobId: '1001', versionId: 'dsv_1', settings: { modelId: 'yolo26n' }, state: 'COMPLETED', percent: 100, createdAt: '2026-11-14T10:00:00+00:00', endedAt: '2026-11-14T10:30:00+00:00', error: null, result: { modelRunId: 'run-1' } }] });
  }
  if (p === '/api/v1/compute/targets') return json(route, { default: 'cloud', targets: [{ type: 'cloud', available: true }] });
  if (p === '/api/v1/compute/machines') return json(route, { items: [] });
  if (p === '/api/v1/catalog/training-models') return json(route, fx('training-models.json'));
  if (p === '/api/v1/catalog/training-contract') return json(route, fx('training-contract.json'));
  if (p === '/api/v1/models/run-1') return json(route, { runId: 'run-1', jobId: '1001', datasetId: 'ds_1', datasetName: 'clip', versionId: 'dsv_1', versionName: 'first cut', versionNumber: 1, modelId: 'yolo26n', status: 'COMPLETED', settings: { modelId: 'yolo26n', epochs: 10, batchSize: 16, imageSize: 640 }, startedAt: '2026-11-19T10:00:00+00:00', finishedAt: '2026-11-19T11:00:00+00:00', finalMetrics: { map50: 0.71 }, hasWeights: true });
  if (p === '/api/v1/training-runs/run-1') {
    const metrics = fx('training-run-complete.json');
    metrics.documents = {
      ...metrics.documents,
      'sample-predictions': { type: 'sample-predictions', version: 1, items: Array.from({ length: 6 }, (_, i) => ({ index: i + 1, file: `frame-${i + 1}.jpg` })) },
    };
    return json(route, { runId: 'run-1', status: 'COMPLETED', metrics });
  }
  if (p === '/api/v1/training-runs/run-1/artifacts/predictions') return json(route, frameLinks());
  if (p.endsWith('/logs')) return json(route, { items: [], hasOlder: false, source: 'live' });
  if (p.endsWith('/events') || p.endsWith('/job-updates')) return json(route, { code: 'http.503' }, 503);
  return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
});

const fail = [];
const check = (ok, what) => {
  console.log(ok ? 'PASS' : 'FAIL', what);
  if (!ok) fail.push(what);
};

// The Train page fresh, at the mock's height, in both themes.
await page.goto(`${APP}/tools/train?dataset=ds_1&version=dsv_1`);
await page.waitForSelector('.train-tool-view', { timeout: 15000 });
await page.waitForTimeout(800);
await page.setViewportSize({ width: 1440, height: 1300 });
await page.waitForTimeout(800);
await page.screenshot({ path: path.join(OUT, 'train-fresh.png'), fullPage: true });
await page.evaluate(() => {
  document.documentElement.dataset.theme = 'dark';
});
await page.waitForTimeout(800);
await page.screenshot({ path: path.join(OUT, 'train-fresh-dark.png'), fullPage: true });
await page.evaluate(() => {
  document.documentElement.dataset.theme = 'light';
});
await page.waitForTimeout(800);

// The base-model list open.
await page.getByRole('button', { name: 'Base model' }).click();
await page.waitForSelector('.model-picker-pop', { timeout: 5000 });
await page.waitForTimeout(800);
await page.screenshot({ path: path.join(OUT, 'train-picker-open.png'), fullPage: true });
await page.keyboard.press('Escape');
await page.waitForTimeout(400);

// The results panel of the detection run, full page at 1440 wide, in both themes.
await page.goto(`${APP}/models/run-1`);
await page.waitForSelector('.res-tiles', { timeout: 15000 });
await page.waitForFunction(() => document.querySelector('.chart-canvas svg path') != null, { timeout: 15000 });
await page.waitForTimeout(800);
check((await page.locator('.res-tile').count()) === 4, 'detection gate: four score tiles');
await page.setViewportSize({ width: 1440, height: 2150 });
await page.waitForTimeout(800);
await page.screenshot({ path: path.join(OUT, 'results.png'), fullPage: true });
await page.evaluate(() => {
  document.documentElement.dataset.theme = 'dark';
});
await page.waitForTimeout(800);
await page.screenshot({ path: path.join(OUT, 'results-dark.png'), fullPage: true });
await page.evaluate(() => {
  document.documentElement.dataset.theme = 'light';
});
await page.waitForTimeout(800);

// The sample card, scrolled into view at 1440x900.
await page.setViewportSize({ width: 1440, height: 900 });
await page.waitForTimeout(800);
await page.locator('.res-card-wide').scrollIntoViewIfNeeded();
await page.waitForTimeout(800);
// A detection run leaves no sample-masks document, so its frames are bare pictures (no .res-frame wrapper).
check((await page.locator('.res-samples img').count()) === 6, 'detection gate: six pictures in the sample card');
await page.screenshot({ path: path.join(OUT, 'results-samples.png') });

check(problems.length === 0, 'no page errors ' + problems.join('; '));
await browser.close();
process.exit(fail.length ? 1 : 0);