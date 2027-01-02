// Real-browser check of the retry copy (workspace#149): while the app will retry a failed export by itself, the
// export page and the dataset page say "Waiting to retry" with the reason instead of only "Queued". Four cases of the
// export output at 1440x900, light and dark. Screenshots: e2e/out/export-retry-*.png.
import { launch } from './browser.mjs';

const APP = process.env.APP ?? 'http://localhost:5173';
const json = (route, body, status = 200, headers = {}) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });

const ERROR = 'The job failed unexpectedly.';
const CASES = {
  'queued-error': { state: 'QUEUED', error: ERROR, endedAt: null },
  retrying: { state: 'RETRYING', error: ERROR, endedAt: null },
  failed: { state: 'FAILED', error: ERROR, endedAt: '2026-12-14T10:05:00+00:00' },
  queued: { state: 'QUEUED', error: null, endedAt: null },
};
const state = { which: 'queued-error' };

const version = {
  versionId: 'dsv_1', jobId: '1001', datasetId: 'ds_1', number: 1, name: 'v1', notes: '', createdAt: new Date(Date.now() - 7200000).toISOString(),
  source: 'draft', state: 'ready', error: null, frameCount: 142, classCounts: { 0: 410, 1: 260 }, classNames: { 0: 'forklift', 1: 'person' },
  split: { train: 114, val: 28 }, readiness: [],
};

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
  if (p === '/api/v1/jobs' && m === 'GET') return json(route, { items: [], total: 0, nextCursor: null });
  if (p === '/api/v1/datasets' && m === 'GET') return json(route, { items: [{ datasetId: 'ds_1', name: 'Warehouse aisle 3', createdAt: version.createdAt, updatedAt: version.createdAt, sourceJobIds: ['1001'], sourceVideo: 'aisle3.mp4', jobDeleted: false, versionCount: 1, newestVersion: version, frameCount: version.frameCount, classCounts: version.classCounts, outputsCount: 0 }] });
  if (p === '/api/v1/datasets/ds_1') return json(route, { datasetId: 'ds_1', name: 'Warehouse aisle 3', createdAt: version.createdAt, updatedAt: version.createdAt, sourceJobIds: ['1001'], sourceVideo: 'aisle3.mp4', jobDeleted: false, versionCount: 1, newestVersion: null, frameCount: version.frameCount, classCounts: version.classCounts, outputsCount: 0 });
  if (p === '/api/v1/datasets/ds_1/versions') return json(route, { items: [version] });
  if (p === '/api/v1/runs' && m === 'GET') return json(route, { items: [], nextCursor: null });
  if (p === '/api/v1/catalog/training-contract') return json(route, { tasks: [], families: [] });
  if (p === '/api/v1/catalog/training-models') return json(route, []);
  if (p === '/api/v1/datasets/ds_1/versions/dsv_1') return json(route, version);
  if (p === '/api/v1/datasets/ds_1/versions/dsv_1/outputs') {
    const c = CASES[state.which];
    return json(route, { items: [{ outputId: 'exp_1', tool: 'export', kind: 'export', jobId: '1001', versionId: 'dsv_1', settings: { format: 'yolo', includeFrames: false }, state: c.state, percent: 0, createdAt: '2026-12-14T09:00:00+00:00', endedAt: c.endedAt, error: c.error, result: null }] });
  }
  if (p.endsWith('/events') || p.endsWith('/job-updates')) return json(route, { code: 'http.503' }, 503);
  return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
});

const fail = [];
const check = (ok, what) => { console.log(ok ? 'PASS' : 'FAIL', what); if (!ok) fail.push(what); };
const shot = async (kind, which, theme) => {
  await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `e2e/out/export-retry-${kind}-${which}${theme === 'dark' ? '-dark' : ''}.png` });
};
const visit = async (path, ready) => { await page.goto(APP + path); await page.waitForSelector(ready, { timeout: 15000 }); await page.waitForTimeout(800); };

for (const which of Object.keys(CASES)) {
  state.which = which;
  const c = CASES[which];

  // The export page, at its new address.
  await visit('/tools/export?dataset=ds_1&version=dsv_1', c.state === 'FAILED' ? '.export-tool-error' : '[role="progressbar"]');
  const exportButton = page.getByRole('button', { name: 'Export', exact: true });
  if (which === 'queued-error' || which === 'retrying') {
    check((await page.getByText('Waiting to retry').count()) >= 1, `export ${which}: says Waiting to retry`);
    check((await page.getByText(`The last attempt failed: ${ERROR} It is tried again by itself in a few minutes.`).count()) === 1, `export ${which}: the retry sentence`);
    check(await exportButton.isDisabled(), `export ${which}: the Export button is disabled`);
  } else if (which === 'failed') {
    check((await page.getByRole('alert').getByText(ERROR).count()) === 1, 'export failed: shows the error');
    check(await exportButton.isEnabled(), 'export failed: the Export button is enabled');
    check((await page.getByText('The last attempt failed:').count()) === 0, 'export failed: no retry sentence');
  } else {
    check((await page.getByText('Queued', { exact: true }).count()) >= 1, 'export queued: says Queued');
    check((await page.getByText('Waiting to retry').count()) === 0, 'export queued: no retry wording');
    check((await page.getByText('The last attempt failed:').count()) === 0, 'export queued: no retry sentence');
    check(await exportButton.isDisabled(), 'export queued: the Export button is disabled');
  }
  for (const theme of ['light', 'dark']) await shot('export', which, theme);

  // The dataset page, with the outputs table scrolled into view.
  await visit('/datasets/ds_1?tab=overview', 'table.dt');
  await page.locator('table.dt').scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  const row = page.locator('table.dt tbody tr').first();
  if (which === 'queued-error' || which === 'retrying') {
    check((await row.getByText('Waiting to retry').count()) === 1, `dataset ${which}: the row says Waiting to retry`);
  } else if (which === 'failed') {
    check((await row.getByText('Failed', { exact: true }).count()) === 1, 'dataset failed: the row says Failed');
    check((await row.getByRole('alert').getByText(ERROR).count()) === 1, 'dataset failed: the row shows the reason');
  } else {
    check((await row.getByText('Queued', { exact: true }).count()) === 1, 'dataset queued: the row says Queued');
    check((await row.getByText('Waiting to retry').count()) === 0, 'dataset queued: no retry wording');
  }
  for (const theme of ['light', 'dark']) await shot('dataset', which, theme);
}

console.log('problems:', problems.length ? problems.join('; ') : 'none');
await browser.close();
if (fail.length || problems.length) { console.log('FAILED:', fail.length); process.exit(1); }
console.log('all passed');
