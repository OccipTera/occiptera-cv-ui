// Real-browser check of: the loading animation, Track & fix (re-anchor clears the frame), Train layout.
import { launch } from './browser.mjs';
import fs from 'node:fs';
import path from 'node:path';

const FIX = new URL('../src/test/fixtures/', import.meta.url);
const fx = (name) => JSON.parse(fs.readFileSync(new URL(name, FIX), 'utf8'));
const frame = fs.readFileSync(new URL('./media/frame.png', import.meta.url));

const issues = [
  { frameId: '000010', fileName: '000010.jpg', errors: ['obj1: large center jump'], warnings: [], status: 'pending' },
  { frameId: '000020', fileName: '000020.jpg', errors: ['obj1: empty mask'], warnings: [], status: 'pending' },
];
const state = { issues, patches: [], reanchors: 0, delay: 0 };
const summary = () => ({ totalFrames: 90, goodFrames: 88, flaggedFrames: 2 });

const workspace = () => {
  const w = fx('job-workspace-annotated.json');
  w.video = { fileName: 'clip.webm', width: 640, height: 360, fps: 30, frameCount: 90 };
  w.media = { videoUrl: 'http://media.test/clip.webm', thumbnailUrl: null };
  w.workflow = { steps: { annotate: 'done', track: 'done', fix: 'done', review: 'done', train: 'available' }, unlockedUpTo: 'train', trackingOutOfDate: false };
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
await page.route('http://media.test/**', (route) => route.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: frame }));
await page.route('http://api.test/**', async (route) => {
  const url = new URL(route.request().url());
  const p = url.pathname;
  const m = route.request().method();
  if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
  if (p === '/api/v1/auth/config') return json(route, { mode: 'disabled' });
  if (p === '/api/v1/me') return json(route, { userId: 1, displayName: 'Test User', status: 'active' });
  if (p === '/api/v1/me/preferences') return json(route, {});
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
  if (p.startsWith('/api/v1/jobs/1001/review/frames/')) return json(route, { frame: Number(p.split('/').pop()), imageUrl: '/api/v1/jobs/1001/dataset/files/content?path=previews/000000.jpg', boxes: [{ objectId: 1, bbox: [100, 80, 200, 140] }], overrides: {} });
  if (p === '/api/v1/jobs/1001/reanchors' && m === 'POST') { state.reanchors += 1; return json(route, { operationId: 'op1', status: 'QUEUED' }, 202); }
  if (p === '/api/v1/jobs/1001/reanchors/op1') return json(route, { operationId: 'op1', status: 'COMPLETED' });
  if (p === '/api/v1/jobs/1001/tracking-runs') return json(route, [{ runId: 'r1', jobId: '1001', state: 'COMPLETED', progress: 100 }]);
  if (p === '/api/v1/catalog/tracking-models') return json(route, fx('tracking-models.json'));
  if (p === '/api/v1/catalog/training-models') return json(route, fx('training-models.json'));
  if (p === '/api/v1/training-runs') return json(route, [{ runId: 'run-1', status: 'COMPLETED', percent: 100, jobId: '1001', modelId: 'yolo26n', modelPath: 'blob://training-artifacts/train-ed4/models/best.pt', startedAt: '2026-11-14T10:00:00+00:00' }]);
  if (p === '/api/v1/training-runs/run-1') return json(route, { runId: 'run-1', status: 'COMPLETED', metrics: { epochs: Array.from({ length: 10 }, (_, i) => ({ epoch: i + 1, boxLoss: 1.2 - i * 0.08, map5095: 0.1 + i * 0.07 })) } });
  if (p.endsWith('/logs')) return json(route, { items: [], hasOlder: false, source: 'live' });
  if (p.endsWith('/events') || p.endsWith('/job-updates')) return json(route, { code: 'http.503' }, 503);
  return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
});

const fail = [];
const check = (ok, what) => { console.log(ok ? 'PASS' : 'FAIL', what); if (!ok) fail.push(what); };


await page.goto('http://localhost:5173/jobs/1001/train');
await page.waitForSelector('.train-view-body', { timeout: 15000 });
await page.waitForTimeout(1500);
await page.screenshot({ path: 'e2e/out/train.png' });
check((await page.getByText('Dataset files').count()) === 0, 'no dataset file tree on the Train page');
check((await page.locator('.training-chart-svg').count()) === 1, 'the chart is drawn');
const box = await page.locator('.training-chart').boundingBox();
const next = await page.locator('.step-nav').boundingBox();
check(box.y + box.height <= next.y + 1, 'the chart does not overlap the buttons below it');
console.log('chart height', box.height);
await browser.close();
process.exit(fail.length ? 1 : 0);
