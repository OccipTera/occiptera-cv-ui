// The job bar's locked steps say why they are locked: a short reason on hover and on keyboard focus,
// and the same words as the step's accessible description. A new job (no objects) at /jobs/1001/annotate:
// Track waits on the server ("Box at least one object first."), Review waits on Track ("Track the objects
// first."). The API is mocked here (like review-states.mjs: the app's config.json is pointed at
// http://api.test, which this script answers), so no backend and no sign-in are needed; the app must be
// running (APP, default http://localhost:5173). Run with: node e2e/step-bar.mjs
//
// Screenshots (viewport 1366x768): e2e/out/step-bar-hover.png and e2e/out/step-bar-focus.png.
import fs from 'node:fs';
import { launch } from './browser.mjs';

const APP = process.env.APP ?? 'http://localhost:5173';
const problems = [];
const browser = await launch();

const clip = fs.readFileSync(new URL('./media/clip.webm', import.meta.url));
const workspaceFixture = JSON.parse(fs.readFileSync(new URL('../src/test/fixtures/job-workspace-annotated.json', import.meta.url), 'utf8'));

// A new job: nothing boxed yet, so Track and Review wait on the server.
const workspace = {
  ...workspaceFixture,
  objects: [],
  classes: [],
  video: { fileName: 'clip.webm', width: 640, height: 360, fps: 30, frameCount: 90 },
  media: { videoUrl: '/api/v1/jobs/1001/video', thumbnailUrl: null },
  workflow: { steps: { annotate: 'available', track: 'locked', review: 'locked', publish: 'locked' }, unlockedUpTo: 'annotate', trackingOutOfDate: false, objectsTotal: 0, objectsTracked: 0, objectsToTrack: 0, flaggedPending: 0, versions: 0, publishBlockers: [] },
};

const json = (route, body, status = 200, headers = {}) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });

const page = await browser.newPage();
await page.setViewportSize({ width: 1366, height: 768 });
await page.addInitScript(() => {
  try { window.localStorage.setItem('onboarding_done', '1'); } catch { /* not available */ }
});
page.on('console', (message) => {
  // The live-update routes answer 503 on purpose (the bar must not depend on them); anything else is a problem.
  const text = message.text();
  if (message.type() === 'error' && !/Failed to load resource/.test(text)) problems.push(`console: ${text}`);
});
page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));

await page.route('**/config.json', (r) => json(r, { apiBaseUrl: 'http://api.test' }));
await page.route('http://api.test/**', async (route) => {
  const url = new URL(route.request().url());
  const path = url.pathname;
  const method = route.request().method();
  if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
  if (path === '/api/v1/auth/config') return json(route, { mode: 'disabled' });
  if (path === '/api/v1/me') return json(route, { userId: 1, displayName: 'Test User', status: 'active' });
  if (path === '/api/v1/me/preferences') return json(route, {});
  if (path === '/api/v1/me/notifications') return json(route, { items: [], unreadCount: 0, nextCursor: null });
  if (path === '/api/v1/me/activity') return json(route, { items: [], recent: [], activitySeenAt: null });
  if (path === '/health/ready') return json(route, { status: 'ready' });
  if (path === '/api/v1/jobs' && method === 'GET') return json(route, { items: [], total: 0, nextCursor: null });
  if (path === '/api/v1/jobs/1001' && method === 'GET') return json(route, workspace, 200, { etag: '"x"' });
  if (path === '/api/v1/jobs/1001/video-ticket' && method === 'POST') return json(route, { ticket: 't', expiresIn: 1800 });
  if (path === '/api/v1/jobs/1001/video' && method === 'GET') {
    // The video route: HTTP Range, like the real API.
    const range = route.request().headers()['range'];
    const headers = { 'access-control-allow-origin': '*', 'accept-ranges': 'bytes', 'content-type': 'video/webm' };
    if (!range) return route.fulfill({ status: 200, headers: { ...headers, 'content-length': String(clip.length) }, body: clip });
    const [a, b] = range.replace('bytes=', '').split('-');
    const start = Number(a);
    const end = b ? Number(b) : clip.length - 1;
    return route.fulfill({ status: 206, headers: { ...headers, 'content-range': `bytes ${start}-${end}/${clip.length}`, 'content-length': String(end - start + 1) }, body: clip.subarray(start, end + 1) });
  }
  if (path.endsWith('/logs')) return json(route, { items: [], hasOlder: false, source: 'live' });
  if (path.endsWith('/events') || path.endsWith('/job-updates')) return json(route, { code: 'http.503', detail: 'off' }, 503);
  return json(route, { code: 'http.404', detail: `no mock for ${method} ${path}` }, 404);
});

const expect = (ok, what) => {
  if (!ok) problems.push(what);
};

await page.goto(`${APP}/jobs/1001/annotate`, { waitUntil: 'domcontentloaded' });
await page.locator('.job-bar').waitFor({ timeout: 15000 });
// The bar keeps its height: the locked steps' hidden description spans are out of the flow.
const barHeight = await page.locator('.job-bar').evaluate((el) => el.getBoundingClientRect().height);
expect(barHeight === 56, `step-bar: the bar is ${barHeight}px tall, expected 56`);

const track = page.locator('button.job-step', { hasText: 'Track' });
const review = page.locator('button.job-step', { hasText: 'Review' });
expect(await track.getAttribute('aria-disabled') === 'true', 'step-bar: Track is not aria-disabled');
expect(await review.getAttribute('aria-disabled') === 'true', 'step-bar: Review is not aria-disabled');

// Hover Track: the reason shows as a tooltip under the step.
await track.hover();
await page.getByRole('tooltip').filter({ hasText: 'Box at least one object first.' }).waitFor({ timeout: 8000 });
await page.waitForTimeout(300);
await page.screenshot({ path: 'e2e/out/step-bar-hover.png' });
console.log('shot e2e/out/step-bar-hover.png');
await page.mouse.move(0, 0); // let the tooltip close before the focus check
await page.waitForTimeout(600);

// Tab-focus to Track with the keyboard: the same reason shows.
let focused = '';
for (let i = 0; i < 25 && focused !== 'Track'; i += 1) {
  await page.keyboard.press('Tab');
  focused = await page.evaluate(() => document.activeElement?.querySelector('.job-step-label')?.textContent ?? '');
}
expect(focused === 'Track', `step-bar: Tab did not reach Track (last focus: ${focused || 'none'})`);
await page.getByRole('tooltip').filter({ hasText: 'Box at least one object first.' }).waitFor({ timeout: 8000 });
await page.waitForTimeout(300);
await page.screenshot({ path: 'e2e/out/step-bar-focus.png' });
console.log('shot e2e/out/step-bar-focus.png');

// Review waits on Track, and says so.
await review.hover();
await page.getByRole('tooltip').filter({ hasText: 'Track the objects first.' }).waitFor({ timeout: 8000 });
await page.waitForTimeout(300);

await browser.close();
console.log(problems.length ? `problems:\n${problems.join('\n')}` : 'problems: none');
process.exit(problems.length ? 1 : 0);
