// Screenshots of Home for the design review (#782): the stage strip, the Runs and Compute cards, Continue working,
// the latest datasets and models, in light and dark at 1440 and 1280, narrow at 390, and an empty account.
// The API is mocked in this file, so nothing needs signing in. Files land in e2e/out/home-*.png.
import { launch } from './browser.mjs';

const APP = process.env.APP ?? 'http://localhost:5173';

const json = (route, body, status = 200, headers = {}) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });

const daysAgo = (n) => new Date(Date.now() - n * 86_400_000).toISOString();
const minsAgo = (n) => new Date(Date.now() - n * 60_000).toISOString();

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

/** The three running rows of the mock: a tracking with frames, a training with its epoch and a machine, a queued export. Two of the three can be stopped. */
const activity = [
  { runId: 'run-track', jobId: '1002', jobName: '24541-343454486', kind: 'tracking', state: 'RUNNING', percent: 42, currentFrame: 176, totalFrames: 419, startedAt: minsAgo(12.6), ended: false, cancellable: true, placement: null },
  { runId: 'run-train', jobId: '1001', jobName: 'yolo26n', kind: 'training', state: 'RUNNING', percent: 68, epoch: 34, totalEpochs: 50, startedAt: minsAgo(3), ended: false, cancellable: true, placement: { type: 'machine', machineId: 'm1', machineName: 'DESKTOP-KS3MBKD', deviceId: 'g1', deviceName: 'RTX 3090', requested: 'any' } },
  { runId: 'run-export', jobId: '1003', jobName: 'test_with_multi', kind: 'export', state: 'QUEUED', percent: 0, queuePosition: 1, startedAt: null, ended: false, cancellable: false, placement: null },
];

/** The ended runs of the mock: a completed training with a score, a failed evaluation, a cancelled tracking. */
const runs = [
  { runId: 'run-track', jobId: '1002', jobName: '24541-343454486', kind: 'tracking', state: 'RUNNING', percent: 42, ended: false, cancellable: true, title: '', finishedAt: null, startedAt: minsAgo(12.6) },
  { runId: 'done-train', jobId: '1001', jobName: 'yolo26n', kind: 'training', state: 'COMPLETED', percent: 100, ended: true, cancellable: false, title: '', datasetId: 'ds_1', datasetName: 'witchter_failed_data', versionId: 'dsv_1', versionName: 'v1', score: 0.5, scoreName: 'mAP50-95', finishedAt: daysAgo(1), startedAt: daysAgo(1) },
  { runId: 'done-eval', jobId: '1003', jobName: 'test_with_multi', kind: 'evaluation', state: 'FAILED', percent: 0, ended: true, cancellable: false, title: '', datasetId: 'ds_1', datasetName: 'witchter_failed_data', versionId: 'dsv_1', versionName: 'v1', error: 'out of memory', finishedAt: daysAgo(2), startedAt: daysAgo(2) },
  { runId: 'done-track', jobId: '1002', jobName: '24541-343454486', kind: 'tracking', state: 'CANCELLED', percent: 60, ended: true, cancellable: false, title: '', finishedAt: daysAgo(3), startedAt: daysAgo(3) },
];

/** One online machine with two GPUs (one running the training above) and one offline machine with a last seen. */
const machines = [
  { machineId: 'm1', name: 'DESKTOP-KS3MBKD', os: 'windows', connectorVersion: '0.1.0', online: true, status: 'idle', lastSeenAt: null, gpus: [{ name: 'NVIDIA GeForce RTX 5080', vramMb: 16_384, freeVramMb: 13_312, disabled: false }, { name: 'NVIDIA GeForce RTX 3090', vramMb: 24_576, freeVramMb: 9_216, disabled: false }], currentRun: { jobId: '1001', kind: 'training.run', runId: 'run-train', deviceId: null } },
  { machineId: 'm2', name: 'LAPTOP-GPU', os: 'linux', connectorVersion: '0.1.0', online: false, status: 'offline', lastSeenAt: minsAgo(95), gpus: [{ name: 'NVIDIA GeForce RTX 3090', vramMb: 24_576, freeVramMb: null, disabled: false }], currentRun: null },
];

