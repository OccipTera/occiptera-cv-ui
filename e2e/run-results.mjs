// Browser check of the run page's results (#843): the shared hover epoch read-out and the dotted
// best-epoch line, the chart grid's rows (no empty cell at 1440 and 1900 px, one column under 700 px),
// the "Epochs shown" window, the six sample predictions (one row at 1440, three by two at 390, the large
// view with its focus trap), and each chart's hidden values table. The API is mocked in this file from
// the app's own fixtures; the sample pictures are synthetic SVG squares drawn here (like classification.mjs).
// Screenshots land in e2e/out/run-results-<state>-<theme>-<width>.png and are copied to the workspace's
// acceptance folder (../../.qwen/acceptance/843-screens/, resolved from this file's place in the workspace).
import fs from 'node:fs';
import path from 'node:path';
import { launch } from './browser.mjs';

const APP = process.env.APP ?? 'http://localhost:5173';
const FIX = new URL('../src/test/fixtures/', import.meta.url);
const read = (name) => JSON.parse(fs.readFileSync(new URL(name, FIX), 'utf8'));

const contractFixture = read('training-contract.json');
const modelsFixture = read('training-models.json');
const finishedBase = read('training-run-finished.json');
const trainingBase = read('training-run-training.json');
const stoppedBase = read('training-run-stopped.json');
const failedBase = read('training-run-failed-memory.json');
const jobRunsWaiting = read('job-runs-waiting-on-machine.json');

// Forty synthetic epochs, so the "Epochs shown" window has something to cut at every size. Every metric
// the contract's charts draw for a detection run is present, or its chart would show "Not recorded".
const EPOCHS = Array.from({ length: 40 }, (_, i) => {
  const epoch = i + 1;
  return {
    epoch,
    trainBoxLoss: Number((1.6 * Math.exp(-epoch / 14) + 0.08).toFixed(3)),
    valBoxLoss: Number((1.5 * Math.exp(-epoch / 16) + 0.1).toFixed(3)),
    map50: Number(Math.min(0.97, 0.3 + epoch * 0.017).toFixed(3)),
    map5095: Number(Math.min(0.9, 0.15 + epoch * 0.014).toFixed(3)),
    precision: Number(Math.min(0.98, 0.5 + epoch * 0.012).toFixed(3)),
    recall: Number(Math.min(0.96, 0.45 + epoch * 0.013).toFixed(3)),
  };
});
const BEST = 31;

const confusionMatrix = {
  type: 'confusion-matrix',
  version: 1,
  classes: ['player', 'enemy', 'background'],
  matrix: [
    [230, 25, 1],
    [23, 33, 2],
    [3430, 2766, 0],
  ],
};

const samplePredictionsDoc = {
  type: 'sample-predictions',
  version: 1,
  items: Array.from({ length: 6 }, (_, i) => ({ index: i + 1, file: `frame-${i + 1}.jpg` })),
};

const sampleMasksDoc = {
  type: 'sample-masks',
  version: 1,
  classes: ['player', 'enemy', 'background'],
  items: Array.from({ length: 6 }, (_, i) => ({
    index: i + 1,
    width: 1920,
    height: 1080,
    detections: [
      { classId: 0, confidence: 0.92, box: [0.1, 0.2, 0.5, 0.8], polygon: [[0.1, 0.2], [0.5, 0.2], [0.5, 0.8], [0.1, 0.8]] },
      { classId: 1, confidence: 0.88, box: [0.6, 0.02, 0.9, 0.4], polygon: [[0.6, 0.02], [0.9, 0.02], [0.9, 0.4], [0.6, 0.4]] },
    ],
  })),
};

/** The finished run the checks and the screenshots show: forty epochs, a best one, the matrix and the samples. */
const finished = {
  ...finishedBase,
  metrics: {
    ...finishedBase.metrics,
    epochs: EPOCHS,
    bestEpoch: BEST,
    documents: { 'confusion-matrix': confusionMatrix, 'sample-predictions': samplePredictionsDoc, 'sample-masks': sampleMasksDoc },
  },
};

// The sample pictures: one synthetic square per index, drawn as a data URI (like classification.mjs).
const square = (i) => {
  const fills = ['#b9d3ea', '#c9cfd6', '#d8c9b4', '#cfd8c9', '#d8c9cf', '#c9d3d8'];
  const fill = fills[i % fills.length];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 240 240"><rect width="240" height="240" fill="${fill}"/><rect x="60" y="90" width="120" height="90" fill="#5b6067"/><rect x="90" y="40" width="60" height="60" fill="#7d8a6b"/><rect y="180" width="240" height="12" fill="#e0b64a"/></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
};
const frameLinks = { items: Array.from({ length: 6 }, (_, i) => ({ index: i + 1, url: square(i) })) };

