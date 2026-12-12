// Real-browser check of the Train page layout (on a dataset version).
import { launch } from './browser.mjs';
import fs from 'node:fs';
import path from 'node:path';

const FIX = new URL('../src/test/fixtures/', import.meta.url);
const fx = (name) => JSON.parse(fs.readFileSync(new URL(name, FIX), 'utf8'));

const issues = [
  { frameId: '000010', fileName: '000010.jpg', errors: ['obj1: large center jump'], warnings: [], status: 'pending' },
  { frameId: '000020', fileName: '000020.jpg', errors: ['obj1: empty mask'], warnings: [], status: 'pending' },
];
const state = { issues, patches: [], reanchors: 0, delay: 0 };
const summary = () => ({ totalFrames: 90, goodFrames: 88, flaggedFrames: 2 });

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
const page = await browser.newPage({ viewport: { width: 1800, height: 1150 } });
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
  if (p === '/api/v1/datasets/ds_1/versions/dsv_1/outputs') return json(route, { items: [{ outputId: 'run-1', tool: 'train', kind: 'training', jobId: '1001', versionId: 'dsv_1', settings: { modelId: 'yolo26n' }, state: 'COMPLETED', percent: 100, createdAt: '2026-11-14T10:00:00+00:00', endedAt: '2026-11-14T10:30:00+00:00', error: null, result: { modelRunId: 'run-1' } }] });
  if (p === '/api/v1/catalog/tracking-models') return json(route, fx('tracking-models.json'));
  if (p === '/api/v1/catalog/training-models') return json(route, fx('training-models.json'));
  if (p === '/api/v1/models/run-1') return json(route, { runId: 'run-1', jobId: '1001', datasetId: 'ds_1', datasetName: 'clip', versionId: 'dsv_1', versionName: 'first cut', versionNumber: 1, modelId: 'yolo26n', status: 'COMPLETED', settings: { modelId: 'yolo26n', epochs: 10, batchSize: 16, imageSize: 640 }, startedAt: '2026-11-19T10:00:00+00:00', finishedAt: '2026-11-19T11:00:00+00:00', finalMetrics: { map50: 0.71 }, hasWeights: true });
  if (p === '/api/v1/training-runs/run-1') return json(route, { runId: 'run-1', status: 'COMPLETED', metrics: { epochs: Array.from({ length: 10 }, (_, i) => ({ epoch: i + 1, boxLoss: 1.2 - i * 0.08, map5095: 0.1 + i * 0.07 })) } });
  if (p.endsWith('/logs')) return json(route, { items: [], hasOlder: false, source: 'live' });
  if (p.endsWith('/events') || p.endsWith('/job-updates')) return json(route, { code: 'http.503' }, 503);
  return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
});

const fail = [];
const check = (ok, what) => { console.log(ok ? 'PASS' : 'FAIL', what); if (!ok) fail.push(what); };


await page.goto((process.env.APP ?? 'http://localhost:5173') + '/datasets/ds_1/dsv_1/train');
await page.waitForSelector('.train-layout', { timeout: 15000 });
await page.waitForTimeout(1500);
await page.screenshot({ path: 'e2e/out/train.png' });
check((await page.getByText('Dataset files').count()) === 0, 'no dataset file tree on the Train page');
async function chartChecks(where) {
  // Loss and Accuracy, each with a plot drawn by the chart library (the plot is a lazy chunk).
  await page.waitForSelector('.chart-canvas svg', { timeout: 15000 });
  await page.waitForTimeout(500);
  check((await page.locator('.chart').count()) === 2, where + ': two charts (Loss, Accuracy)');
  check((await page.locator('.chart-canvas svg').count()) === 2, where + ': both plots are drawn');
  check((await page.locator('.chart-legend-item').allTextContents()).join('|') === 'Box loss|mAP50-95', where + ': each chart names its line');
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
const box = await page.locator('.chart').first().boundingBox();
const panel = await page.getByRole('region', { name: 'Training run' }).boundingBox();
check(box.y + box.height <= panel.y + panel.height + 1, 'the chart stays inside its panel');
console.log('chart height', box.height);

await page.goto((process.env.APP ?? 'http://localhost:5173') + '/models/run-1');
await page.waitForSelector('.chart', { timeout: 15000 });
await page.screenshot({ path: 'e2e/out/model.png' });
await chartChecks('model');
check(problems.length === 0, 'no page errors ' + problems.join('; '));
await browser.close();
process.exit(fail.length ? 1 : 0);
