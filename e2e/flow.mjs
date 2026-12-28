// Real-browser check of: a job opens without the logo cover, Track and the Flagged view of Review (re-anchor clears the frame).
import { launch } from './browser.mjs';
import fs from 'node:fs';
import path from 'node:path';

const FIX = new URL('../src/test/fixtures/', import.meta.url);
const fx = (name) => JSON.parse(fs.readFileSync(new URL(name, FIX), 'utf8'));

const issues = [
  { frameId: '000010', fileName: '000010.jpg', errors: ['obj1: large center jump'], warnings: [], status: 'pending' },
  { frameId: '000020', fileName: '000020.jpg', errors: ['obj1: empty mask'], warnings: [], status: 'pending' },
];
const state = { issues, patches: [], reanchors: 0, delay: 0, reanchorRunning: false };
const summary = () => ({ totalFrames: 90, goodFrames: 88, flaggedFrames: 2 });

const workspace = () => {
  const w = fx('job-workspace-annotated.json');
  w.video = { fileName: 'clip.webm', width: 640, height: 360, fps: 30, frameCount: 90 };
  w.media = { videoUrl: '/api/v1/jobs/1001/video', thumbnailUrl: null };
  w.workflow = { steps: { annotate: 'done', track: 'done', review: 'attention', publish: 'attention', dataset: 'locked' }, unlockedUpTo: 'publish', trackingOutOfDate: false, objectsTotal: 1, objectsTracked: 1, objectsToTrack: 0, flaggedPending: 2, versions: 0, publishBlockers: [] };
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
  if (p === '/api/v1/jobs/1001/reanchors' && m === 'POST') { state.reanchors += 1; state.reanchorRunning = true; return json(route, { operationId: 'op1', status: 'QUEUED' }, 202); }
  if (p === '/api/v1/jobs/1001/reanchors/op1') return json(route, { operationId: 'op1', status: state.reanchorRunning ? 'RUNNING' : 'COMPLETED' });
  if (p === '/api/v1/jobs/1001/runs') return json(route, { items: [{ runId: 'r1', jobId: '1001', kind: 'tracking', state: 'COMPLETED', percent: 100, ended: true, cancellable: false }, ...(state.reanchorRunning ? [{ runId: 'r2', jobId: '1001', kind: 'reanchor', state: 'RUNNING', stage: 'tracking', percent: 40, etaSeconds: 90, startedAt: '2026-01-01T00:00:00Z', ended: false, cancellable: true }] : [])] });
  if (p === '/api/v1/catalog/tracking-models') return json(route, fx('tracking-models.json'));
  if (p === '/api/v1/catalog/training-models') return json(route, fx('training-models.json'));
  if (p.endsWith('/logs')) return json(route, { items: [], hasOlder: false, source: 'live' });
  if (p.endsWith('/events') || p.endsWith('/job-updates')) return json(route, { code: 'http.503' }, 503);
  return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
});

const fail = [];
const check = (ok, what) => { console.log(ok ? 'PASS' : 'FAIL', what); if (!ok) fail.push(what); };

// 1. a job shows the logo over its page area while it loads (the top bar and the rail stay usable)
state.delay = 1200;
const noScroll = async (what) => check(!(await page.evaluate(() => { const s = document.querySelector('.view-slot'); return s ? s.scrollHeight > s.clientHeight + 1 : false; })), 'no scrollbar on ' + what);
await page.goto((process.env.APP ?? 'http://localhost:5173') + '/jobs/1001/track');
await page.waitForTimeout(700);
check((await page.locator('.page-loader').count()) === 1, 'the OccipLab logo covers the page area while the job loads');
state.delay = 0;
await page.waitForSelector('.trackfix-view', { timeout: 15000 });
await page.waitForTimeout(500);
await page.screenshot({ path: 'e2e/out/track.png' });
check((await page.getByRole('navigation', { name: 'Workflow steps' }).getByText('2 flagged').count()) === 1, 'the step strip says 2 frames are flagged');
await noScroll('Track');

// 2. the fix page: re-anchor frame 10, it leaves the to-check list
await page.getByRole('button', { name: /^Step 3: Review/ }).click();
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
await page.waitForTimeout(1500);
check(state.reanchors === 1, 'one re-anchor request was sent');
// The re-anchor is still running: its status shows above the picture and a second start is held back.
const raStatus = page.getByRole('status', { name: 'Re-anchor status' });
check(await raStatus.isVisible(), 'a running re-anchor shows its status');
check((await raStatus.innerText()).includes('40%'), 'the status shows the percent');
await page.screenshot({ path: 'e2e/out/fix-reanchor-running.png' });
check(await reannotate.isDisabled(), 'a second start is held back while one runs');
state.reanchorRunning = false;
await page.waitForTimeout(7000);
check(state.patches.some((p) => p.action === 'mark-reannotated' && p.frameIds[0] === '000010'), 'the frame was marked re-annotated');
check((await page.locator('.issue-thumb').count()) === 2 && (await page.locator('.issue-thumb.reviewed').count()) === 1, 'the re-annotated frame stays in the list, marked as dealt with (' + (await page.locator('.issue-thumb.reviewed').count()) + ' marked)');

// A re-anchor started elsewhere (or before a reload) shows on whichever frame is in view, and goes when it ends.
state.reanchorRunning = true;
await page.reload();
await page.waitForSelector('.trackfix-flagged-layout', { timeout: 10000 });
await page.locator('.issue-thumb').nth(1).click();
await raStatus.waitFor({ timeout: 8000 });
check(await raStatus.isVisible(), 'after a reload, on another frame, the status still shows');
state.reanchorRunning = false;
await page.waitForTimeout(7000);
check((await raStatus.count()) === 0, 'the status goes when the re-anchor ends');

// 3. back on Track
await page.getByRole('button', { name: /^Step 2: Track/ }).click();
await page.waitForSelector('.trackfix-view');
await page.waitForTimeout(800);
check((await page.getByRole('button', { name: /^Step 3: Review/ }).count()) === 1, 'back on Track, with the Review step one click away');
await page.screenshot({ path: 'e2e/out/track2.png' });

console.log('problems:', problems.length ? problems.slice(0, 5) : 'none');
await browser.close();
process.exit(fail.length ? 1 : 0);
