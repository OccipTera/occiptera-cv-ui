// Screenshots of Home for the design review (#782): the stage strip, Continue working, the latest datasets and models,
// in light and dark at 1440 and 1280, narrow at 390, and an empty account. The API is mocked in this file, so nothing
// needs signing in. Files land in e2e/out/home-*.png.
import { launch } from './browser.mjs';

const APP = process.env.APP ?? 'http://localhost:5173';

const json = (route, body, status = 200, headers = {}) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });

const daysAgo = (n) => new Date(Date.now() - n * 86_400_000).toISOString();

/** The job cards of the mock: one per step the API can send, and one with no step at all. No thumbnails: the app's own placeholder stands in. */
const jobCards = [
  { jobId: '1001', name: 'traffic', status: 'COMPLETED', draft: false, objectsCount: 12, step: 'needs_boxes', flaggedPending: 0, videoFile: 'traffic.mp4', thumbnailUrl: null, createdAt: daysAgo(6), lastAccessedAt: daysAgo(6) },
  { jobId: '1002', name: '24541-343454486', status: 'TRACKING', draft: false, objectsCount: 4, step: 'tracking', flaggedPending: 0, videoFile: 'beach.mp4', thumbnailUrl: null, live: { percent: 42, stage: 'tracking', status: 'TRACKING', currentFrame: 176, totalFrames: 419 }, createdAt: daysAgo(12), lastAccessedAt: daysAgo(1) },
  { jobId: '1003', name: 'The Witcher 3 2026.09.30', status: 'COMPLETED', draft: false, objectsCount: 0, step: 'to_review', flaggedPending: 3, videoFile: 'witcher.mp4', thumbnailUrl: null, createdAt: daysAgo(23), lastAccessedAt: daysAgo(2) },
  { jobId: '1004', name: 'GAT Sky Lift', status: 'COMPLETED', draft: false, objectsCount: 2, step: 'published', flaggedPending: 0, videoFile: 'skylift.mp4', thumbnailUrl: null, published: { changedSince: false, datasetId: 'ds_2', datasetName: 'GAT Sky Lift', versionId: 'dsv_4', versionName: 'v1', versionNumber: 1 }, createdAt: daysAgo(30), lastAccessedAt: daysAgo(4) },
  { jobId: '1005', name: 'acceptance-583-publish', status: 'COMPLETED', draft: false, objectsCount: 6, step: null, flaggedPending: 0, videoFile: 'acceptance.mp4', thumbnailUrl: null, createdAt: daysAgo(9), lastAccessedAt: daysAgo(9) },
];

const datasets = [
  {
    datasetId: 'ds_1', name: 'witchter_failed_data', createdAt: daysAgo(20), updatedAt: daysAgo(5), sourceJobIds: ['1003'], sourceVideo: 'witcher.mp4', jobDeleted: false, jobName: 'The Witcher 3 2026.09.30',
    versionCount: 1, frameCount: 492, classCounts: { car: 400, person: 92 }, classColors: { car: '#ef4444', person: '#22c55e' }, outputsCount: 1, sizeBytes: 1572864,
    newestVersion: { versionId: 'dsv_1', jobId: '1003', datasetId: 'ds_1', number: 1, name: 'v1', notes: '', createdAt: daysAgo(5), source: 'draft', state: 'ready', error: null, frameCount: 492, classCounts: { car: 400, person: 92 }, split: { train: 400, val: 92 }, sizeBytes: 1572864 },
  },
  {
    datasetId: 'ds_2', name: 'acceptance-583-publish', createdAt: daysAgo(21), updatedAt: daysAgo(6), sourceJobIds: ['1005'], sourceVideo: 'acceptance.mp4', jobDeleted: false, jobName: 'acceptance-583-publish',
    versionCount: 1, frameCount: 419, classCounts: { car: 250, person: 120, bus: 25, dog: 24 }, classColors: { car: '#ef4444', person: '#22c55e' }, outputsCount: 1, sizeBytes: 2097152,
    newestVersion: { versionId: 'dsv_2', jobId: '1005', datasetId: 'ds_2', number: 1, name: 'v1', notes: '', createdAt: daysAgo(6), source: 'draft', state: 'ready', error: null, frameCount: 419, classCounts: { car: 250, person: 120, bus: 25, dog: 24 }, split: { train: 350, val: 69 }, sizeBytes: 2097152 },
  },
];

