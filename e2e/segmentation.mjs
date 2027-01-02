// Real-browser check of the segmentation screens (#293): the grouped base-model picker on the Train page, the
// results panel of a segmentation run, and the sample-masks overlay card, in every mock state and both themes.
// The API is mocked from the contract fixtures; the segmentation metrics and the sample-masks document are
// built here from a deterministic sequence, so two runs of this script see the same data.
import { launch } from './browser.mjs';
import fs from 'node:fs';

const FIX = new URL('../src/test/fixtures/', import.meta.url);
const fx = (name) => JSON.parse(fs.readFileSync(new URL(name, FIX), 'utf8'));
const APP = process.env.APP ?? 'http://localhost:5173';

const round4 = (n) => Number(n.toFixed(4));

// #176: the sample-prediction pictures, drawn as simple SVG frames (synthetic data, like train.mjs).
const frame = (i) => {
  const sky = ['#b9d3ea', '#c9cfd6', '#d8c9b4'][i % 3];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720"><rect width="1280" height="270" fill="${sky}"/><rect y="270" width="1280" height="450" fill="#7d8a6b"/><path d="M560 270 H720 L1220 720 H60 Z" fill="#5b6067"/><rect x="${120 + i * 90}" y="430" width="240" height="150" fill="none" stroke="#2f7df6" stroke-width="6"/></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
};
// The portrait picture (540x720) of the frame the portrait state opens, so the drawn picture really is portrait.
const portraitFrame = (i) => {
  const sky = ['#b9d3ea', '#c9cfd6', '#d8c9b4'][i % 3];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="540" height="720" viewBox="0 0 540 720"><rect width="540" height="270" fill="${sky}"/><rect y="270" width="540" height="450" fill="#7d8a6b"/><path d="M230 270 H310 L480 720 H60 Z" fill="#5b6067"/><rect x="80" y="430" width="160" height="150" fill="none" stroke="#2f7df6" stroke-width="6"/></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
};
const frameLinks = (count) => ({ items: Array.from({ length: count }, (_, i) => ({ index: i + 1, url: state.portrait && i === 3 ? portraitFrame(i) : frame(i) })) });

// A seeded sequence (an LCG): the sample-masks document is generated from it, never from Math.random.
const lcg = (seed) => {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
};

/** The run's sample-masks document: one to six frames, each with 2-4 detections (class, confidence, box, polygon). */
const sampleMasksDoc = (count, mode, portrait) => {
  const rnd = lcg(20261219);
  const items = [];
  for (let i = 1; i <= count; i++) {
    const width = i === 3 ? 1920 : portrait && i === 4 ? 540 : 1280;
    const height = i === 3 ? 1080 : 720;
    const detections = [];
    const nDet = 2 + (i % 3);
    for (let k = 0; k < nDet; k++) {
      const classId = (i + k) % 3;
      const confidence = round4(0.55 + ((i * 13 + k * 29) % 41) / 100);
      const bw = 0.16 + ((i + k) % 3) * 0.07;
      const bh = 0.2 + ((i * 2 + k) % 3) * 0.08;
      const x1 = 0.03 + ((i * 5 + k * 3) % 7) * 0.13;
      const y1 = 0.08 + ((i * 3 + k * 5) % 5) * 0.16;
      const x2 = Math.min(0.97, x1 + bw);
      const y2 = Math.min(0.97, y1 + bh);
      const nPts = 8 + ((i + k) % 7);
      const cx = (x1 + x2) / 2;
      const cy = (y1 + y2) / 2;
      const rx = ((x2 - x1) / 2) * 0.92;
      const ry = ((y2 - y1) / 2) * 0.92;
      const polygon = [];
      for (let j = 0; j < nPts; j++) {
        const a = (2 * Math.PI * j) / nPts;
        const w = 0.8 + 0.2 * rnd();
        polygon.push([round4(cx + rx * Math.cos(a) * w), round4(cy + ry * Math.sin(a) * w)]);
      }
      // The unreadable state: a polygon of two points, which the app's schema refuses (it needs three).
      if (mode === 'unreadable') polygon.length = 2;
      detections.push({ classId, confidence, box: [round4(x1), round4(y1), round4(x2), round4(y2)], polygon });
    }
    items.push({ index: i, width, height, detections });
  }
  return { type: 'sample-masks', version: 1, classes: ['person', 'forklift', 'pallet'], items };
};

// What the mocked API serves for the run the screens show.
const state = { family: 'ultralytics.segment', runState: 'complete', masks: 'valid', sampleCount: 6, portrait: false };

