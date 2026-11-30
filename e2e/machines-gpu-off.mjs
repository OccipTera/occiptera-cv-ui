// Browser check for the GPU-turned-off tag on Linked Resources (Settings): a machine whose connector
// has one GPU turned off shows "Off on this machine" next to that GPU only. The API is mocked from the
// app's own fixtures, so nothing needs signing in. Files land in e2e/out/machines-gpu-off*.png.
import { launch } from './browser.mjs';
import fs from 'node:fs';

const FIX = new URL('../src/test/fixtures/', import.meta.url);
const fx = (name) => JSON.parse(fs.readFileSync(new URL(name, FIX), 'utf8'));
const APP = process.env.APP ?? 'http://localhost:5173';
const machines = fx('machines-one-gpu-off.json');

const json = (route, body, status = 200, headers = {}) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });

const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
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
  if (p === '/api/v1/me/notifications') return json(route, { items: [], unreadCount: 0, nextCursor: null });
  if (p === '/api/v1/me/activity') return json(route, { items: [] });
  if (p === '/api/v1/compute/machines') return json(route, machines);
  if (p === '/api/v1/compute/workloads') return json(route, fx('compute-workloads.json'));
  return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
});

const fail = [];
const check = (ok, what) => { console.log(ok ? 'PASS' : 'FAIL', what); if (!ok) fail.push(what); };

for (const theme of ['light', 'dark']) {
  await page.emulateMedia({ colorScheme: theme });
  await page.goto(`${APP}/settings/machines`);
  await page.waitForSelector('.machines-row-gpu-item', { timeout: 15000 });
  await page.waitForTimeout(600);
  await page.screenshot({ path: `e2e/out/machines-gpu-off${theme === 'dark' ? '-dark' : ''}.png` });
}

// The tag appears exactly once, on the turned-off GPU (the RTX 3060), not the RTX 5080.
await page.emulateMedia({ colorScheme: 'light' });
await page.goto(`${APP}/settings/machines`);
await page.waitForSelector('.machines-row-gpu-item', { timeout: 15000 });
const tags = page.getByText('Off on this machine', { exact: true });
check((await tags.count()) === 1, '"Off on this machine" appears exactly once');
const offItem = page.locator('.machines-row-gpu-item', { hasText: 'NVIDIA GeForce RTX 3060' });
const onItem = page.locator('.machines-row-gpu-item', { hasText: 'NVIDIA GeForce RTX 5080' });
check((await offItem.locator('text=Off on this machine').count()) === 1, 'the tag sits with the RTX 3060');
check((await onItem.locator('text=Off on this machine').count()) === 0, 'no tag on the RTX 5080');

check(problems.length === 0, 'no page errors' + (problems.length ? ': ' + problems.join('; ') : ''));
await browser.close();
console.log('problems:', problems.length ? problems.slice(0, 5) : 'none');
process.exit(fail.length ? 1 : 0);
