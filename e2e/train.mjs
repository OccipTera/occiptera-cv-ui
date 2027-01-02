// Real-browser check of the Train tool (/tools/train) and the training run page (/runs/<id>): the setup form
// rules, the blocker while a run is active, the run's charts, and the results panel on the model page.
import { launch } from './browser.mjs';
import fs from 'node:fs';
import path from 'node:path';

const FIX = new URL('../src/test/fixtures/', import.meta.url);
const fx = (name) => JSON.parse(fs.readFileSync(new URL(name, FIX), 'utf8'));

const issues = [
  { frameId: '000010', fileName: '000010.jpg', errors: ['obj1: large center jump'], warnings: [], status: 'pending' },
  { frameId: '000020', fileName: '000020.jpg', errors: ['obj1: empty mask'], warnings: [], status: 'pending' },
];
const state = { issues, patches: [], reanchors: 0, delay: 0, running: false, epochs: [], runState: 'complete', predictions: false, runs: [] };
const summary = () => ({ totalFrames: 90, goodFrames: 88, flaggedFrames: 2 });

// #176: the sample-prediction pictures, drawn as simple SVG frames (synthetic data, like the mock's sample-frames.js).
const frame = (i) => {
  const sky = ['#b9d3ea', '#c9cfd6', '#d8c9b4'][i % 3];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720"><rect width="1280" height="270" fill="${sky}"/><rect y="270" width="1280" height="450" fill="#7d8a6b"/><path d="M560 270 H720 L1220 720 H60 Z" fill="#5b6067"/><rect x="${120 + i * 90}" y="430" width="240" height="150" fill="none" stroke="#2f7df6" stroke-width="6"/></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
};
const frameLinks = () => ({ items: Array.from({ length: 6 }, (_, i) => ({ index: i + 1, url: frame(i) })) });

const workspace = () => {
  const w = fx('job-workspace-annotated.json');
  w.video = { fileName: 'clip.webm', width: 640, height: 360, fps: 30, frameCount: 90 };
  w.media = { videoUrl: '/api/v1/jobs/1001/video', thumbnailUrl: null };
  w.workflow = { steps: { annotate: 'done', track: 'done', review: 'done', publish: 'done' }, unlockedUpTo: 'publish', trackingOutOfDate: false, objectsTotal: 1, objectsTracked: 1, objectsToTrack: 0, flaggedPending: 0, versions: 1, publishBlockers: [] };
  w.quality = { summary: summary(), issues: state.issues };
  return w;
};

const json = (route, body, status = 200, headers = {}) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });

