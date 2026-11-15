// Real-browser check of the per-job terminal (plan 04): only the job in view, missed lines on return, restore after a
// refresh, and a heavy stream (50k lines) that keeps the DOM small and the scroll smooth.
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const FIX = new URL('../src/test/fixtures/', import.meta.url);
const fx = (name) => JSON.parse(fs.readFileSync(new URL(name, FIX), 'utf8'));
const APP = process.env.APP ?? 'http://localhost:5173';

const BASE = 1700000000000;
const logs = { 1001: [], 1002: [], 1003: [] };
const add = (job, n, label) => {
  for (let i = 0; i < n; i += 1) {
    const seq = logs[job].length;
    logs[job].push({
      id: `${BASE + seq}-0`, ts: '2026-11-14T10:00:00+00:00', jobId: String(job), attemptId: 'A1', scope: 'tracking',
      type: 'log', level: 'info', event: 'tracking.log', message: `${label}-${seq}`, data: {},
    });
  }
};
add(1001, 30, 'A');
add(1002, 20, 'B');
add(1003, 50000, 'H');

const cmp = (a, b) => Number(a.split('-')[0]) - Number(b.split('-')[0]);
const json = (route, body, status = 200, headers = {}) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });

const browser = await chromium.launch({ executablePath: process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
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
  if (p === '/health/ready') return json(route, { status: 'ready' });
  if (p === '/api/v1/jobs' && m === 'GET') return json(route, { items: [], total: 0, nextCursor: null });
  const job = p.match(/^\/api\/v1\/jobs\/(\d+)(\/.*)?$/);
  if (job) {
    const [, id, rest = ''] = job;
    if (rest === '' && m === 'GET') {
      const w = fx('job-workspace-annotated.json');
      w.job.job_id = id;
      w.workflow = { steps: { annotate: 'available', track: 'locked', fix: 'locked', review: 'locked', train: 'locked' }, unlockedUpTo: 'annotate', trackingOutOfDate: false };
      return json(route, w, 200, { etag: '"x"' });
    }
    if (rest === '/logs') {
      const all = logs[id];
      const limit = Number(url.searchParams.get('limit') ?? 200);
      const before = url.searchParams.get('before');
      const after = url.searchParams.get('after');
      let items;
      let hasOlder;
      if (after) { items = all.filter((e) => cmp(e.id, after) > 0).slice(0, limit); hasOlder = false; }
      else if (before) { const older = all.filter((e) => cmp(e.id, before) < 0); items = older.slice(-limit); hasOlder = older.length > limit; }
      else if (id === '1003') { items = []; hasOlder = false; } // the heavy job arrives only through the live stream
      else { items = all.slice(-limit); hasOlder = all.length > limit; }
      return json(route, { items, hasOlder, source: 'live' });
    }
    if (rest === '/events') {
      const last = route.request().headers()['last-event-id'];
      const events = last ? all(id).filter((e) => cmp(e.id, last) > 0) : id === '1003' ? all(id) : [];
      const body = events.map((e) => `id: ${e.id}\ndata: ${JSON.stringify(e)}\n\n`).join('') || ': keep-alive\n\n';
      return route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream', 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body });
    }
    return json(route, [], 200);
  }
  if (p.endsWith('/job-updates')) return json(route, { code: 'http.503' }, 503);
  return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
});
function all(id) { return logs[id]; }

const fail = [];
const check = (ok, what) => { console.log(ok ? 'PASS' : 'FAIL', what); if (!ok) fail.push(what); };
// The list is virtualised, so read the whole buffer by walking the scroll position top to bottom.
const lines = () => page.evaluate(async () => {
  const el = document.querySelector('.terminal-log');
  const out = [];
  const seen = new Set();
  el.scrollTop = 0;
  for (let guard = 0; guard < 200; guard += 1) {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    for (const node of el.querySelectorAll('.log-line')) {
      const top = node.style.transform || node.style.top;
      const text = node.querySelector('.log-message').textContent;
      if (!seen.has(text)) { seen.add(text); out.push(text); }
    }
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 2) break;
    el.scrollTop += el.clientHeight - 20;
  }
  return out;
});
const go = (to) => page.evaluate((path) => { history.pushState({}, '', path); window.dispatchEvent(new PopStateEvent('popstate')); }, to);
const settle = (ms = 700) => page.waitForTimeout(ms);