const json = (route, body, status = 200, headers = {}) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });

/** One row of the runs list, as the API carries it: the page reads the run's dataset and version from it. */
const row = (runId, over = {}) => ({
  runId, jobId: '1001', jobName: 'yolo26n', kind: 'training', state: 'COMPLETED', percent: 100, stage: null, error: null, ended: true, cancellable: false, title: '',
  datasetId: 'ds_1', datasetName: 'segment_sample_DATA', versionId: 'dsv_1', versionName: 'v1', task: 'detect', score: null, scoreName: null,
  placement: null, trainingRunId: runId, evaluationId: null, exportId: null, predictionId: null,
  startedAt: '2026-12-31T08:57:00Z', finishedAt: '2026-12-31T12:00:00Z', queuedAt: null, currentFrame: null, totalFrames: null, queuePosition: null,
  ...over,
});

const machines = [
  { machineId: 'm1', name: 'DESKTOP-KS3MBKD', os: 'windows', connectorVersion: '0.1.0', online: true, status: 'idle', lastSeenAt: null, gpus: [{ name: 'NVIDIA GeForce RTX 3090', vramMb: 24_576, freeVramMb: 9_216, disabled: false }], currentRun: null },
];

/** The mocked API: the run detail per address, the runs list, the job's version, the sample links and the shell's own asks. */
function mockRun(page) {
  return page.route('http://api.test/**', async (route) => {
    const url = new URL(route.request().url());
    const p = url.pathname;
    const m = route.request().method();
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    // The Output dock reads the job's logs; an empty history and an empty event stream keep its 404s out of the console.
    if (/^\/api\/v1\/jobs\/[^/]+\/logs$/.test(p)) return json(route, { items: [], hasOlder: false });
    if (/^\/api\/v1\/jobs\/[^/]+\/events$/.test(p)) return route.fulfill({ status: 200, contentType: 'text/event-stream', headers: { 'access-control-allow-origin': '*' }, body: '' });
    if (p === '/api/v1/auth/config') return json(route, { mode: 'disabled' });
    if (p === '/api/v1/me') return json(route, { userId: 1, displayName: 'Test User', status: 'active' });
    if (p === '/api/v1/me/preferences') return json(route, {});
    if (p === '/health/ready') return json(route, { status: 'ready' });
    if (p === '/api/v1/me/notifications') return json(route, { items: [], unreadCount: 0, nextCursor: null });
    if (p === '/api/v1/me/activity') return json(route, { items: [] });
    if (p === '/api/v1/me/job-updates') return route.fulfill({ status: 200, contentType: 'text/event-stream', headers: { 'access-control-allow-origin': '*' }, body: '' });
    if (p === '/api/v1/jobs') return json(route, { items: [], total: 0, nextCursor: null, stats: { jobs: 0, objectsLabeled: 0, framesReviewed: 0 } });
    if (/^\/api\/v1\/jobs\/[^/]+\/runs$/.test(p)) return json(route, jobRunsWaiting);
    if (/^\/api\/v1\/jobs\/[^/]+\/versions\/[^/]+$/.test(p)) return json(route, { datasetId: 'ds_1', versionId: 'dsv_1', name: 'v1', datasetName: 'segment_sample_DATA', jobId: '1001' });
    if (p === '/api/v1/compute/machines') return json(route, { items: machines });
    if (p === '/api/v1/datasets') return json(route, { items: [] });
    if (p === '/api/v1/models') return json(route, []);
    if (p === '/api/v1/catalog/training-contract') return json(route, contractFixture);
    if (p === '/api/v1/catalog/training-models') return json(route, modelsFixture);
    if (p === '/api/v1/runs') return json(route, { items: ['rr-finished', 'rr-training', 'rr-stopped', 'rr-failed'].map((id) => row(id)), nextCursor: null });
    if (/^\/api\/v1\/datasets\/[^/]+\/versions\/[^/]+\/outputs$/.test(p)) {
      return json(route, { items: [{ outputId: 'rr-other', tool: 'train', state: 'COMPLETED', settings: { modelId: 'yolo26n', task: 'detect' } }] });
    }
    const detail = /^\/api\/v1\/training-runs\/([^/]+)$/.exec(p);
    if (detail) {
      const runId = decodeURIComponent(detail[1]);
      const bodies = { 'rr-finished': finished, 'rr-training': trainingBase, 'rr-stopped': stoppedBase, 'rr-failed': failedBase };
      if (bodies[runId]) return json(route, bodies[runId]);
      return json(route, { code: 'http.404', detail: 'no such run' }, 404);
    }
    if (/^\/api\/v1\/training-runs\/[^/]+\/artifacts\/predictions$/.test(p)) return json(route, frameLinks);
    if (/^\/api\/v1\/training-runs\/[^/]+\/artifacts\/model$/.test(p)) return json(route, { url: 'http://api.test/files/best.pt' });
    if (/^\/api\/v1\/training-runs\/[^/]+\/cancel$/.test(p) && m === 'POST') return json(route, { state: 'CANCELLING' }, 202);
    if (/^\/api\/v1\/training-runs\/[^/]+\/publish$/.test(p) && m === 'POST') return json(route, { ...finished, published: true });
    if (/^\/api\/v1\/datasets\/[^/]+\/versions\/[^/]+\/training-runs$/.test(p) && m === 'POST') return json(route, { runId: 'rr-new', status: 'QUEUED', percent: 0 }, 202);
    return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
  });
}