const models = [
  { runId: 'train-1', jobId: '1001', datasetId: 'ds_1', datasetName: 'witchter_failed_data', versionId: 'dsv_1', versionName: 'v1', versionNumber: 1, modelId: 'yolo26n', family: 'yolo', status: 'COMPLETED', hasWeights: true, startedAt: daysAgo(5), finishedAt: daysAgo(4), finalMetrics: { map50: 0.89 }, sizeBytes: 5_452_595 },
  { runId: 'train-2', jobId: '1005', datasetId: 'ds_2', datasetName: 'acceptance-583-publish', versionId: 'dsv_2', versionName: 'v1', versionNumber: 1, modelId: 'timm-efficientnet-b0', family: 'timm', status: 'COMPLETED', hasWeights: true, startedAt: daysAgo(5), finishedAt: daysAgo(4), finalMetrics: { val_top1_accuracy: 0.99 }, sizeBytes: 16_252_928 },
  { runId: 'train-3', jobId: '1003', datasetId: 'ds_1', datasetName: 'witchter_failed_data', versionId: 'dsv_1', versionName: 'v1', versionNumber: 1, modelId: 'rfdetr-seg-small', family: 'rfdetr', status: 'COMPLETED', hasWeights: true, startedAt: daysAgo(6), finishedAt: daysAgo(4), finalMetrics: { map50: 0.33 }, sizeBytes: 133_795_226 },
];

const notes = [
  { id: 'n1', type: 'publish.completed', level: 'success', title: 'Street cars v1 is published', body: '', createdAt: daysAgo(1), readAt: null, source: { jobId: '1001', datasetId: 'ds_1', versionId: 'dsv_0' } },
  { id: 'n2', type: 'quality.failed', level: 'error', title: 'Quality check failed: harbour-boats', body: 'Out of memory.', createdAt: daysAgo(2), readAt: null, source: { jobId: '1002' } },
];

const activity = [
  { runId: 'r1', jobId: '1002', jobName: '24541-343454486', kind: 'tracking', state: 'RUNNING', percent: 42, ended: false, cancellable: true },
];

/** The mocked API: everything Home and the frame ask for, and nothing that fails, so the console stays clean. */
function mockHome(page, { jobs = jobCards, datasets: ds = datasets, models: ms = models } = {}) {
  return page.route('http://api.test/**', async (route) => {
    const url = new URL(route.request().url());
    const p = url.pathname;
    const m = route.request().method();
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (p === '/api/v1/auth/config') return json(route, { mode: 'disabled' });
    if (p === '/api/v1/me') return json(route, { userId: 1, displayName: 'Test User', status: 'active' });
    if (p === '/api/v1/me/preferences') return json(route, {});
    if (p === '/health/ready') return json(route, { status: 'ready' });
    if (p === '/api/v1/me/notifications') return json(route, { items: notes, unreadCount: notes.filter((n) => !n.readAt).length, nextCursor: null });
    if (p === '/api/v1/me/activity') return json(route, { items: activity });
    if (p === '/api/v1/me/job-updates') return route.fulfill({ status: 200, contentType: 'text/event-stream', headers: { 'access-control-allow-origin': '*' }, body: '' });
    if (p === '/api/v1/jobs' && m === 'GET') return json(route, { items: jobs, total: jobs.length, nextCursor: null, stats: { jobs: jobs.length, objectsLabeled: jobs.reduce((sum, card) => sum + card.objectsCount, 0), framesReviewed: 0 } });
    if (p === '/api/v1/datasets') return json(route, { items: ds });
    if (p === '/api/v1/models') return json(route, ms);
    if (p === '/api/v1/compute/machines') return json(route, { items: [] });
    return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
  });
}

const browser = await launch();
const problems = [];

async function shoot(name, { width, height, theme, empty = false }) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  page.on('console', (m) => m.type() === 'error' && problems.push('console: ' + m.text()));
  await page.addInitScript(() => localStorage.setItem('onboarding_done', '1'));
  await page.route('**/config.json', (r) => json(r, { apiBaseUrl: 'http://api.test' }));
  await mockHome(page, empty ? { jobs: [], datasets: [], models: [] } : {});
  await page.emulateMedia({ colorScheme: theme });
  await page.goto(`${APP}/`);
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(600);
  await page.screenshot({ path: `e2e/out/${name}.png` });
  await page.close();
}

for (const theme of ['light', 'dark']) {
  await shoot(`home-${theme}`, { width: 1440, height: 1130, theme });
  await shoot(`home-1280-${theme}`, { width: 1280, height: 900, theme });
  await shoot(`home-narrow-${theme}`, { width: 390, height: 844, theme });
}
await shoot('home-empty-light', { width: 1440, height: 1130, theme: 'light', empty: true });

console.log('problems:', problems.length ? problems.slice(0, 5) : 'none');
await browser.close();
process.exit(problems.length ? 1 : 0);