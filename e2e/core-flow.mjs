// Real-browser check of the core flow's screens: Publish (blocked, then ready, then published as a dataset), the Datasets page,
// the dataset page (versions, what is in one, what was made from it), the options page and the live Compare runs option, the model page
// and the notification panel. The API is mocked from the app's own fixtures. Screenshots land in
// e2e/out/ for a look in both themes.
import { launch } from './browser.mjs';
import fs from 'node:fs';

const FIX = new URL('../src/test/fixtures/', import.meta.url);
const fx = (name) => JSON.parse(fs.readFileSync(new URL(name, FIX), 'utf8'));
const APP = process.env.APP ?? 'http://localhost:5173';

const state = {
  blocked: true,
  versions: [],
  publishes: [],
  notifications: [],
  pushed: null,
  reads: 0,
};

const version = (n, over = {}) => ({
  versionId: `dsv_${n}`, jobId: '1001', datasetId: 'ds_1', datasetName: 'clip', number: n, name: `v${n}`, notes: '', createdAt: '2026-11-18T10:00:00+00:00', source: 'draft',
  state: 'ready', error: null, frameCount: 90 * n, classCounts: { '0': 40 }, split: { train: 72 * n, val: 18 * n }, ...over,
});

const workspace = () => {
  const w = fx('job-workspace-annotated.json');
  w.video = { fileName: 'clip.webm', width: 640, height: 360, fps: 30, frameCount: 90 };
  w.media = { videoUrl: '/api/v1/jobs/1001/video' };
  const blockers = state.blocked ? [{ code: 'flagged_pending', message: '2 flagged frames need a decision.', step: 'review' }] : [];
  w.workflow = {
    steps: { annotate: 'done', track: 'done', review: state.blocked ? 'attention' : 'done', publish: state.blocked ? 'attention' : state.versions.length ? 'done' : 'available' },
    unlockedUpTo: 'publish', trackingOutOfDate: false, objectsTotal: 1, objectsTracked: 1, objectsToTrack: 0,
    flaggedPending: state.blocked ? 2 : 0, versions: state.versions.length, publishBlockers: blockers,
  };
  return w;
};