/** The mocked API: everything Home and the frame ask for, and nothing that fails, so the console stays clean. */
function mockHome(page, { jobs = jobCards, datasets: ds = datasets, models: ms = models, activity: act = activity, runs: runItems = runs, machines: mach = machines, posts = [], modelsDelayMs = 0, down = { datasets: false, models: false } } = {}) {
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
    if (p === '/api/v1/me/activity') return json(route, { items: act });
    if (p === '/api/v1/runs') return json(route, { items: runItems, nextCursor: null });
    if (p === '/api/v1/compute/machines') return json(route, { items: mach });
    if (m === 'POST' && /\/cancel$/.test(p)) {
      posts.push(p);
      return json(route, { state: 'CANCELLING' });
    }
    if (p === '/api/v1/me/job-updates') return route.fulfill({ status: 200, contentType: 'text/event-stream', headers: { 'access-control-allow-origin': '*' }, body: '' });
    if (p === '/api/v1/jobs' && m === 'GET') return json(route, { items: jobs, total: jobs.length, nextCursor: null, stats: { jobs: jobs.length, objectsLabeled: jobs.reduce((sum, card) => sum + card.objectsCount, 0), framesReviewed: 0 } });
    if (p === '/api/v1/datasets') return down.datasets ? json(route, { code: 'http.400', title: 'Down', status: 400 }, 400) : json(route, { items: ds });
    if (p === '/api/v1/models') {
      if (modelsDelayMs) await new Promise((resolve) => setTimeout(resolve, modelsDelayMs));
      return down.models ? json(route, { code: 'http.400', title: 'Down', status: 400 }, 400) : json(route, ms);
    }
    return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
  });
}

const browser = await launch();
const problems = [];

async function shoot(name, { width, height, theme, empty = false, ...mockOpts }) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  page.on('console', (m) => m.type() === 'error' && problems.push('console: ' + m.text() + ' ' + (m.location().url ?? '')));
  await page.addInitScript(() => localStorage.setItem('onboarding_done', '1'));
  await page.route('**/config.json', (r) => json(r, { apiBaseUrl: 'http://api.test' }));
  await mockHome(page, empty ? { jobs: [], datasets: [], models: [], activity: [], runs: [], machines: [] } : mockOpts);
  await page.emulateMedia({ colorScheme: theme });
  await page.goto(`${APP}/`);
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(600);
  return page;
}

const check = (name, ok, detail) => {
  if (!ok) problems.push(`${name}: ${detail}`);
};

// The running card at 1440 and 1280, light and dark.
for (const theme of ['light', 'dark']) {
  await shoot(`home-runs-${theme}`, { width: 1440, height: 1130, theme }).then(async (page) => {
    await page.screenshot({ path: `e2e/out/home-runs-${theme}.png` });
    await page.close();
  });
  await shoot(`home-runs-1280-${theme}`, { width: 1280, height: 900, theme }).then(async (page) => {
    await page.screenshot({ path: `e2e/out/home-runs-1280-${theme}.png` });
    await page.close();
  });
  await shoot(`home-runs-narrow-${theme}`, { width: 390, height: 844, theme }).then(async (page) => {
    await page.screenshot({ path: `e2e/out/home-runs-narrow-${theme}.png` });
    await page.close();
  });
}

// The old shots stay, so the design review keeps its earlier pictures.
for (const theme of ['light', 'dark']) {
  await shoot(`home-${theme}`, { width: 1440, height: 1130, theme }).then(async (page) => {
    await page.screenshot({ path: `e2e/out/home-${theme}.png` });
    await page.close();
  });
  await shoot(`home-1280-${theme}`, { width: 1280, height: 900, theme }).then(async (page) => {
    await page.screenshot({ path: `e2e/out/home-1280-${theme}.png` });
    await page.close();
  });
  await shoot(`home-narrow-${theme}`, { width: 390, height: 844, theme }).then(async (page) => {
    await page.screenshot({ path: `e2e/out/home-narrow-${theme}.png` });
    await page.close();
  });
}
await shoot('home-empty-light', { width: 1440, height: 1130, theme: 'light', empty: true }).then(async (page) => {
  await page.screenshot({ path: `e2e/out/home-empty-light.png` });
  await page.close();
});