// The version the Train tool opens on: the address names it, and the versions list carries it as ready.
const versionDetail = { versionId: 'dsv_1', jobId: '1001', datasetId: 'ds_1', number: 1, name: 'v1', state: 'ready', frameCount: 90, classCounts: { car: 3 }, split: { train: 72, val: 18 } };

/** The run's metrics: the detection fixture with the family set and the contract's mask metrics added per epoch. */
const runMetrics = () => {
  const base = fx(`training-run-${state.runState}.json`);
  if (state.family === 'ultralytics.detect') return base;
  const metrics = { ...base, family: 'ultralytics.segment' };
  metrics.epochs = base.epochs.map((p) => {
    const e = p.epoch;
    return {
      ...p,
      maskMap5095: round4(0.06 + 0.58 * (1 - Math.exp(-e / 9))),
      maskMap50: round4(0.2 + 0.7 * (1 - Math.exp(-e / 7))),
      trainSegLoss: round4(1.8 * Math.exp(-e / 10) + 0.35),
      valSegLoss: round4(1.7 * Math.exp(-e / 10) + 0.4),
      maskPrecision: round4(0.4 + 0.5 * (1 - Math.exp(-e / 8))),
      maskRecall: round4(0.35 + 0.5 * (1 - Math.exp(-e / 8))),
    };
  });
  metrics.documents = {
    ...base.documents,
    'sample-predictions': { type: 'sample-predictions', version: 1, items: Array.from({ length: state.sampleCount }, (_, i) => ({ index: i + 1, file: `frame-${i + 1}.jpg` })) },
  };
  if (state.masks !== 'none') metrics.documents['sample-masks'] = sampleMasksDoc(state.sampleCount, state.masks, state.portrait);
  return metrics;
};

const modelDetail = () =>
  state.family === 'ultralytics.segment'
    ? { runId: 'run-1', jobId: '1001', datasetId: 'ds_1', datasetName: 'clip', versionId: 'dsv_1', versionName: 'first cut', versionNumber: 1, modelId: 'yolo26s-seg', status: 'COMPLETED', settings: { modelId: 'yolo26s-seg', epochs: 50, batchSize: 16, imageSize: 640 }, startedAt: '2026-11-19T10:00:00+00:00', finishedAt: '2026-11-19T11:00:00+00:00', finalMetrics: { map50: 0.71 }, hasWeights: true }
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
      ? { outputId: 'run-1', tool: 'train', kind: 'training', jobId: '1001', versionId: 'dsv_1', settings: { modelId: 'yolo26s-seg' }, state: 'TRAINING', percent: 46, createdAt: '2026-11-14T10:00:00+00:00', endedAt: null, error: null, result: null }
      : { outputId: 'run-1', tool: 'train', kind: 'training', jobId: '1001', versionId: 'dsv_1', settings: { modelId: 'yolo26s-seg' }, state: 'COMPLETED', percent: 100, createdAt: '2026-11-14T10:00:00+00:00', endedAt: '2026-11-14T10:30:00+00:00', error: null, result: { modelRunId: 'run-1' } };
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
// Two boxes agree within 1 px (getBoundingClientRect returns fractional pixels).
const sameBox = (a, b) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= 1);

// One screenshot per state and theme, at the size the state was set to (a resize closes the open select, so the
// script sets the viewport before it interacts, never inside shot()).
async function shot(name) {
  await page.waitForTimeout(400);
  await page.screenshot({ path: `e2e/out/seg-${name}.png`, fullPage: true });
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'dark';
  });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `e2e/out/seg-${name}-dark.png`, fullPage: true });
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'light';
  });
  await page.waitForTimeout(400);
}

const contract = fx('training-contract.json');
const segmentFamily = contract.families.find((f) => f.id === 'ultralytics.segment');

// The Train page: the base-model picker open, grouped by task (mock: train-setup-model-picker-open).
await page.setViewportSize({ width: 1440, height: 1050 });
await page.goto(`${APP}/tools/train?dataset=ds_1&version=dsv_1`);
await page.waitForSelector('.train-tool-view', { timeout: 15000 });
await page.waitForTimeout(800);
await page.getByRole('button', { name: 'Base model' }).click();
await page.waitForSelector('.model-picker-pop', { timeout: 5000 });
await page.waitForTimeout(300);
const groupLabels = (await page.locator('.model-picker-group-label').allTextContents()).join('|');
check(groupLabels.includes('Object detection') && groupLabels.includes('Instance segmentation'), 'picker-open: the list groups the models by task (' + groupLabels + ')');
await shot('picker-open');