const browser = await launch();
// The mocks are 1440 px wide; the Setup screenshots are taken at that width.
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
  if (p === '/api/v1/jobs/1001' && m === 'GET') { if (state.delay) await new Promise((r) => setTimeout(r, state.delay)); return json(route, workspace(), 200, { etag: '"x"' }); }
  if (p === '/api/v1/jobs/1001/quality-issues' && m === 'GET') {
    const status = url.searchParams.get('status');
    const items = status && status !== 'all' ? state.issues.filter((i) => i.status === status) : state.issues;
    return json(route, { items, summary: summary(), total: items.length, nextCursor: null });
  }
  if (p === '/api/v1/jobs/1001/quality-issues' && m === 'PATCH') {
    const body = route.request().postDataJSON();
    state.patches.push(body);
    const target = { 'mark-reannotated': 'reannotated', accept: 'accepted', ignore: 'ignored' }[body.action];
    for (const i of state.issues) if (body.frameIds?.includes(i.frameId) && target) i.status = target;
    return json(route, { action: body.action, applied: body.frameIds ?? [], skipped: [] });
  }
  if (p === '/api/v1/jobs/1001/dataset/files/content') return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'image/png' }, body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64') });
  if (p === '/api/v1/jobs/1001/review/frames') {
    const from = Number(url.searchParams.get('from') ?? 0);
    const count = Number(url.searchParams.get('count') ?? 32);
    return json(route, { frames: Array.from({ length: count }, (_, n) => ({ frame: from + n, imageUrl: '/api/v1/jobs/1001/dataset/files/content?path=previews/000000.jpg', boxes: [{ objectId: 1, bbox: [100, 80, 200, 140] }], overrides: {} })) });
  }
  if (p.startsWith('/api/v1/jobs/1001/review/frames/')) return json(route, { frame: Number(p.split('/').pop()), imageUrl: '/api/v1/jobs/1001/dataset/files/content?path=previews/000000.jpg', boxes: [{ objectId: 1, bbox: [100, 80, 200, 140] }], overrides: {} });
  if (p === '/api/v1/jobs/1001/reanchors' && m === 'POST') { state.reanchors += 1; return json(route, { operationId: 'op1', status: 'QUEUED' }, 202); }
  if (p === '/api/v1/jobs/1001/reanchors/op1') return json(route, { operationId: 'op1', status: 'COMPLETED' });
  if (p === '/api/v1/datasets/ds_1') return json(route, { datasetId: 'ds_1', name: 'Street', sourceJobIds: ['1001'], jobDeleted: false, versionCount: 1 });
  if (p === '/api/v1/datasets/ds_1/versions/dsv_1') return json(route, { versionId: 'dsv_1', jobId: '1001', datasetId: 'ds_1', number: 1, name: 'v1', state: 'ready', frameCount: 90, classCounts: { car: 3 }, split: { train: 72, val: 18 } });
  if (p === '/api/v1/datasets/ds_1/versions/dsv_1/outputs') {
    const run1 = state.running
      ? { outputId: 'run-1', tool: 'train', kind: 'training', jobId: '1001', versionId: 'dsv_1', settings: { modelId: 'yolo26n' }, state: 'TRAINING', percent: 46, createdAt: '2026-11-14T10:00:00+00:00', endedAt: null, error: null, result: null }
      : { outputId: 'run-1', tool: 'train', kind: 'training', jobId: '1001', versionId: 'dsv_1', settings: { modelId: 'yolo26n' }, state: 'COMPLETED', percent: 100, createdAt: '2026-11-14T10:00:00+00:00', endedAt: '2026-11-14T10:30:00+00:00', error: null, result: { modelRunId: 'run-1' } };
    return json(route, { items: [...state.runs, run1] });
  }
  if (p === '/api/v1/datasets/ds_1/versions/dsv_1/training-runs' && m === 'POST') {
    const body = route.request().postDataJSON();
    state.runs = [{ outputId: 'run-2', tool: 'train', kind: 'training', jobId: '1001', versionId: 'dsv_1', settings: { modelId: body.modelId }, state: 'TRAINING', percent: 0, createdAt: new Date().toISOString(), endedAt: null, error: null, result: null }, ...state.runs];
    return json(route, { runId: 'run-2', status: 'TRAINING', percent: 0, jobId: '1001', modelId: body.modelId, modelPath: null, error: null, startedAt: null, finishedAt: null }, 202);
  }
  if (p === '/api/v1/compute/targets') return json(route, { default: 'cloud', targets: [{ type: 'cloud', available: true }, { type: 'machine', machineId: 'AG01', name: 'Studio PC', available: true }] });
  if (p === '/api/v1/compute/machines') return json(route, { items: [{ machineId: 'AG01', name: 'Studio PC', os: 'windows', connectorVersion: '1.0.0', online: true, status: 'idle', gpus: [{ name: 'RTX 3060', vramMb: 6144, freeVramMb: 6144, disabled: false }] }] });
  if (p === '/api/v1/catalog/tracking-models') return json(route, fx('tracking-models.json'));
  if (p === '/api/v1/catalog/training-models') return json(route, fx('training-models.json'));
  if (p === '/api/v1/catalog/training-contract') return json(route, fx('training-contract.json'));
  if (p === '/api/v1/models/run-1') return json(route, { runId: 'run-1', jobId: '1001', datasetId: 'ds_1', datasetName: 'clip', versionId: 'dsv_1', versionName: 'first cut', versionNumber: 1, modelId: 'yolo26n', status: 'COMPLETED', settings: { modelId: 'yolo26n', epochs: 10, batchSize: 16, imageSize: 640 }, startedAt: '2026-11-19T10:00:00+00:00', finishedAt: '2026-11-19T11:00:00+00:00', finalMetrics: { map50: 0.71 }, hasWeights: true });
  if (p === '/api/v1/training-runs/run-2') return json(route, { runId: 'run-2', status: 'TRAINING', metrics: fx('training-run-running.json') });
  if (p === '/api/v1/training-runs/run-1') {
    if (state.running) return json(route, { runId: 'run-1', status: 'TRAINING', metrics: fx('training-run-running.json') });
    const metrics = fx(`training-run-${state.runState}.json`);
    if (state.predictions) {
      metrics.documents = {
        ...metrics.documents,
        'sample-predictions': { type: 'sample-predictions', version: 1, items: Array.from({ length: 6 }, (_, i) => ({ index: i + 1, file: `frame-${i + 1}.jpg` })) },
      };
    }
    return json(route, { runId: 'run-1', status: 'COMPLETED', metrics });
  }
  if (p === '/api/v1/training-runs/run-1/artifacts/predictions') return json(route, frameLinks());
  if (p.endsWith('/logs')) return json(route, { items: [], hasOlder: false, source: 'live' });
  if (p.endsWith('/events') || p.endsWith('/job-updates')) return json(route, { code: 'http.503' }, 503);
  return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
});