const browser = await launch();
const problems = [];

async function shoot({ theme = 'light', runId, width = 1440, height = 900 } = {}) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  page.on('console', (msg) => msg.type() === 'error' && problems.push('console: ' + msg.text()));
  await page.addInitScript(() => localStorage.setItem('onboarding_done', '1'));
  await page.route('**/config.json', (r) => json(r, { apiBaseUrl: 'http://api.test' }));
  await mockRun(page);
  await page.emulateMedia({ colorScheme: theme });
  await page.goto(`${APP}/runs/${runId}`);
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(400);
  return page;
}

const check = (name, ok, detail) => {
  if (!ok) problems.push(`${name}: ${detail}`);
};

/** The chart cards' bounding boxes, grouped into rows by their top edge. */
const rowsOf = (page, selector) =>
  page.evaluate((sel) => {
    const cards = Array.from(document.querySelectorAll(sel)).map((el) => el.getBoundingClientRect());
    const rows = [];
    for (const box of cards) {
      const row = rows.find((r) => Math.abs(r.top - box.top) < 4);
      if (row) row.boxes.push(box);
      else rows.push({ top: box.top, boxes: [box] });
    }
    return rows.map((r) => r.boxes);
  }, selector);

// (a) Pointing at one chart moves every chart's epoch read-out, and the best epoch's dotted line is in each.
{
  const page = await shoot({ runId: 'rr-finished' });
  await page.waitForSelector('.chart-canvas svg', { timeout: 15_000 });
  await page.waitForTimeout(400);
  const canvas = page.locator('.res-grid .res-card .chart-canvas').first();
  const box = await canvas.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(300);
  const readouts = await page.locator('.run-epoch-at').allTextContents();
  check('hover names one epoch in every chart', readouts.length >= 3 && readouts.every((t) => t === readouts[0]), `the read-outs were ${readouts.join('|')}`);
  const at = Number((readouts[0] ?? '').replace('Epoch ', ''));
  const point = EPOCHS[at - 1];
  check('the hovered epoch is a real one', point != null, `the read-out named epoch ${at}`);
  if (point) {
    const fmt = (v) => (Number.isInteger(v) ? String(v) : Math.abs(v) >= 1 ? v.toFixed(1) : v.toFixed(2));
    const rowText = await page.locator('.res-grid .res-card').first().locator('.run-epoch-row').innerText();
    check('the read-out row carries the hovered epoch values', rowText.includes(fmt(point.trainBoxLoss)) && rowText.includes(fmt(point.valBoxLoss)), `the row read "${rowText.replace(/\n/g, ' ')}"`);
  }
  // Leaving the chart restores the best epoch's reading.
  await page.mouse.move(box.x + box.width / 2, box.y - 60);
  await page.waitForTimeout(300);
  const rested = await page.locator('.run-epoch-at').allTextContents();
  check('leaving a chart restores the best epoch', rested.every((t) => t === `Epoch ${BEST}`), `the read-outs were ${rested.join('|')}`);
  // The dotted vertical line at the best epoch is drawn in every line chart (the read-out row marks
  // those; the confusion matrix's heatmap carries no marker by design).
  const markers = await page.evaluate(() =>
    Array.from(document.querySelectorAll('.res-grid .res-card'))
      .filter((card) => card.querySelector('.run-epoch-row'))
      .map((card) =>
        Array.from(card.querySelectorAll('.chart-canvas svg path')).some((p) => {
          if (!p.getAttribute('stroke-dasharray')) return false;
          const b = p.getBBox();
          return b.width < 4 && b.height > 40;
        }),
      ),
  );
  check('every line chart carries the dotted best-epoch line', markers.length >= 3 && markers.every(Boolean), `the charts were ${markers.join('|')}`);
  await page.close();
}