// Choosing yolo26s-seg: the hint under the control is the segmentation family's help (mock: -segmentation-chosen).
await page.getByRole('option', { name: /^yolo26s-seg/ }).click();
await page.waitForTimeout(400);
const hint = (await page.locator('.setpanel-plain').allTextContents()).join('|');
check(hint.includes(segmentFamily.help), 'picker-segmentation-chosen: the hint is the segmentation family help');
await shot('picker-segmentation-chosen');

// The model page of a segmentation run: five tiles, the mask chart, the Mask shape switch, the sample card (mock: results-segmentation-complete).
await page.setViewportSize({ width: 1440, height: 2150 });
await page.goto(`${APP}/models/run-1`);
await page.waitForSelector('.res-card-wide', { timeout: 15000 });
await page.waitForFunction(() => document.querySelector('.chart-canvas svg path') != null, { timeout: 15000 });
await page.waitForTimeout(800);
check((await page.locator('.res-tiles-5').count()) === 1, 'results-complete: the tiles carry the five-column class');
check((await page.locator('.res-tile').count()) === 5, 'results-complete: five score tiles');
check((await page.getByText('Box mAP50-95', { exact: true }).count()) >= 1, 'results-complete: a tile is named "Box mAP50-95"');
check((await page.locator('figcaption.chart-title').filter({ hasText: 'Mask accuracy (mAP)' }).count()) === 1, 'results-complete: the mask accuracy chart is titled');
check((await page.getByRole('radio', { name: 'Mask shape' }).count()) === 1, 'results-complete: the Loss chart offers the Mask shape view');
await shot('results-complete');

// The running state of a segmentation run (mock: results-segmentation-running): the Train tool says a run is in progress and Start is off.
state.runState = 'running';
await page.goto(`${APP}/tools/train?dataset=ds_1&version=dsv_1`);
await page.waitForSelector('.train-tool-view', { timeout: 15000 });
await page.waitForTimeout(800);
check((await page.locator('.train-tool-banner').count()) === 1, 'results-running: a run in progress shows the banner');
check((await page.getByRole('button', { name: 'Start training' }).isDisabled()), 'results-running: a run in progress locks Start');
await shot('results-running');
state.runState = 'complete';

// The sample card: six frames with outlines, boxes and labels (mock: sample-masks-grid-six).
await page.setViewportSize({ width: 1440, height: 900 });
await page.goto(`${APP}/models/run-1`);
await page.waitForSelector('.res-card-wide', { timeout: 15000 });
await page.waitForTimeout(800);
await page.locator('.res-card-wide').scrollIntoViewIfNeeded();
await page.waitForTimeout(300);
check((await page.locator('.res-frame').count()) === 6, 'samples-grid-six: six pictures in the card');
check((await page.locator('svg.res-overlay polygon.res-mask').count()) > 0, 'samples-grid-six: the outlines are drawn over the frames');
// The app hides the overlay labels while a frame is narrower than 240 px (six in a row at 1440 are ~150 px), so the
// class-and-confidence labels are read from the pictures' accessible names here; the larger view draws them (below).
const alts = await page.locator('.res-frame img').evaluateAll((imgs) => imgs.map((img) => img.getAttribute('alt') ?? ''));
check(alts.some((a) => /: .*(person|forklift|pallet) 0\.\d{2}/.test(a)), 'samples-grid-six: the pictures carry the class and confidence labels (' + (alts[0] ?? '').slice(0, 60) + ')');
await shot('samples-grid-six');

// The larger view of frame 4 (mock: sample-masks-open).
await page.locator('.res-sample').nth(3).click();
await page.waitForSelector('.modal-panel', { timeout: 5000 });
await page.waitForTimeout(300);
check((await page.getByRole('dialog').count()) === 1, 'samples-open: clicking a picture opens the dialog');
const bigLabels = (await page.locator('.modal-panel .res-label').allTextContents());
check(bigLabels.some((t) => /^(person|forklift|pallet) 0\.\d{2}$/.test(t)), 'samples-open: the larger view draws the class labels (' + bigLabels.slice(0, 3).join(', ') + ')');
await shot('samples-open');
await page.keyboard.press('Escape');
await page.waitForTimeout(300);