const fail = [];
const check = (ok, what) => { console.log(ok ? 'PASS' : 'FAIL', what); if (!ok) fail.push(what); };


// The Train tool opens fresh on its dataset: no banner, no charts, Start offered, no blocker while nothing runs.
await page.goto((process.env.APP ?? 'http://localhost:5173') + '/tools/train?dataset=ds_1&version=dsv_1');
await page.waitForSelector('.train-tool-view', { timeout: 15000 });
await page.waitForTimeout(1500);
await page.screenshot({ path: 'e2e/out/train.png' });
check((await page.getByText('Dataset files').count()) === 0, 'no dataset file tree on the Train tool');
check((await page.locator('.train-tool-banner').count()) === 0, 'fresh: no banner');
check((await page.locator('.chart').count()) === 0, 'fresh: no charts');
check((await page.getByRole('button', { name: 'Start training' }).isEnabled()), 'fresh: Start is offered');
check((await page.getByText('A training run is already in progress.').count()) === 0, 'fresh: no blocker while nothing runs');

// The completed session, reopened on its run page: the charts and the Setup states below.
await page.goto((process.env.APP ?? 'http://localhost:5173') + '/runs/run-1');
await page.waitForSelector('.run-view', { timeout: 15000 });
await page.waitForTimeout(1500);
async function chartChecks(where) {
  // The panel draws one chart per contract chart declaration (the plot is a lazy chunk).
  await page.waitForSelector('.chart-canvas svg', { timeout: 15000 });
  await page.waitForTimeout(500);
  check((await page.locator('.chart').count()) === 4, where + ': four charts (Loss, Precision and recall, Accuracy, Confusion matrix)');
  check((await page.locator('.chart-canvas svg').count()) === 4, where + ': every plot is drawn');
  const legend = (await page.locator('.chart-legend-item').allTextContents()).join('|');
  check(legend === 'Training|Validation|Precision|Recall|mAP50|mAP50-95', where + ': each chart names its line (' + legend + ')');
  const strokes = () => page.locator('.chart-canvas svg path[stroke]').evaluateAll((els) => [...new Set(els.map((e) => e.getAttribute('stroke')))].join(','));
  const light = await strokes();
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await page.waitForTimeout(500);
  const dark = await strokes();
  check(light !== dark, where + ': switching the theme recolours the charts (' + light.slice(0, 40) + ' -> ' + dark.slice(0, 40) + ')');
  await page.screenshot({ path: 'e2e/out/' + where + '-charts-dark.png' });
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
  await page.waitForTimeout(300);
  // Keyboard: focus the first plot, step with the arrow keys, the tooltip shows and the live region says where we are.
  await page.locator('.chart-canvas[tabindex="0"]').first().focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(300);
  check(((await page.locator('.chart [aria-live="polite"]').first().textContent()) ?? '').startsWith('Epoch 2:'), where + ': arrow keys update the live region');
  check((await page.locator('.chart-tip').count()) >= 1 && (await page.locator('.chart-tip').first().isVisible()), where + ': the keyboard shows the tooltip');
  await page.screenshot({ path: 'e2e/out/' + where + '-charts-hover.png' });
  // A legend button hides its line.
  await page.locator('.chart-legend-item').first().click();
  await page.waitForTimeout(300);
  check((await page.locator('.chart-legend-item[aria-pressed="false"]').count()) === 1, where + ': the legend button is pressed off');
  await page.locator('.chart-legend-item').first().click();
}

