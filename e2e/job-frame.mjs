// The job frame around the three steps (#788): one header (back, the job's name and its menu, the three
// steps with their counts, the button to go on), one picture place, one 320 px panel and the docked
// Output. The API is mocked from the app's own contract fixtures, so no backend and no sign-in are
// needed; the app must be running (APP, default http://localhost:5173). Run with: node e2e/job-frame.mjs
//
// Screenshots: e2e/out/job-frame-<step>-<theme>-<width>.png (1440x900 light and dark, 480x800 light).
import fs from 'node:fs';
import { launch } from './browser.mjs';

const FIX = new URL('../src/test/fixtures/', import.meta.url);
const fx = (name) => JSON.parse(fs.readFileSync(new URL(name, FIX), 'utf8'));
const clip = fs.readFileSync(new URL('./media/clip.webm', import.meta.url));

const workspace = fx('job-workspace-annotated.json');
workspace.objects[0].start_frame = 0;
workspace.objects[0].reanchors = [];
workspace.objects[0].initial_bbox = { x1: 100, y1: 80, x2: 300, y2: 220 };
workspace.job.video_file = 'clip.webm';
workspace.video = { fileName: 'clip.webm', width: 640, height: 360, fps: 30, frameCount: 90 };
workspace.media = { videoUrl: '/api/v1/jobs/1001/video', thumbnailUrl: null };
workspace.workflow = { steps: { annotate: 'available', track: 'available', review: 'available', publish: 'locked' }, unlockedUpTo: 'review', trackingOutOfDate: false };

const json = (route, body, status = 200, headers = {}) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });

const browser = await launch();
const problems = [];
const fail = [];
const check = (ok, what) => { console.log(ok ? 'PASS' : 'FAIL', what); if (!ok) fail.push(what); };

const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.addInitScript(() => localStorage.setItem('onboarding_done', '1'));
page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
// The script's own mock gaps answer 404/503 for routes it does not mock; those resource-load errors are the script's, not the app's.
page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && problems.push('console: ' + m.text() + ' ' + (m.location()?.url ?? '')));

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
  if (p === '/health/ready') return json(route, { status: 'ready' });
  if (p === '/api/v1/jobs' && m === 'GET') return json(route, { items: [], total: 0, nextCursor: null });
  if (p === '/api/v1/jobs/1001' && m === 'GET') return json(route, workspace, 200, { etag: '"x"' });
  if (p === '/api/v1/jobs/1001/runs' && m === 'GET') return json(route, { items: [], total: 0, nextCursor: null });
  if (p === '/api/v1/jobs/1001/video-ticket' && m === 'POST') return json(route, { ticket: 't', expiresIn: 1800 });
  if (p === '/api/v1/jobs/1001/video' && m === 'GET') {
    const range = route.request().headers()['range'];
    const headers = { 'access-control-allow-origin': '*', 'accept-ranges': 'bytes', 'content-type': 'video/webm' };
    if (!range) return route.fulfill({ status: 200, headers: { ...headers, 'content-length': String(clip.length) }, body: clip });
    const [a, b] = range.replace('bytes=', '').split('-');
    const start = Number(a);
    const end = b ? Number(b) : clip.length - 1;
    return route.fulfill({ status: 206, headers: { ...headers, 'content-range': `bytes ${start}-${end}/${clip.length}`, 'content-length': String(end - start + 1) }, body: clip.subarray(start, end + 1) });
  }
  if (p === '/api/v1/jobs/1001/annotations' && m === 'PUT') return json(route, fx('annotations-saved.json'), 200, { etag: 'W/"n"' });
  if (p.endsWith('/logs')) return json(route, { items: [], hasOlder: false, source: 'live' });
  if (p.endsWith('/events') || p.endsWith('/job-updates')) return json(route, { code: 'http.503' }, 503);
  return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
});

const APP = process.env.APP ?? 'http://localhost:5173';

// The header every step shares: back to Jobs, the job's name and its menu, the three steps, the way on.
async function headerChecks(step) {
  await page.goto(`${APP}/jobs/1001/${step}`);
  await page.locator('.job-bar').waitFor({ timeout: 15000 });
  check(await page.getByRole('button', { name: 'Back to Jobs' }).count() === 1, `${step}: the header has the way back to Jobs`);
  check(await page.locator('h1.app-header-title').count() === 1, `${step}: the header names the job`);
  check(await page.getByRole('button', { name: /^More actions for/ }).count() === 1, `${step}: the header has the job's menu`);
  const nav = page.getByRole('navigation', { name: 'Workflow steps' });
  check(await nav.getByRole('button').count() === 3, `${step}: the header shows the three steps`);
  check(await nav.getByRole('button', { name: new RegExp(step === 'annotate' ? 'Annotate' : step === 'track' ? 'Track' : 'Review') }).first().getAttribute('aria-current') === 'step', `${step}: the step in view is current`);
  check(await page.getByRole('region', { name: 'Output' }).count() === 1, `${step}: the Output dock is there`);
}

for (const theme of ['light', 'dark']) {
  await page.emulateMedia({ colorScheme: theme });
  for (const step of ['annotate', 'track', 'review']) {
    await headerChecks(step);
    if (step === 'annotate') {
      // One picture place, one 320 px panel, the diamonds over the timeline, the grouped label list.
      const rail = await page.locator('.annotate-rail').evaluate((el) => getComputedStyle(el).width);
      check(rail === '320px', `annotate: the panel is 320 px wide (${rail})`);
      check(await page.locator('.video-timeline-mark').count() > 0, 'annotate: the timeline marks the frames with drawn boxes');
      check(await page.locator('button.labels-group-pick').count() > 0, 'annotate: the labels head the objects');
      check(await page.locator('.object-item').count() > 0, 'annotate: the objects sit under their label');
    }
    if (step === 'review') {
      const rail = await page.locator('.review-right-rail').evaluate((el) => getComputedStyle(el).width);
      check(rail === '320px', `review: the panel is 320 px wide (${rail})`);
      check(await page.locator('.review-frame-counter').first().innerText().then((t) => t.startsWith('0 /')), 'review: the frames count from 0');
    }
    await page.screenshot({ path: `e2e/out/job-frame-${step}-${theme}-1440.png` });
    console.log(`shot e2e/out/job-frame-${step}-${theme}-1440.png`);
  }
}

// A phone: one column, the steps show their numbers only, the job's name has the header's line to itself.
await page.emulateMedia({ colorScheme: 'light' });
await page.setViewportSize({ width: 480, height: 800 });
await page.goto(`${APP}/jobs/1001/annotate`);
await page.locator('.job-bar').waitFor({ timeout: 15000 });
check(await page.locator('.job-step-label').first().evaluate((el) => getComputedStyle(el).display) === 'none', 'phone: the steps show their numbers only');
check(await page.locator('.annotate-main').evaluate((el) => getComputedStyle(el).flexDirection) === 'column', 'phone: the annotate page is one column');
check(await page.locator('h1.app-header-title').count() === 1, "phone: the job's name is in the header");
await page.screenshot({ path: 'e2e/out/job-frame-annotate-light-480.png' });
console.log('shot e2e/out/job-frame-annotate-light-480.png');

console.log('problems:', problems.length ? problems.slice(0, 5) : 'none');
await browser.close();
process.exit(fail.length ? 1 : 0);