const dataset = () => ({
  datasetId: 'ds_1', name: 'clip', createdAt: '2026-11-18T10:00:00+00:00', updatedAt: '2026-11-18T10:00:00+00:00', sourceJobIds: ['1001'], sourceVideo: 'clip.webm', jobDeleted: false,
  versionCount: state.versions.length, newestVersion: state.versions[0] ?? null, frameCount: state.versions[0]?.frameCount ?? 0, classCounts: state.versions[0]?.classCounts ?? {}, outputsCount: 2,
});
const outputs = () => ({
  items: [
    { outputId: 'train-1', tool: 'train', kind: 'training', jobId: '1001', versionId: 'dsv_1', settings: { modelId: 'yolov8n', epochs: 50, imageSize: 640 }, state: 'COMPLETED', percent: 100, createdAt: '2026-11-19T10:00:00+00:00', endedAt: '2026-11-19T11:00:00+00:00', error: null, result: { modelRunId: 'train-1' } },
    { outputId: 'exp_1', tool: 'export', kind: 'export', jobId: '1001', versionId: 'dsv_1', settings: { format: 'coco', includeFrames: true }, state: 'COMPLETED', percent: 100, createdAt: '2026-11-19T12:00:00+00:00', endedAt: '2026-11-19T12:10:00+00:00', error: null, result: { downloadPath: '/x' } },
  ],
});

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
  if (p === '/api/v1/me/activity' && m === 'GET') {
    return json(route, { items: [{ runId: 'run1', jobId: '1001', kind: 'training', state: 'RUNNING', percent: 0, stage: 'training', queuePosition: null, finishedAt: null, error: null, ended: false, cancellable: true }] });
  }
  if (p === '/api/v1/me/notifications' && m === 'GET') return json(route, { items: state.notifications, unreadCount: state.notifications.filter((n) => !n.readAt).length, nextCursor: null });
  if (p === '/api/v1/me/notifications/read' && m === 'POST') { state.reads += 1; for (const n of state.notifications) n.readAt ??= new Date().toISOString(); return json(route, { unreadCount: 0 }); }
  if (p === '/api/v1/me/job-updates') {
    // The live stream: it carries one notification when the check asks for it, then closes (the app reconnects, as it would after a drop).
    const body = state.pushed ? `id: 1-0\ndata: ${JSON.stringify({ kind: 'notification', notification: state.pushed })}\n\n` : ': ok\n\n';
    return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'text/event-stream' }, body });
  }
  if (p === '/api/v1/jobs' && m === 'GET') return json(route, { items: [], total: 0, nextCursor: null });
  if (p === '/api/v1/jobs/1001' && m === 'GET') return json(route, workspace(), 200, { etag: '"x"' });
  if (p === '/api/v1/jobs/1001/publish-check') return json(route, { ready: !state.blocked, blockers: state.blocked ? [{ code: 'flagged_pending', message: '2 flagged frames need a decision.', step: 'review' }] : [] });
  if (p === '/api/v1/jobs/1001/versions' && m === 'GET') return json(route, { items: state.versions, draftChangedSince: state.versions.length === 0 });
  if (p === '/api/v1/jobs/1001/versions' && m === 'POST') {
    const body = route.request().postDataJSON();
    state.publishes.push(body);
    state.versions = [version(state.versions.length + 1, { name: body.name }), ...state.versions];
    return json(route, state.versions[0], 202);
  }
  if (p === '/api/v1/datasets' && m === 'GET') return json(route, { items: state.versions.length ? [dataset()] : [] });
  if (p === '/api/v1/datasets/ds_1' && m === 'GET') return json(route, dataset());
  if (p === '/api/v1/datasets/ds_1/versions' && m === 'GET') return json(route, { items: state.versions });
  if (p === '/api/v1/datasets/ds_1/versions/dsv_1' && m === 'GET') return json(route, state.versions[0] ?? version(1));
  if (p === '/api/v1/datasets/ds_1/versions/dsv_1/outputs') return json(route, outputs());
  if (p === '/api/v1/models' && m === 'GET') return json(route, [{ runId: 'train-1', jobId: '1001', datasetId: 'ds_1', datasetName: 'clip', versionId: 'dsv_1', versionName: 'first cut', versionNumber: 1, modelId: 'yolov8n', startedAt: '2026-11-19T10:00:00+00:00', finishedAt: '2026-11-19T11:00:00+00:00', finalMetrics: { map50: 0.71 } }]);
  if (p === '/api/v1/models/train-1') return json(route, { runId: 'train-1', jobId: '1001', datasetId: 'ds_1', datasetName: 'clip', versionId: 'dsv_1', versionName: 'first cut', versionNumber: 1, modelId: 'yolov8n', status: 'COMPLETED', settings: { modelId: 'yolov8n', epochs: 50, batchSize: 16, imageSize: 640 }, startedAt: '2026-11-19T10:00:00+00:00', finishedAt: '2026-11-19T11:00:00+00:00', finalMetrics: { map50: 0.71 }, hasWeights: true });
  if (p === '/api/v1/training-runs/train-1') return json(route, { runId: 'train-1', status: 'COMPLETED', metrics: { epochs: Array.from({ length: 10 }, (_, i) => ({ epoch: i + 1, boxLoss: 1.2 - i * 0.08, map5095: 0.1 + i * 0.07 })) } });
  if (p === '/api/v1/catalog/training-models') return json(route, fx('training-models.json'));
  if (p === '/api/v1/jobs/1001/runs') return json(route, { items: [] });
  if (p === '/api/v1/runs' && m === 'GET') return json(route, { items: [], nextCursor: null });
  if (p.endsWith('/logs')) return json(route, { items: [], hasOlder: false, source: 'live' });
  if (p.endsWith('/events') || p.endsWith('/job-updates')) return json(route, { code: 'http.503' }, 503);
  return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
});

const fail = [];
const check = (ok, what) => { console.log(ok ? 'PASS' : 'FAIL', what); if (!ok) fail.push(what); };
const noScroll = async (what) => check(!(await page.evaluate(() => { const s = document.querySelector('.view-slot'); return s ? s.scrollHeight > s.clientHeight + 1 : false; })), 'no scrollbar on ' + what);

// A. Publish is blocked: the dialog on Review says why and links to the step that fixes it; the button waits.
await page.goto(`${APP}/jobs/1001/review?filter=all`);
const publishButton = page.getByRole('button', { name: /^Publish/ });
await publishButton.waitFor({ timeout: 15000 });
check((await page.getByRole('navigation', { name: 'Workflow steps' }).getByRole('button').count()) === 3, 'the job has three steps: Publish is a dialog on Review');
await publishButton.click();
const dialog = page.getByRole('dialog');
await dialog.getByRole('heading', { name: 'Publish a version' }).waitFor({ timeout: 8000 });
await dialog.getByText('2 flagged frames need a decision.').first().waitFor({ timeout: 8000 });
check(await dialog.getByRole('button', { name: 'Publish', exact: true }).isDisabled(), 'while frames are flagged, Publish is not available');
check((await dialog.getByRole('link', { name: 'Review' }).count()) >= 1, 'the checklist links to the Review step');
await page.screenshot({ path: 'e2e/out/publish-blocked.png' });
await page.keyboard.press('Escape');

