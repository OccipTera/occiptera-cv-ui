// The mandatory job name: Create with an empty name shows "Give the job a name." and sends no request.
// The app must be running (APP, default http://localhost:5173). Run with: APP=http://localhost:5174 node e2e/job-name.mjs
// Screenshot: e2e/out/job-name-empty.png.
import { launch } from './browser.mjs';

const APP = process.env.APP ?? 'http://localhost:5173';
const API = 'http://api.test';

const fail = [];
const check = (ok, what) => { console.log(ok ? 'PASS' : 'FAIL', what); if (!ok) fail.push(what); };
const problems = [];
const json = (route, body, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });

let createPosts = 0;

const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.addInitScript(() => localStorage.setItem('onboarding_done', '1'));
page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
await page.route('**/config.json', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ apiBaseUrl: API }) }));

await page.route(`${API}/**`, async (route) => {
  const url = new URL(route.request().url());
  const p = url.pathname;
  const method = route.request().method();
  if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
  if (p === '/api/v1/auth/config') return json(route, { mode: 'disabled' });
  if (p === '/api/v1/me') return json(route, { userId: 1, displayName: 'Test User', status: 'active' });
  if (p === '/api/v1/me/preferences') return json(route, {});
  if (p === '/api/v1/me/notifications') return json(route, { items: [], unreadCount: 0, nextCursor: null });
  if (p === '/api/v1/me/activity') return json(route, { items: [] });
  if (p === '/health/ready') return json(route, { status: 'ready' });
  if (p === '/api/v1/jobs' && method === 'GET') return json(route, { items: [], total: 0, nextCursor: null });
  if (p === '/api/v1/jobs' && method === 'POST') { createPosts += 1; return json(route, { jobId: '2001', status: 'QUEUED', draft: true, objectsCount: 0 }, 201); }
  if (p === '/api/v1/datasets') return json(route, { items: [] });
  if (p === '/api/v1/models') return json(route, []);
  return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
});

await page.goto(APP + '/jobs');
await page.getByRole('button', { name: 'New job' }).first().click();
await page.getByRole('dialog', { name: 'New job' }).waitFor({ state: 'visible', timeout: 8000 });
// The name is empty: Create is blocked with the message and no job is made.
await page.getByRole('button', { name: 'Create & start' }).click();
await page.getByText('Give the job a name.').first().waitFor({ state: 'visible', timeout: 8000 });
check(createPosts === 0, `Create with an empty name sends no request (${createPosts} POST to /api/v1/jobs)`);
await page.screenshot({ path: 'e2e/out/job-name-empty.png' });

console.log('problems:', problems.length ? problems.slice(0, 5) : 'none');
await browser.close();
process.exit(fail.length || problems.length ? 1 : 0);