// 1. Job A shows its own lines (the latest page), nothing from B.
await page.goto(`${APP}/jobs/1001/annotate`);
await page.waitForSelector('.log-line', { timeout: 15000 });
await settle();
let seen = await lines();
check(seen.length === 30 && seen.every((t) => t.startsWith('A-')), `job A shows its 30 lines only (${seen.length})`);

// 2. Open job B in the same session: only B's lines.
await go('/jobs/1002/annotate');
await page.waitForFunction(() => [...document.querySelectorAll('.log-message')].some((e) => e.textContent.startsWith('B-')), null, { timeout: 10000 });
await settle();
seen = await lines();
check(seen.length === 20 && seen.every((t) => t.startsWith('B-')), `job B shows only its own lines (${seen.length})`);

// 3. Events arrive for A while away; coming back shows them, in order, no repeats.
add(1001, 12, 'A');
await go('/jobs/1001/annotate');
await page.waitForFunction(() => [...document.querySelectorAll('.log-message')].some((e) => e.textContent === 'A-41'), null, { timeout: 10000 }).catch(() => undefined);
await settle(2500);
seen = await lines();
const expected = Array.from({ length: 42 }, (_, i) => `A-${i}`);
check(JSON.stringify(seen) === JSON.stringify(expected), `returning to A shows the 12 missed lines in order, none twice (${seen.length} lines, last ${seen.at(-1)})`);

// 4. A refresh mid-run restores the terminal.
await page.reload();
await page.waitForSelector('.log-line', { timeout: 15000 });
await settle();
seen = await lines();
check(seen.length === 42 && seen.at(-1) === 'A-41', `after a refresh the terminal is back (${seen.length} lines)`);

// 5. A heavy job: 50k lines reach the browser; the DOM stays small and scrolling stays smooth.
await go('/jobs/1003/annotate');
await page.waitForSelector('.log-line', { timeout: 15000 });
await settle(4000);
const tail = await page.locator('.log-line .log-message').last().innerText();
check(tail === 'H-49999', `all 50k live lines went through; the newest is ${tail}`);
const rows = await page.locator('.log-line').count();
check(rows < 200, `the terminal renders ${rows} rows (limit 200)`);
const scroller = page.locator('.terminal-log');
await scroller.hover();
const stats = await page.evaluate(() => new Promise((resolve) => {
  const el = document.querySelector('.terminal-log');
  const deltas = [];
  let last = performance.now();
  let n = 0;
  el.scrollTop = el.scrollHeight;
  const tick = (now) => {
    deltas.push(now - last);
    last = now;
    el.scrollTop -= 400; // scroll up through the buffer
    n += 1;
    if (n < 180) requestAnimationFrame(tick);
    else {
      deltas.shift();
      deltas.sort((a, b) => a - b);
      const pick = (q) => deltas[Math.min(deltas.length - 1, Math.floor(q * deltas.length))];
      resolve({ frames: deltas.length, median: pick(0.5), p95: pick(0.95), max: deltas.at(-1), rows: document.querySelectorAll('.log-line').length });
    }
  };
  requestAnimationFrame(tick);
}));
console.log('scroll frame times (ms):', JSON.stringify(stats));
check(stats.rows < 200, `rows stay bounded while scrolling (${stats.rows})`);
check(stats.p95 < 20, `scrolling holds 60fps at the 95th percentile (${stats.p95.toFixed(1)} ms; median ${stats.median.toFixed(1)})`);

console.log('problems:', problems.length ? problems.slice(0, 5) : 'none');
await browser.close();
process.exit(fail.length ? 1 : 0);
