// Real-browser check of the Export box on the model page (#236): every state of the mocks in light and dark, the narrow
// ready state, one POST with an Idempotency-Key and the download through the signed link. The API is mocked.
import { launch } from './browser.mjs';
import fs from 'node:fs';

const FIX = new URL('../src/test/fixtures/', import.meta.url);
const contract = JSON.parse(fs.readFileSync(new URL('training-contract.json', FIX), 'utf8'));
const SUM = '7b2e91d4a05c3f68e1d7b9420a6c5e83f4190b7d2c6a8e35d1f40b97a3c2e618';
const FORMAT = { format: 'onnx', label: 'ONNX', extension: '.onnx', help: 'FP32, fixed input size, raw outputs (no NMS). Opens in ONNX Runtime, OpenCV DNN and most inference servers.', machineOnly: false };
const exp = (over = {}) => ({ exportId: 'mx_0123456789abcdef', format: 'onnx', state: 'QUEUED', percent: 0, stage: null, createdAt: '2026-12-20T10:00:00Z', placement: 'cloud', error: null, checksum: null, file: null, parity: null, downloadPath: null, ...over });
const READY = exp({ state: 'COMPLETED', percent: 100, checksum: 'verified', downloadPath: '/x', file: { name: 'yolo26n-train-a.onnx', size: 10695475, sha256: SUM }, parity: { images: 8, source: 'stored', maxAbsDiff: 0.0004, rtol: 0.001, atol: 0.001 } });
const STATES = {
  idle: { exports: [] },
  queued: { exports: [exp()] },
  running: { exports: [exp({ state: 'RUNNING', stage: 'verifying', percent: 60 })] },
  ready: { exports: [READY] },
  failed: { exports: [exp({ state: 'FAILED', error: "The ONNX model did not reproduce the trained model's predictions, so it is not offered." })] },
  cancelled: { exports: [exp({ state: 'CANCELLED', error: 'The export did not start in time. Try again.' })] },
  unavailable: { exports: [], formats: [] },
  'weights-changed': { exports: [], checksum: 'mismatch' },
};
const WANT = {
  idle: ['Export as ONNX'], queued: ['Waiting for a GPU worker'], running: ['Checking predictions · 60%'],
  ready: ['Download ONNX', 'yolo26n-train-a.onnx', 'largest difference 0.0004, allowed 0.001'], failed: ['Export again', 'did not reproduce'],
  cancelled: ['Export again', 'did not start in time'],
  unavailable: ['This model family cannot be exported yet.'], 'weights-changed': ['no longer match the checksum'],
};

let state = 'idle';
let posts = [];
const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
const pack = (checksum = 'verified') => ({
  manifest: { family: 'ultralytics.detect' }, source: 'package', tier: 'free',
  weights: { file: 'weights/best.pt', format: 'ultralytics-pt', formatLabel: 'PyTorch weights (Ultralytics)', size: 5662310, sha256: SUM, recordedSha256: SUM, checksum },
  licence: { code: 'AGPL-3.0-only', weights: 'AGPL-3.0-only', commercialHostedUse: 'needs-agreement', obligations: [], texts: [], source: '', checkedOn: '2026-12-01', warning: 'Converted from AGPL-3.0-only weights: the same licence applies to this file.' },
  files: [{ name: 'model.json', size: 900 }, { name: 'licence/AGPL-3.0-only.txt', size: 34000 }],
});

