// Real-browser check of live job cards (plan 04): a running job's card moves on All jobs without a refresh. (Home shows running work from Activity, not cards.)
import { launch } from './browser.mjs';
import fs from 'node:fs';

const FIX = new URL('../src/test/fixtures/', import.meta.url);
const list = JSON.parse(fs.readFileSync(new URL('jobs-list.json', FIX), 'utf8'));
const APP = process.env.APP ?? 'http://localhost:5173';
let percent = 42;
let seq = 0;

const json = (route, body, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });

const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
await page.addInitScript(() => {
  localStorage.setItem('onboarding_done', '1');
  localStorage.setItem('cvf.jobsView', 'grid');
});
const problems = [];
page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));

await page.route('**/config.json', (r) => json(r, { apiBaseUrl: 'http://api.test' }));
await page.route('http://api.test/**', async (route) => {
  const p = new URL(route.request().url()).pathname;
  if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
  if (p === '/api/v1/auth/config') return json(route, { mode: 'disabled' });
  if (p === '/api/v1/me') return json(route, { userId: 1, displayName: 'Test User', status: 'active' });
  if (p === '/api/v1/me/preferences') return json(route, {});
  if (p === '/health/ready') return json(route, { status: 'ready' });
  if (p === '/api/v1/jobs') return json(route, { ...list, nextCursor: null });
  if (p === '/api/v1/me/job-updates') {
    // Each connection delivers one update and closes; the client reconnects on its own with the last id.
    percent = Math.min(95, percent + 10);
    seq += 1;
    const data = JSON.stringify({ data: { jobId: '1002', status: 'TRACKING', stage: 'tracking', percent } });
    return route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream', 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: `id: 17000000000${seq}-0\ndata: ${data}\n\n` });
  }
  return json(route, { code: 'http.404' }, 404);
});

const fail = [];
const check = (ok, what) => { console.log(ok ? 'PASS' : 'FAIL', what); if (!ok) fail.push(what); };
// A card shows its progress in the status badge ("Tracking 52%"); there is no bar under it any more.
const width = () => page.locator('.jc', { hasText: 'clip-1002' }).first().locator('.status-badge').innerText().then((text) => parseFloat((text.match(/(\d+(?:\.\d+)?)\s*%/) ?? [])[1] ?? 'NaN'));

async function moves(where) {
  await page.waitForSelector('.jc', { timeout: 15000 });
  const first = await width();
  await page.waitForFunction((start) => {
    const badge = [...document.querySelectorAll('.jc')].find((c) => c.textContent.includes('clip-1002'))?.querySelector('.status-badge');
    const shown = parseFloat((badge?.textContent?.match(/(\d+(?:\.\d+)?)\s*%/) ?? [])[1] ?? 'NaN');
    return shown > start + 15;
  }, first, { timeout: 15000 }).catch(() => undefined);
  const later = await width();
  check(later > first, `${where}: the running job's card moved from ${first}% to ${later}% without a refresh`);
}

await page.goto(`${APP}/jobs`);
await moves('All jobs');

console.log('problems:', problems.length ? problems.slice(0, 5) : 'none');
await browser.close();
process.exit(fail.length ? 1 : 0);