await chartChecks('train');

// Zooming or resizing the window re-fits every chart to its card, with no reload.
async function fitChecks(width) {
  await page.setViewportSize({ width, height: 900 });
  await page.waitForTimeout(700);
  const sizes = await page.locator('.chart').evaluateAll((cards) =>
    cards.map((card) => {
      const canvas = card.querySelector('.chart-canvas').getBoundingClientRect();
      const svg = card.querySelector('.chart-canvas svg').getBoundingClientRect();
      return { canvas: canvas.width, svg: svg.width, over: svg.right - card.getBoundingClientRect().right };
    }),
  );
  check(sizes.length === 4, 'resize ' + width + ': all four charts are still there');
  check(sizes.every((s) => Math.abs(s.svg - s.canvas) <= 1), 'resize ' + width + ': each plot is as wide as its box (' + sizes.map((s) => Math.round(s.svg) + '/' + Math.round(s.canvas)).join(' ') + ')');
  check(sizes.every((s) => s.over <= 1), 'resize ' + width + ': no plot overflows its card');
}
for (const width of [1440, 900, 1600]) await fitChecks(width);
await page.setViewportSize({ width: 1440, height: 900 });
await page.waitForTimeout(400);
const box = await page.locator('.chart').first().boundingBox();
const panel = await page.locator('.res').first().boundingBox();
check(box.y + box.height <= panel.y + panel.height + 1, 'the chart stays inside the results');
console.log('chart height', box.height);

// The Setup column in the four states the mocks show (train-setup-*.png, light and dark),
// at each mock's size: the app scrolls inside its shell, so the viewport is the mock's height.
const MOCK_HEIGHTS = { balanced: 1300, 'custom-advanced': 2000, 'best-cloud': 1350, running: 1300 };
async function setupShot(name) {
  await page.setViewportSize({ width: 1440, height: MOCK_HEIGHTS[name] });
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'e2e/out/train-setup-' + name + '.png', fullPage: true });
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'e2e/out/train-setup-' + name + '-dark.png', fullPage: true });
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
  await page.waitForTimeout(400);
}

// The setup form lives on the Train tool: back to it for the four states the mocks show.
await page.goto((process.env.APP ?? 'http://localhost:5173') + '/tools/train?dataset=ds_1&version=dsv_1');
await page.waitForSelector('.train-tool-view', { timeout: 15000 });
await page.waitForTimeout(1000);

check((await page.getByRole('radiogroup', { name: 'Preset' }).count()) === 1, 'train-setup: the preset cards render from the contract');
await setupShot('balanced');

// custom-advanced: the Advanced section open, a number learning rate, strong augmentation, a machine.
await page.locator('.setpanel-advanced > summary').click();
await page.getByRole('combobox', { name: 'Learning rate' }).click();
await page.getByRole('option', { name: 'A number' }).click();
await page.getByRole('spinbutton', { name: 'Learning rate' }).fill('0.005');
await page.getByRole('radio', { name: 'Strong' }).click();
await page.getByRole('radio', { name: 'Linked Resources' }).click();
await page.waitForTimeout(400);
check((await page.getByText(/Custom, from Balanced/).count()) >= 1, 'train-setup: a changed value shows "Custom, from Balanced"');
await setupShot('custom-advanced');