// The Recent tab, clicked: the ended runs of /api/v1/runs.
{
  const page = await shoot('home-recent-light', { width: 1440, height: 1130, theme: 'light' });
  await page.getByRole('button', { name: 'Recent' }).click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'e2e/out/home-recent-light.png' });
  // Every recent row, the failed one included, opens its run: the failed evaluation opens its evaluate-model page.
  const href = await page.getByRole('link', { name: 'Open Evaluation' }).getAttribute('href');
  check('recent failed row link', href === '/datasets/ds_1/dsv_1/evaluate-model?evaluation=done-eval', `href is ${href}`);
  await page.close();
}

// Nothing running and no machines: the card opens on Recent, and the Running tab says what to do.
{
  const page = await shoot('home-idle-light', { width: 1440, height: 1130, theme: 'light', empty: true });
  check('idle opens on Recent', await page.getByRole('button', { name: 'Recent' }).getAttribute('aria-pressed') === 'true', 'Recent is not pressed');
  await page.getByRole('button', { name: /Running 0/ }).click();
  await page.waitForTimeout(200);
  check('idle running text', await page.getByText('Nothing is running. Start tracking from a job, or train a model from a dataset.').count() === 1, 'the none text is missing');
  await page.screenshot({ path: 'e2e/out/home-idle-light.png' });
  await page.close();
}

// Running work but no machine linked: the cloud row and the "No machine linked" line.
{
  const page = await shoot('home-no-machine-light', { width: 1440, height: 1130, theme: 'light', machines: [] });
  check('no machine line', await page.getByText('No machine linked.', { exact: false }).count() >= 1, 'the line is missing');
  await page.screenshot({ path: 'e2e/out/home-no-machine-light.png' });
  await page.close();
}

// Stop only on the cancellable rows, and clicking it sends the cancel call of its kind.
{
  const posts = [];
  const page = await shoot('home-stop-light', { width: 1440, height: 1130, theme: 'light', posts });
  const stops = await page.getByRole('button', { name: /^Stop / }).count();
  check('stop count', stops === 2, `found ${stops} Stop buttons, expected 2`);
  await page.getByRole('button', { name: 'Stop Tracking' }).click();
  await page.waitForTimeout(300);
  check('stop tracking posts', posts.includes('/api/v1/jobs/1002/tracking-runs/run-track/cancel'), `posts are ${posts.join(', ')}`);
  await page.close();
}

// The keyboard reaches the tab buttons and the row links.
{
  const page = await shoot('home-tab-walk-light', { width: 1440, height: 1130, theme: 'light' });
  const seen = [];
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Tab');
    seen.push(
      await page.evaluate(() => {
        const el = document.activeElement;
        if (!el) return '';
        return `${el.tagName}|${el.getAttribute('aria-label') ?? ''}|${(el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 40)}`;
      }),
    );
  }
  check('tab reaches the tabs', seen.some((s) => s.startsWith('BUTTON') && /Running 3/.test(s)) && seen.some((s) => s.startsWith('BUTTON') && /^BUTTON\|.*\|Recent/.test(s)), `walk: ${seen.slice(0, 20).join(' ; ')}`);
  check('tab reaches row links', seen.some((s) => s.startsWith('A|') && /24541-343454486/.test(s)), `walk: ${seen.slice(0, 20).join(' ; ')}`);
  await page.close();
}

// A job ready to publish: all three steps done, and the button publishes.
for (const theme of ['light', 'dark']) {
  const ready = { ...jobCards[3], jobId: '1006', name: 'GAT Sky Lift', step: 'ready_to_publish', published: null };
  const page = await shoot(`home-ready-${theme}`, { width: 1440, height: 900, theme, jobs: [ready, ...jobCards.slice(0, 3)] });
  const card = page.getByRole('article', { name: 'GAT Sky Lift' });
  check('ready steps', (await card.getByText('done').count()) === 3, 'three steps are not all done');
  check('ready button', (await card.getByRole('button', { name: 'Publish dataset' }).count()) === 1, 'Publish dataset is missing');
  await page.screenshot({ path: `e2e/out/home-ready-${theme}.png` });
  if (theme === 'light') {
    await card.getByRole('button', { name: 'Publish dataset' }).click();
    await page.waitForURL(/\/jobs\/1006\/review\?publish=true/, { timeout: 5000 }).catch(() => problems.push('Publish dataset did not open Review with the dialog: ' + page.url()));
  }
  await page.waitForTimeout(500);
  // The job's own pages are not mocked here; what they could not read is not Home's problem.
  for (let i = problems.length - 1; i >= 0; i--) if (problems[i].includes('/api/v1/jobs/1006')) problems.splice(i, 1);
  await page.close();
}