// (b) The chart grid leaves no empty cell at 1440 and 1900 px, and stacks to one column under 700 px.
for (const width of [1440, 1900]) {
  const page = await shoot({ runId: 'rr-finished', width });
  await page.waitForSelector('.chart-canvas svg', { timeout: 15_000 });
  await page.waitForTimeout(400);
  const rows = await rowsOf(page, '.res-grid > .res-card');
  const grid = await page.locator('.res-grid').boundingBox();
  const full = rows.every((boxes) => {
    const widths = boxes.map((b) => b.width);
    const equal = widths.every((w) => Math.abs(w - widths[0]) < 2);
    const left = Math.min(...boxes.map((b) => b.left));
    const right = Math.max(...boxes.map((b) => b.right));
    return equal && Math.abs(left - grid.x) < 2 && Math.abs(right - (grid.x + grid.width)) < 2;
  });
  check(`the chart rows leave no empty cell at ${width}`, full, `the rows were ${rows.map((r) => r.length).join('|')}`);
  await page.close();
}
{
  const page = await shoot({ runId: 'rr-finished', width: 390, height: 844 });
  await page.waitForSelector('.chart-canvas svg', { timeout: 15_000 });
  await page.waitForTimeout(400);
  const rows = await rowsOf(page, '.res-grid > .res-card');
  check('the chart grid stacks to one column under 700 px', rows.length >= 4 && rows.every((boxes) => boxes.length === 1), `the rows were ${rows.map((r) => r.length).join('|')}`);
  await page.close();
}

// (c) "Epochs shown" windows every chart: the hidden values table follows the window.
{
  const page = await shoot({ runId: 'rr-finished' });
  await page.waitForSelector('.chart-canvas svg', { timeout: 15_000 });
  await page.waitForTimeout(400);
  const lossRows = () => page.locator('.res-grid .res-card').first().locator('.visually-hidden table tbody tr').count();
  // The switch is a Radix toggle group: its items are radios, not buttons.
  check('All shows every epoch', (await lossRows()) === 40, `the table had ${await lossRows()} rows`);
  await page.getByRole('radio', { name: 'Last 25', exact: true }).click();
  await page.waitForTimeout(300);
  check('Last 25 shows the last 25 epochs', (await lossRows()) === 25, `the table had ${await lossRows()} rows`);
  await page.getByRole('radio', { name: 'Last 10', exact: true }).click();
  await page.waitForTimeout(300);
  check('Last 10 shows the last 10 epochs', (await lossRows()) === 10, `the table had ${await lossRows()} rows`);
  await page.getByRole('radio', { name: 'All', exact: true }).click();
  await page.waitForTimeout(300);
  check('All shows every epoch again', (await lossRows()) === 40, `the table had ${await lossRows()} rows`);
  await page.close();
}

// (e) Every chart keeps its hidden values table, one row per epoch it shows.
{
  const page = await shoot({ runId: 'rr-finished' });
  await page.waitForSelector('.chart-canvas svg', { timeout: 15_000 });
  await page.waitForTimeout(400);
  const tables = await page.evaluate(() =>
    Array.from(document.querySelectorAll('.res-grid > .res-card:not(.res-card-wide)')).map((card) => {
      const table = card.querySelector('.visually-hidden table');
      return table ? table.querySelectorAll('tbody tr').length : -1;
    }),
  );
  check('every chart has its text values', tables.length >= 4 && tables.every((n) => n === 40 || n === 3), `the tables had ${tables.join('|')} rows`);
  await page.close();
}