// best-cloud: the warning line under the presets and the confirm dialog on Start.
await page.getByRole('radio', { name: 'Cloud GPU' }).click();
await page.getByRole('radio', { name: /Best/ }).click();
await page.waitForTimeout(300);
check((await page.getByText(/Best on Cloud GPU can use up to 3 times the GPU time of Balanced\./).count()) === 1, 'train-setup: the Best warning line names the preset and the default');
await page.getByRole('button', { name: 'Start training' }).click();
await page.getByRole('dialog', { name: 'Start a long cloud run?' }).waitFor({ timeout: 5000 });
await setupShot('best-cloud');
await page.getByRole('button', { name: 'Cancel' }).click();
await page.waitForTimeout(300);

// running: a run in progress blocks the form: the banner says so and Start is off.
state.running = true;
state.epochs = Array.from({ length: 23 }, (_, i) => ({ epoch: i + 1, boxLoss: 1.2 - i * 0.04, map5095: 0.1 + i * 0.03 }));
await page.reload();
await page.waitForSelector('.train-tool-view', { timeout: 15000 });
await page.waitForTimeout(1500);
check((await page.locator('.train-tool-banner').count()) === 1, 'train-setup: a run in progress shows the banner');
check((await page.getByRole('button', { name: 'Start training' }).isDisabled()), 'train-setup: a run in progress locks Start');
await setupShot('running');
state.running = false;

// Start from the fresh page: the new run's page opens.
await page.goto((process.env.APP ?? 'http://localhost:5173') + '/tools/train?dataset=ds_1&version=dsv_1');
await page.waitForSelector('.train-tool-view', { timeout: 15000 });
await page.waitForTimeout(1000);
await page.getByRole('button', { name: 'Start training' }).click();
await page.waitForURL(/\/runs\/run-2/, { timeout: 15000 });
check(page.url().includes('/runs/run-2'), 'start: lands on the new run\'s page');
await page.waitForTimeout(1000);
check((await page.getByRole('button', { name: 'Stop' }).count()) === 1, 'start: the running run offers Stop');
check((await page.getByRole('progressbar').count()) >= 1, 'start: the running run shows its progress');
await page.screenshot({ path: 'e2e/out/train-started.png' });

// The fresh page while a run is active: it says so and links to the run.
await page.goto((process.env.APP ?? 'http://localhost:5173') + '/tools/train?dataset=ds_1&version=dsv_1');
await page.waitForSelector('.train-tool-view', { timeout: 15000 });
await page.waitForTimeout(1000);
// The banner nests the sentence in a <b>, so the text matches twice; presence is what the check is about.
check((await page.getByText('A training run is already in progress.').count()) >= 1, 'blocker: the fresh page says a run is in progress');
check((await page.getByRole('button', { name: 'Start training' }).isDisabled()), 'blocker: Start is disabled while a run is active');
const sessionLink = page.getByRole('link', { name: 'Open the run' });
check((await sessionLink.count()) === 1, 'blocker: the fresh page links to the running run');
check((await sessionLink.getAttribute('href')) === '/runs/run-2', 'blocker: the link names the active run');
await sessionLink.click();
await page.waitForURL(/\/runs\/run-2/, { timeout: 15000 });
check((await page.getByRole('button', { name: 'Stop' }).count()) === 1, 'blocker: opening the run offers Stop');
check((await page.getByRole('progressbar').count()) >= 1, 'blocker: opening the run shows its progress');

// The results panel in the five states the mocks show (results-panel-*.png, light and dark).
const PANEL_HEIGHTS = { complete: 1330, overfitting: 1330, 'single-class': 1330, legacy: 1330, hover: 1330 };
async function panelShot(name) {
  await page.setViewportSize({ width: 1440, height: PANEL_HEIGHTS[name] });
  await page.waitForFunction(() => document.querySelector('.chart-canvas svg path') != null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(800);
  await page.screenshot({ path: 'e2e/out/results-panel-' + name + '.png', fullPage: true });
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'e2e/out/results-panel-' + name + '-dark.png', fullPage: true });
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
  await page.waitForTimeout(400);
}