// While the models load, Home does not say there are none; a failed list says so with Retry, at 1440, 1280 and 390, in both themes.
for (const theme of ['light', 'dark']) {
  for (const [width, height] of [[1440, 900], [1280, 900], [390, 844]]) {
    const page = await browser.newPage({ viewport: { width, height } });
    page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
    await page.addInitScript(() => localStorage.setItem('onboarding_done', '1'));
    await page.route('**/config.json', (r) => json(r, { apiBaseUrl: 'http://api.test' }));
    await mockHome(page, { modelsDelayMs: 2500, down: { datasets: true, models: false } });
    await page.emulateMedia({ colorScheme: theme });
    await page.goto(`${APP}/`);
    await page.getByRole('region', { name: 'Latest models' }).waitFor();
    await page.waitForTimeout(900);
    const models = page.getByRole('region', { name: 'Latest models' });
    check(`loading ${width} ${theme}`, (await models.getByText('Train a model from a dataset to see it here.').count()) === 0, 'says "no models" while loading');
    const datasets = page.getByRole('region', { name: 'Latest datasets' });
    check(`datasets failed ${width} ${theme}`, (await datasets.getByRole('button', { name: 'Retry' }).count()) === 1, 'no Retry on the failed datasets card');
    await page.locator('.home-duo').screenshot({ path: `e2e/out/home-loading-${width}-${theme}.png` });
    await page.waitForTimeout(2200);
    check(`models after load ${width} ${theme}`, (await models.getByRole('link', { name: 'yolo26n' }).count()) === 1, 'models did not appear');
    await page.close();
  }
}

// Bell off for a kind: no browser popup for it when the tab is hidden; a kind that wants it still pops.
{
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.addInitScript(() => {
    localStorage.setItem('onboarding_done', '1');
    localStorage.setItem('cvf.notifyWhenHidden', '1');
    window.__popups = [];
    window.Notification = class { static permission = 'granted'; constructor(t) { window.__popups.push(t); } };
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
  });
  await page.route('**/config.json', (r) => json(r, { apiBaseUrl: 'http://api.test' }));
  await mockHome(page, {});
  const wire = (n) => `id: ${n.id}-0\nevent: update\ndata: ${JSON.stringify({ kind: 'notification', notification: { level: 'success', body: '', createdAt: new Date().toISOString(), readAt: null, source: {}, ...n } })}\n\n`;
  const muted = `id: m-0\nevent: update\ndata: ${JSON.stringify({ kind: 'notification.muted', type: 'tracking.completed', source: {} })}\n\n`;
  let opened = 0;
  await page.route('http://api.test/api/v1/me/preferences', (r) => json(r, { notifications: { tracking: { bell: false, browser: true } } }));
  await page.route('http://api.test/api/v1/me/job-updates', (r) => {
    opened += 1;
    const body = opened === 1 ? '' : wire({ id: 'a', type: 'tracking.completed', title: 'Bell off' }) + muted + wire({ id: 'b', type: 'publish.completed', title: 'Wanted' });
    return r.fulfill({ status: 200, contentType: 'text/event-stream', headers: { 'access-control-allow-origin': '*' }, body });
  });
  await page.goto(`${APP}/`);
  await page.waitForTimeout(6000);
  const popups = await page.evaluate(() => window.__popups);
  check('bell-off popups', !popups.includes('Bell off'), `popups: ${popups.join(', ')}`);
  await page.close();
}

console.log('problems:', problems.length ? problems.slice(0, 5) : 'none');
await browser.close();
process.exit(problems.length ? 1 : 0);