// B. Ready: publishing sends the dataset name, the version name and the split; the dialog says what it was published as.
state.blocked = false;
await page.goto(`${APP}/jobs/1001/publish`);
await page.waitForURL('**/jobs/1001/review?publish=true', { timeout: 8000 });
const ready = page.getByRole('dialog');
await ready.getByText('Everything is ready to publish.').waitFor({ timeout: 8000 });
await ready.getByLabel('Dataset name').fill('clip');
await ready.getByLabel('Name', { exact: true }).fill('first cut');
await ready.getByRole('button', { name: 'Publish', exact: true }).click();
await page.getByText(/in the background/).first().waitFor({ timeout: 8000 });
check((await page.getByRole('dialog').count()) === 0, 'the dialog lets go once the publish is accepted');
check(state.publishes.length === 1 && state.publishes[0].name === 'first cut' && state.publishes[0].target.newDataset === 'clip' && state.publishes[0].split.val === 0.2, 'publishing sent the dataset name, the version name and a 20% validation share');
await page.screenshot({ path: 'e2e/out/publish-published.png' });

// C. Datasets, then the dataset page: the version, what is in it, and what was made from it.
await page.goto(`${APP}/datasets/ds_1?version=dsv_1&tab=overview`);
await page.getByRole('list', { name: 'Contents of first cut' }).waitFor({ timeout: 8000 });
check((await page.getByRole('list', { name: 'Class balance' }).count()) === 1, 'the dataset page shows the class balance');
const made = page.getByRole('region', { name: 'Made from clip' });
await made.getByRole('table').waitFor({ timeout: 8000 });
check((await made.getByRole('row').count()) === 3, 'the dataset lists the two things made from it');
check((await page.getByRole('link', { name: 'Run again' }).count()) === 2, 'each output has Run again');
check((await page.getByLabel('Where it came from').getByRole('link', { name: 'fix them in the job' }).count()) === 1, 'it links back to the job to fix labels');
check((await page.getByRole('link', { name: /^Train a model on/ }).count()) === 1 && (await page.getByRole('link', { name: /^Export on/ }).count()) === 1, 'the cards offer Train a model and Export on the version');
check((await page.getByRole('list', { name: 'Try and measure' }).getByRole('listitem').count()) === 2, 'two more options are shown as coming soon');
check((await page.getByRole('combobox', { name: 'Version' }).count()) === 0, 'there is no version list: the Versions card picks the version');
await page.screenshot({ path: 'e2e/out/dataset-page.png', fullPage: true });
await page.goto(`${APP}/datasets/ds_1/dsv_1/experiment`);
await page.waitForFunction(() => location.pathname === '/runs', null, { timeout: 8000 });
const runsUrl = new URL(page.url());
check(runsUrl.searchParams.get('kind') === 'training' && runsUrl.searchParams.get('status') === 'finished' && runsUrl.searchParams.get('dataset') === 'ds_1', 'the old experiment address lands on the finished training runs (' + runsUrl.search + ')');
await page.getByRole('heading', { name: 'Runs' }).waitFor({ timeout: 8000 });
check((await page.getByRole('button', { name: 'Start' }).count()) === 0, 'the Compare runs option is live, not a preview');
await page.screenshot({ path: 'e2e/out/option-preview.png' });
await page.goto(`${APP}/datasets/ds_1/dsv_1/train`);
await page.waitForSelector('.train-layout', { timeout: 15000 });
check((await page.getByRole('navigation', { name: 'You are here' }).innerText()).replace(/\s+/g, ' ').includes('Datasets › clip › first cut › Train a model'), 'an option page shows where it sits: Datasets › clip › first cut › Train a model');
await page.screenshot({ path: 'e2e/out/train-option.png' });
await page.goto(`${APP}/datasets/ds_1/dsv_1/export`);
await page.waitForTimeout(1200);
await page.screenshot({ path: 'e2e/out/export-option.png' });