// (d) The six samples: one row at 1440, three by two at 390; the large view walks and traps the focus.
{
  const page = await shoot({ runId: 'rr-finished' });
  await page.waitForSelector('.res-sample', { timeout: 15_000 });
  await page.waitForTimeout(400);
  const rows = await rowsOf(page, '.res-samples > li');
  check('six samples in one row at 1440', rows.length === 1 && rows[0].length === 6, `the samples were ${rows.map((r) => r.length).join('|')}`);
  // The large view: open the first picture, walk with the buttons and the arrow keys, trap the focus, Escape returns it.
  await page.locator('.res-sample').first().click();
  const dialog = page.getByRole('dialog');
  await dialog.waitFor();
  check('the large view names its position', (await dialog.getAttribute('aria-modal')) === 'true' && (await page.getByRole('heading', { name: 'Sample prediction 1 of 6' }).count()) === 1, 'the dialog is missing its name');
  await page.getByRole('button', { name: 'Next' }).click();
  check('Next walks on', (await page.getByRole('heading', { name: 'Sample prediction 2 of 6' }).count()) === 1, 'the heading did not move');
  await page.getByRole('button', { name: 'Previous' }).click();
  check('Previous walks back', (await page.getByRole('heading', { name: 'Sample prediction 1 of 6' }).count()) === 1, 'the heading did not move back');
  await page.keyboard.press('ArrowRight');
  check('the arrow keys walk too', (await page.getByRole('heading', { name: 'Sample prediction 2 of 6' }).count()) === 1, 'the arrow key did nothing');
  // Tab stays inside the dialog.
  let inside = true;
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab');
    const inDialog = await page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]')));
    if (!inDialog) inside = false;
  }
  check('Tab stays inside the large view', inside, 'the focus left the dialog');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  check('Escape closes the large view', (await page.getByRole('dialog').count()) === 0, 'the dialog is still open');
  const focusBack = await page.evaluate(() => document.activeElement?.className ?? '');
  check('focus returns to the picture that opened it', focusBack.includes('res-sample'), `the focus was on "${focusBack}"`);
  await page.close();
}
{
  const page = await shoot({ runId: 'rr-finished', width: 390, height: 844 });
  await page.waitForSelector('.res-sample', { timeout: 15_000 });
  await page.waitForTimeout(400);
  const rows = await rowsOf(page, '.res-samples > li');
  check('three by two samples at 390', rows.length === 2 && rows.every((r) => r.length === 3), `the samples were ${rows.map((r) => r.length).join('|')}`);
  await page.close();
}

// The screenshots: the four states in both themes at 1440x900, the finished run in both themes at
// 1280x800, 390x844 and 1900x1000, and the open large sample.
const SHOTS = [
  ['finished', 'rr-finished', 'light', 1440, 900],
  ['finished', 'rr-finished', 'dark', 1440, 900],
  ['training', 'rr-training', 'light', 1440, 900],
  ['training', 'rr-training', 'dark', 1440, 900],
  ['stopped', 'rr-stopped', 'light', 1440, 900],
  ['stopped', 'rr-stopped', 'dark', 1440, 900],
  ['failed', 'rr-failed', 'light', 1440, 900],
  ['failed', 'rr-failed', 'dark', 1440, 900],
  ['finished', 'rr-finished', 'light', 1280, 800],
  ['finished', 'rr-finished', 'dark', 1280, 800],
  ['finished', 'rr-finished', 'light', 390, 844],
  ['finished', 'rr-finished', 'dark', 390, 844],
  ['finished', 'rr-finished', 'light', 1900, 1000],
  ['finished', 'rr-finished', 'dark', 1900, 1000],
];
for (const [state, runId, theme, width, height] of SHOTS) {
  const page = await shoot({ theme, runId, width, height });
  await page.waitForSelector('.chart-canvas svg, .res-empty, .run-later', { timeout: 15_000 }).catch(() => undefined);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `e2e/out/run-results-${state}-${theme}-${width}.png`, fullPage: true });
  await page.close();
}
// The open large sample at 1440.
{
  const page = await shoot({ runId: 'rr-finished' });
  await page.waitForSelector('.res-sample', { timeout: 15_000 });
  await page.waitForTimeout(400);
  await page.locator('.res-sample').first().click();
  await page.getByRole('dialog').waitFor();
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'e2e/out/run-results-sample-open-light-1440.png' });
  await page.close();
}

// Copy the screenshots to the workspace's acceptance folder, when this repository sits in one.
const acceptance = path.resolve(fileURLToPathSafe(import.meta.url), '../../../.qwen/acceptance/843-screens');
function fileURLToPathSafe(url) {
  return new URL('.', url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
}
if (fs.existsSync(path.resolve(fileURLToPathSafe(import.meta.url), '../../..'))) {
  fs.mkdirSync(acceptance, { recursive: true });
  for (const file of fs.readdirSync('e2e/out')) {
    // The acceptance folder names its files <state>-<theme>-<width>.png; e2e/out keeps the prefix.
    if (file.startsWith('run-results-') && file.endsWith('.png')) fs.copyFileSync(path.join('e2e/out', file), path.join(acceptance, file.slice('run-results-'.length)));
  }
}

console.log('problems:', problems.length ? problems.slice(0, 5) : 'none');
await browser.close();
process.exit(problems.length ? 1 : 0);