// The portrait frame (540x720) opened larger (Q117): the overlay and the labels cover exactly the drawn picture.
state.portrait = true;
await page.reload();
await page.waitForSelector('.res-card-wide', { timeout: 15000 });
await page.waitForTimeout(800);
await page.locator('.res-card-wide').scrollIntoViewIfNeeded();
await page.waitForTimeout(300);
// The grid thumbnail of the portrait frame: the overlay's box equals the picture's box.
const gridPortrait = await page.locator('.res-frame[data-frame-index="3"]').evaluate((frame) => {
  const img = frame.querySelector('img').getBoundingClientRect();
  const svg = frame.querySelector('svg.res-overlay').getBoundingClientRect();
  return { img: [img.left, img.top, img.width, img.height], svg: [svg.left, svg.top, svg.width, svg.height] };
});
check(sameBox(gridPortrait.img, gridPortrait.svg), "samples-portrait-grid: the grid thumbnail's overlay equals the picture");
// The larger view of the portrait frame: the same, and the overlay is no taller than 96vh.
await page.locator('.res-sample').nth(3).click();
await page.waitForSelector('.modal-panel', { timeout: 5000 });
await page.waitForTimeout(300);
const dialogPortrait = await page.locator('.modal-panel .res-frame').evaluate((frame) => {
  const img = frame.querySelector('img').getBoundingClientRect();
  const svg = frame.querySelector('svg.res-overlay').getBoundingClientRect();
  return { img: [img.left, img.top, img.width, img.height], svg: [svg.left, svg.top, svg.width, svg.height], vh: window.innerHeight };
});
check(sameBox(dialogPortrait.img, dialogPortrait.svg), 'samples-portrait-open: the overlay equals the picture in the dialog');
check(dialogPortrait.svg[3] <= 0.96 * dialogPortrait.vh + 1, 'samples-portrait-open: the overlay is no taller than 96vh');
await shot('samples-portrait-open');
await page.keyboard.press('Escape');
await page.waitForTimeout(300);
state.portrait = false;

// Boxes and Labels switched off (mock: sample-masks-boxes-off).
await page.locator('.res-toggle', { hasText: 'Boxes' }).click();
await page.locator('.res-toggle', { hasText: 'Labels' }).click();
await page.waitForTimeout(300);
check((await page.locator('.res-scope').first().getAttribute('data-boxes')) === 'off', 'samples-boxes-off: the scope says data-boxes="off"');
check((await page.locator('.res-scope').first().getAttribute('data-labels')) === 'off', 'samples-boxes-off: the scope says data-labels="off"');
await shot('samples-boxes-off');

// The document present but unreadable (mock: sample-masks-masks-unreadable).
state.masks = 'unreadable';
await page.reload();
await page.waitForSelector('.res-card-wide', { timeout: 15000 });
await page.waitForTimeout(800);
await page.locator('.res-card-wide').scrollIntoViewIfNeeded();
await page.waitForTimeout(300);
check((await page.getByText('The outlines for this run could not be read, so the frames are shown without them.').count()) === 1, 'samples-masks-unreadable: the quiet note says the outlines could not be read');
check((await page.locator('svg.res-overlay').count()) === 0, 'samples-masks-unreadable: no overlay is drawn');
await shot('samples-masks-unreadable');

// Three items and three pictures (mock: sample-masks-three-frames).
state.masks = 'valid';
state.sampleCount = 3;
await page.reload();
await page.waitForSelector('.res-card-wide', { timeout: 15000 });
await page.waitForTimeout(800);
await page.locator('.res-card-wide').scrollIntoViewIfNeeded();
await page.waitForTimeout(300);
check((await page.locator('.res-frame').count()) === 3, 'samples-three-frames: three pictures in the card');
await shot('samples-three-frames');

// The narrow and phone viewports (mocks: sample-masks-narrow-grid-six, sample-masks-phone-grid-six).
state.sampleCount = 6;
await page.reload();
await page.waitForSelector('.res-card-wide', { timeout: 15000 });
await page.waitForTimeout(800);
await page.locator('.res-card-wide').scrollIntoViewIfNeeded();
await page.waitForTimeout(300);
await page.setViewportSize({ width: 900, height: 900 });
await page.waitForTimeout(400);
await page.locator('.res-card-wide').scrollIntoViewIfNeeded();
await page.waitForTimeout(300);
await shot('samples-narrow');
await page.setViewportSize({ width: 390, height: 844 });
await page.waitForTimeout(400);
await page.locator('.res-card-wide').scrollIntoViewIfNeeded();
await page.waitForTimeout(300);
await shot('samples-phone');

// A DETECTION run is unchanged: no mask chart, four tiles, no overlay.
state.family = 'ultralytics.detect';
await page.goto(`${APP}/models/run-1`);
await page.waitForSelector('.res-tiles', { timeout: 15000 });
await page.waitForTimeout(800);
check((await page.getByText('Mask accuracy (mAP)', { exact: true }).count()) === 0, 'detection: no Mask accuracy chart');
check((await page.locator('.res-tile').count()) === 4, 'detection: four score tiles');
check((await page.locator('svg.res-overlay').count()) === 0, 'detection: no overlay is drawn');

check(problems.length === 0, 'no page errors ' + problems.join('; '));
await browser.close();
process.exit(fail.length ? 1 : 0);