// The Datasets and Models pages open the dataset and the model.
await page.goto(`${APP}/datasets`);
await page.getByRole('link', { name: 'clip', exact: true }).first().waitFor({ timeout: 8000 });
await page.screenshot({ path: 'e2e/out/datasets-list.png' });
await page.goto(`${APP}/models/train-1`);
await page.getByRole('region', { name: 'Trained on' }).waitFor({ timeout: 8000 });
check((await page.getByRole('link', { name: /clip first cut/ }).count()) >= 1, 'the model page links to the dataset version it was trained on');
await page.screenshot({ path: 'e2e/out/model-page.png' });

// The old addresses lead to the job's dataset.
await page.goto(`${APP}/jobs/1001/train`);
await page.waitForURL('**/datasets/ds_1', { timeout: 8000 });
check(true, 'the old /jobs/1001/train address lands on the dataset');

// D. The notification panel: what happened, unread first, no progress; a new one arrives on the stream with no request for it.
const day = (ago) => new Date(Date.now() - ago).toISOString();
// For what must be listed under Today: just after midnight, "an hour ago" is yesterday, so it stops at the start of the day.
const today = (ago) => new Date(Math.max(Date.now() - ago, new Date().setHours(0, 0, 0, 0))).toISOString();
state.notifications = [
  { id: 'n1', type: 'publish.completed', level: 'success', title: 'clip first cut is published', body: '', createdAt: today(600000), readAt: null, source: { jobId: '1001', datasetId: 'ds_1', versionId: 'dsv_1' } },
  { id: 'n2', type: 'training.failed', level: 'error', title: 'Training failed: clip', body: 'Out of memory.', createdAt: today(3600000), readAt: null, source: { jobId: '1001', datasetId: 'ds_1', versionId: 'dsv_1' } },
  { id: 'n3', type: 'export.completed', level: 'success', title: 'Export finished: clip', body: '', createdAt: day(172800000), readAt: day(86400000), source: { jobId: '1001', runId: 'e1' } },
];
await page.goto(`${APP}/datasets/ds_1`);
const trigger = page.getByRole('button', { name: /^Notifications/ });
await trigger.waitFor({ timeout: 8000 });
await trigger.locator('.notification-count').waitFor({ timeout: 8000 });
check((await trigger.locator('.notification-count').innerText()) === '2', 'the bell shows how many are unread');
await trigger.click();
const panel = page.getByRole('region', { name: 'Your notifications' });
await panel.waitFor();
check((await panel.getByRole('region', { name: 'Today' }).count()) === 1 && (await panel.getByRole('region', { name: 'Earlier' }).count()) === 1, 'the panel groups them Today and Earlier');
check((await panel.getByText('Out of memory.').count()) === 1, 'a failed one says why');
check((await panel.getByRole('progressbar').count()) === 0, 'there is no progress in the panel');
check((await trigger.locator('.notification-count').count()) === 1, 'opening the panel does not mark everything read');
await page.screenshot({ path: 'e2e/out/activity.png' });
await panel.getByRole('button', { name: 'Mark all as read' }).click();
await page.waitForFunction(() => !document.querySelector('.notification-count'), null, { timeout: 5000 });
check(state.reads === 1, 'Mark all as read tells the server once and clears the count');
await page.keyboard.press('Escape');
state.pushed = { id: 'n9', type: 'publish.completed', level: 'success', title: 'clip v2 is published', body: '', createdAt: day(1000), readAt: null, source: { jobId: '1001', datasetId: 'ds_1', versionId: 'dsv_2' } };
state.notifications.unshift(state.pushed); // the server stores it too: a reconnect reads it back
await trigger.locator('.notification-count').waitFor({ timeout: 8000 });
check((await trigger.locator('.notification-count').innerText()) === '1', 'a notification pushed on the stream raises the count');
await page.getByText('clip v2 is published').first().waitFor({ timeout: 4000 });
check(true, 'and shows a message, without the panel being open');

// E. The same screens in the dark theme (a look at the screenshots; here only that nothing breaks).
await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
await page.waitForTimeout(300);
await page.screenshot({ path: 'e2e/out/activity-dark.png' });
await page.goto(`${APP}/datasets/ds_1?tab=overview`);
await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
await page.getByRole('list', { name: 'Contents of first cut' }).waitFor({ timeout: 8000 });
await page.screenshot({ path: 'e2e/out/dataset-page-dark.png' });

console.log('problems:', problems.length ? problems.slice(0, 5) : 'none');
await browser.close();
process.exit(fail.length ? 1 : 0);