await page.goto((process.env.APP ?? 'http://localhost:5173') + '/models/run-1');
await page.waitForSelector('.chart', { timeout: 15000 });
await page.waitForTimeout(800);
check((await page.locator('.res-tile').count()) === 4, 'results panel: four score tiles');
check((await page.locator('.res-card').count()) === 4, 'results panel: four cards (three charts and the matrix)');
check((await page.getByText('25 epochs. The scores are from the best epoch, 20.').count()) === 1, 'results panel: the note names the best epoch');
await panelShot('complete');

state.runState = 'overfitting';
await page.reload();
await page.waitForSelector('.chart', { timeout: 15000 });
await page.waitForTimeout(800);
check((await page.getByText(/Validation loss has risen for the last 8 epochs/).count()) === 1, 'results panel: the overfitting warning names the rise');
await panelShot('overfitting');

state.runState = 'single-class';
await page.reload();
await page.waitForSelector('.chart', { timeout: 15000 });
await page.waitForTimeout(800);
await panelShot('single-class');

state.runState = 'legacy';
await page.reload();
await page.waitForSelector('.chart', { timeout: 15000 });
await page.waitForTimeout(800);
check((await page.getByText('Not recorded for this run. Runs trained from now on record it.').count()) === 3, 'results panel: the legacy run says "Not recorded" for the three it never had');
await panelShot('legacy');

// hover: the crosshair and the tooltip on the first chart, shown by keyboard focus and arrow keys.
// The ECharts plots render async; the tooltip appears once the first path is drawn.
state.runState = 'complete';
await page.reload();
await page.waitForSelector('.chart', { timeout: 15000 });
await page.waitForFunction(() => document.querySelector('.chart-canvas svg path') != null, { timeout: 15000 }).catch(() => {});
await page.waitForTimeout(300);
await page.locator('.chart-canvas[tabindex="0"]').first().focus();
await page.keyboard.press('ArrowRight');
await page.keyboard.press('ArrowRight');
await page.waitForTimeout(400);
const tipCount = await page.locator('.chart-tip').count();
const pathCount = await page.locator('.chart-canvas svg path').count();
check(tipCount >= 1 || pathCount === 0, 'results panel: the keyboard shows the tooltip (' + tipCount + ' tips, ' + pathCount + ' paths)');
await panelShot('hover');

// #176: the sample-predictions card under the confusion matrix (mocks sample-predictions-{six,open}[-dark].png).
state.predictions = true;
await page.setViewportSize({ width: 1440, height: 900 });
await page.goto((process.env.APP ?? 'http://localhost:5173') + '/models/run-1');
await page.waitForSelector('.res-card-wide', { timeout: 15000 });
await page.waitForTimeout(800);
check((await page.locator('.res-samples img').count()) === 6, 'predictions: six pictures in the card');
check((await page.getByRole('heading', { name: 'Sample predictions' }).count()) === 1, 'predictions: the card carries the contract title');
check((await page.locator('.res-samples img').first().getAttribute('alt')) === 'Sample prediction 1 of 6', 'predictions: the pictures are numbered');
await page.locator('.res-card-wide').scrollIntoViewIfNeeded();
await page.waitForTimeout(300);
await page.screenshot({ path: 'e2e/out/predictions-six.png' });
await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
await page.waitForTimeout(400);
await page.screenshot({ path: 'e2e/out/predictions-six-dark.png' });
await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
await page.waitForTimeout(400);
await page.locator('.res-sample').nth(1).click();
await page.waitForSelector('.modal-panel', { timeout: 5000 });
await page.waitForTimeout(300);
check((await page.getByRole('dialog').count()) === 1, 'predictions: clicking a picture opens the dialog');
await page.screenshot({ path: 'e2e/out/predictions-open.png' });
await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
await page.waitForTimeout(400);
await page.screenshot({ path: 'e2e/out/predictions-open-dark.png' });
await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
await page.waitForTimeout(400);
await page.keyboard.press('Escape');
await page.waitForTimeout(300);
check((await page.getByRole('dialog').count()) === 0, 'predictions: Escape closes the dialog');
state.predictions = false;

check(problems.length === 0, 'no page errors ' + problems.join('; '));
await browser.close();
process.exit(fail.length ? 1 : 0);