const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.addInitScript(() => localStorage.setItem('onboarding_done', '1'));
const problems = [];
page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
await page.route('**/config.json', (r) => json(r, { apiBaseUrl: 'http://api.test' }));
await page.route('http://api.test/**', async (route) => {
  const p = new URL(route.request().url()).pathname;
  const m = route.request().method();
  if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
  if (p === '/api/v1/auth/config') return json(route, { mode: 'disabled' });
  if (p === '/api/v1/me') return json(route, { userId: 1, displayName: 'Test User', status: 'active' });
  if (p === '/api/v1/me/preferences') return json(route, {});
  if (p === '/api/v1/me/notifications') return json(route, { items: [], unreadCount: 0, nextCursor: null });
  if (p === '/api/v1/me/activity') return json(route, { items: [], recent: [], activitySeenAt: null });
  if (p === '/health/ready') return json(route, { status: 'ready' });
  if (p === '/api/v1/models/train-a') return json(route, { runId: 'train-a', jobId: '1001', datasetId: 'ds_1', datasetName: 'Warehouse floor', versionId: 'dsv_2', versionName: 'v2', versionNumber: 2, modelId: 'yolo26n', status: 'COMPLETED', settings: { modelId: 'yolo26n', epochs: 50, batchSize: 16, imageSize: 640 }, startedAt: '2026-11-19T10:00:00+00:00', finishedAt: '2026-11-19T11:00:00+00:00', finalMetrics: { map50: 0.87 }, hasWeights: true });
  if (p === '/api/v1/catalog/training-contract') return json(route, contract);
  if (p === '/api/v1/training-runs/train-a') return json(route, { runId: 'train-a', status: 'COMPLETED', modelPath: null, metrics: { epochs: [], finalMetrics: {} } });
  if (p === '/api/v1/training-runs/train-a/package') return json(route, pack(STATES[state].checksum));
  if (p === '/api/v1/training-runs/train-a/exports' && m === 'GET') return json(route, { exports: STATES[state].exports, formats: STATES[state].formats ?? [FORMAT] });
  if (p === '/api/v1/training-runs/train-a/exports' && m === 'POST') { posts.push(route.request().headers()['idempotency-key']); state = 'queued'; return json(route, exp(), 202); }
  if (p.endsWith('/download')) return json(route, { url: 'http://api.test/blob/model.onnx' });
  if (p.startsWith('/blob/')) return route.fulfill({ status: 200, body: 'x' });
  if (p.endsWith('/events') || p.endsWith('/job-updates')) return json(route, { code: 'http.503' }, 503);
  return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
});

const fail = [];
const check = (ok, what) => { console.log(ok ? 'PASS' : 'FAIL', what); if (!ok) fail.push(what); };
const APP = process.env.APP ?? 'http://localhost:5173';
fs.mkdirSync('e2e/out', { recursive: true });
const theme = async (t) => { await page.evaluate((x) => { document.documentElement.dataset.theme = x; }, t); await page.waitForTimeout(300); };

for (const name of Object.keys(STATES)) {
  state = name;
  await page.goto(`${APP}/models/train-a`);
  const box = page.getByRole('region', { name: 'Export' });
  await box.waitFor({ timeout: 15000 });
  const text = await box.innerText();
  for (const w of WANT[name]) check(text.includes(w), `${name}: shows "${w}"`);
  if (name === 'idle' || name === 'weights-changed') check(text.includes('Converted from AGPL-3.0-only weights'), `${name}: AGPL notice`);
  if (name === 'unavailable') check((await box.getByRole('button').count()) === 0, 'unavailable: no button');
  if (name === 'weights-changed') check(await box.getByRole('button', { name: 'Export as ONNX' }).isDisabled(), 'weights-changed: button disabled');
  await page.screenshot({ path: `e2e/out/model-page-export-${name}.png` });
  await theme('dark');
  await page.screenshot({ path: `e2e/out/model-page-export-${name}-dark.png` });
  await theme('light');
}

state = 'ready';
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(`${APP}/models/train-a`);
await page.getByRole('region', { name: 'Export' }).waitFor({ timeout: 15000 });
check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'narrow: no horizontal scroll');
await page.getByRole('region', { name: 'Export' }).scrollIntoViewIfNeeded();
await page.screenshot({ path: 'e2e/out/model-page-export-ready-narrow.png' });
await page.setViewportSize({ width: 1440, height: 900 });

// Start, once, with a key; then the download opens the signed link.
state = 'idle';
await page.goto(`${APP}/models/train-a`);
await page.getByRole('button', { name: 'Export as ONNX' }).click();
await page.getByText('Waiting for a GPU worker').waitFor({ timeout: 8000 });
check(posts.length === 1 && /^[0-9a-f-]{36}$/.test(posts[0] ?? ''), 'start: one POST with an Idempotency-Key');
state = 'ready';
await page.goto(`${APP}/models/train-a`);
const asked = page.waitForRequest((r) => r.url().includes('/download') && r.url().includes('redirect=false'), { timeout: 8000 }).then(() => true, () => false);
await page.getByRole('button', { name: 'Download ONNX' }).click();
check(await asked, 'download: asks for the link with redirect=false');

check(problems.length === 0, 'no page errors ' + problems.join('; '));
await browser.close();
if (fail.length) { console.log('FAILED:', fail.length); process.exit(1); }
console.log('model-export: all passed');
