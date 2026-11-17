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
  w.workflow = { steps: { annotate: 'done', track: 'done', fix: 'available', review: 'locked', train: 'locked' }, unlockedUpTo: 'fix', trackingOutOfDate: false };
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
  if (p === '/api/v1/training-runs') return json(route, []);
  if (p.endsWith('/logs')) return json(route, { items: [], hasOlder: false, source: 'live' });
  if (p.endsWith('/events') || p.endsWith('/job-updates')) return json(route, { code: 'http.503' }, 503);
  return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
});

const fail = [];
const check = (ok, what) => { console.log(ok ? 'PASS' : 'FAIL', what); if (!ok) fail.push(what); };

// 1. the loading animation
state.delay = 1200;
const noScroll = async (what) => check(!(await page.evaluate(() => { const s = document.querySelector('.view-slot'); return s ? s.scrollHeight > s.clientHeight + 1 : false; })), 'no scrollbar on ' + what);
await page.goto('http://localhost:5173/jobs/1001/track');
let loader = false;
try { await page.waitForSelector('.page-loader', { timeout: 3000 }); loader = true; } catch { /* not shown */ }
check(loader, 'the loading animation shows while the job loads');
if (loader) {
  const loaded = await page.locator('.page-loader-logo').evaluate((img) => img.complete && img.naturalWidth > 0);
  check(loaded, 'the animated logo file loads');
  await page.screenshot({ path: 'e2e/out/loader.png' });
}
state.delay = 0;
await page.waitForSelector('.trackfix-layout', { timeout: 15000 });
await page.waitForTimeout(500);
await page.screenshot({ path: 'e2e/out/track.png' });
check((await page.getByText('2 of 90 frames need attention').count()) === 1, 'Track shows 2 frames needing attention');
await noScroll('Track & fix');

// 2. the fix page: re-anchor frame 10, it leaves the to-check list
await page.getByRole('button', { name: 'Review flagged frames' }).click();
await page.waitForSelector('.trackfix-flagged-layout', { timeout: 10000 });
await page.waitForTimeout(800);
await page.screenshot({ path: 'e2e/out/fix.png' });
check((await page.locator('.issue-thumb').count()) === 2, 'Fix lists 2 flagged frames');
await noScroll('Fix flagged frames');
// drag the box a little
const svg = page.locator('svg[aria-label="Boxes on the current frame"]');
const rect = page.locator('svg[aria-label="Boxes on the current frame"] rect[data-object-id]').first();
const rb = await rect.boundingBox();
await page.mouse.move(rb.x + rb.width / 2, rb.y + rb.height / 2);
await page.mouse.down();
await page.mouse.move(rb.x + rb.width / 2 + 30, rb.y + rb.height / 2 + 10, { steps: 5 });
await page.mouse.up();
await page.waitForTimeout(300);
const reannotate = page.getByRole('button', { name: /Re-annotate from this frame/ });
check(await reannotate.isEnabled(), 'moving the box enables Re-annotate');
await reannotate.click();
await page.waitForTimeout(2500);
check(state.reanchors === 1, 'one re-anchor request was sent');
check(state.patches.some((p) => p.action === 'mark-reannotated' && p.frameIds[0] === '000010'), 'the frame was marked re-annotated');
check((await page.locator('.issue-thumb').count()) === 1, 'the re-annotated frame left the to-check list (' + (await page.locator('.issue-thumb').count()) + ' left)');

// 3. back on Track: the count follows
await page.getByRole('button', { name: 'Back', exact: true }).click();
await page.waitForSelector('.trackfix-layout');
await page.waitForTimeout(800);
check((await page.getByText('1 of 90 frames need attention').count()) === 1, 'Track now says 1 frame needs attention');
await page.screenshot({ path: 'e2e/out/track2.png' });

console.log('problems:', problems.length ? problems.slice(0, 5) : 'none');
await browser.close();
process.exit(fail.length ? 1 : 0);
