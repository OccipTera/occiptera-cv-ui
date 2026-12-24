// Screenshots of the app's main screens for a design review, light and dark: Home, All jobs, Datasets, Models, Settings and a job's
// Annotate step. The API is mocked from the app's own fixtures, so nothing needs signing in. Files land in e2e/out/screen-*.png.
import { launch } from './browser.mjs';
import fs from 'node:fs';

const FIX = new URL('../src/test/fixtures/', import.meta.url);
const fx = (name) => JSON.parse(fs.readFileSync(new URL(name, FIX), 'utf8'));
const APP = process.env.APP ?? 'http://localhost:5173';
const list = fx('jobs-list.json');

const json = (route, body, status = 200, headers = {}) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });

const v1 = { versionId: 'dsv_1', jobId: '1001', datasetId: 'ds_1', datasetName: 'Street cars', number: 1, name: 'v1', notes: '', createdAt: '2026-11-18T10:00:00+00:00', source: 'draft', state: 'ready', error: null, frameCount: 353, classCounts: { car: 280, bus: 73 }, split: { train: 282, val: 71 }, sizeBytes: 1572864 };
const dataset = { datasetId: 'ds_1', name: 'Street cars', createdAt: '2026-11-18T10:00:00+00:00', updatedAt: '2026-11-18T10:00:00+00:00', sourceJobIds: ['1001'], sourceVideo: 'street.mp4', jobDeleted: false, versionCount: 1, newestVersion: v1, frameCount: 353, classCounts: v1.classCounts, outputsCount: 1, sizeBytes: 1572864 };
const model = { runId: 'train-1', jobId: '1001', datasetId: 'ds_1', datasetName: 'Street cars', versionId: 'dsv_1', versionName: 'v1', versionNumber: 1, modelId: 'yolov8n', startedAt: '2026-11-19T10:00:00+00:00', finishedAt: '2026-11-19T11:00:00+00:00', finalMetrics: { map50: 0.71 } };

const notes = [
  { id: 'n1', type: 'publish.completed', level: 'success', title: 'Street cars v1 is published', body: '', createdAt: new Date(Date.now() - 600000).toISOString(), readAt: null, source: { jobId: '1001', datasetId: 'ds_1', versionId: 'dsv_0' } },
  { id: 'n2', type: 'quality.failed', level: 'error', title: 'Quality check failed: harbour-boats', body: 'Out of memory.', createdAt: new Date(Date.now() - 3600000).toISOString(), readAt: null, source: { jobId: '1002' } },
  { id: 'n3', type: 'training.completed', level: 'success', title: 'Training finished: street-cars', body: '', createdAt: new Date(Date.now() - 172800000).toISOString(), readAt: new Date(Date.now() - 86400000).toISOString(), source: { jobId: '1001', runId: 'train-1' } },
];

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
  if (p === '/api/v1/me/notifications') return json(route, { items: notes, unreadCount: notes.filter((n) => !n.readAt).length, nextCursor: null });
  if (p === '/api/v1/me/activity') return json(route, {
    items: [
      { runId: 'r1', jobId: '1002', jobName: 'harbour-boats', kind: 'tracking', state: 'RUNNING', percent: 42, ended: false, cancellable: true },
      { runId: 'dsv_a', jobId: '1001', jobName: 'street-cars', kind: 'publish', state: 'RUNNING', percent: 0, ended: false, cancellable: false, datasetId: 'ds_1', versionId: 'dsv_a', datasetName: 'Street cars', versionName: 'v2' },
      { runId: 'dsv_b', jobId: '1001', jobName: 'street-cars', kind: 'publish', state: 'QUEUED', stage: 'queued', percent: 0, ended: false, cancellable: false, datasetId: 'ds_1', versionId: 'dsv_b', datasetName: 'Street cars', versionName: 'v3' },
    ],
  });
  if (p === '/api/v1/jobs' && m === 'GET') return json(route, { ...list, nextCursor: null });
  if (p === '/api/v1/jobs/1001' && m === 'GET') return json(route, fx('job-workspace-annotated.json'), 200, { etag: '"x"' });
  if (p === '/api/v1/datasets') return json(route, { items: [dataset] });
  if (p === '/api/v1/models') return json(route, [model]);
  if (p === '/api/v1/catalog/tracking-models') return json(route, fx('tracking-models.json'));
  if (p === '/api/v1/catalog/training-models') return json(route, fx('training-models.json'));
  if (p.endsWith('/runs')) return json(route, { items: [] });
  if (p.endsWith('/logs')) return json(route, { items: [], hasOlder: false, source: 'live' });
  if (p.endsWith('/events') || p.endsWith('/job-updates')) return json(route, { code: 'http.503' }, 503);
  return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
});

const shots = [
  ['home', '/'],
  ['jobs', '/jobs'],
  ['datasets', '/datasets'],
  ['models', '/models'],
  ['settings', '/settings'],
  ['job-annotate', '/jobs/1001/annotate'],
];
for (const theme of ['light', 'dark']) {
  await page.emulateMedia({ colorScheme: theme });
  for (const [name, path] of shots) {
    await page.goto(`${APP}${path}`);
    await page.waitForLoadState('networkidle').catch(() => undefined);
    await page.waitForTimeout(600);
    await page.screenshot({ path: `e2e/out/screen-${name}${theme === 'dark' ? '-dark' : ''}.png` });
  }
}

// The New job dialog and the search palette, in light.
await page.emulateMedia({ colorScheme: 'light' });
await page.goto(`${APP}/jobs`);
await page.waitForLoadState('networkidle').catch(() => undefined);
await page.getByRole('button', { name: 'New job' }).click();
await page.waitForTimeout(500);
await page.screenshot({ path: 'e2e/out/screen-new-job.png' });
await page.keyboard.press('Escape');
await page.keyboard.press('Control+k');
await page.waitForTimeout(500);
await page.screenshot({ path: 'e2e/out/screen-search.png' });

// The notification panel.
await page.goto(`${APP}/`);
await page.waitForLoadState('networkidle').catch(() => undefined);
await page.getByRole('button', { name: 'Notifications' }).click();
await page.waitForTimeout(400);
await page.screenshot({ path: 'e2e/out/screen-activity.png' });

console.log('problems:', problems.length ? problems.slice(0, 5) : 'none');
await browser.close();
