// Screenshots and checks of the Train tool page (#845): /tools/train in its five states - the dataset
// chooser, the open dataset with its earlier runs and the settings panel, the open base model list, the
// banner while a run trains on the version, and the panel after "Use settings" - in light and dark at
// 1440x900, light at 1280x800 and 390x844. The API is mocked in this file from the app's own fixtures,
// so nothing needs signing in. Files land in e2e/out/train-page-<state>-<theme>-<width>.png and are
// copied to the acceptance folder; every screenshot is compared with docs/design/786-train-and-run-pages/mocks/.
import fs from 'node:fs';
import { launch } from './browser.mjs';

const APP = process.env.APP ?? 'http://localhost:5173';
const FIX = new URL('../src/test/fixtures/', import.meta.url);
const read = (name) => JSON.parse(fs.readFileSync(new URL(name, FIX), 'utf8'));

const contractFixture = read('training-contract.json');
const modelsFixture = read('training-models.json');
const queued = read('training-run-queued.json');

const json = (route, body, status = 200, headers = {}) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });

/** One pixel, so the four pictures of the dataset card load without a real video. */
const PNG_1PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

/** The four pictures of the dataset card, as the list carries them. */
const samples = Array.from({ length: 4 }, (_, i) => ({ frame: (i + 1) * 10, jobId: '1003', previewUrl: `/api/v1/jobs/1003/dataset/files/content?path=previews/00000${i}.jpg`, boxes: [{ className: 'car', classId: 0, box: [10, 10, 40, 30] }], findings: [], split: 'train' }));

/** The datasets the chooser lists: two ready with their first sample and health, one still processing (the shape of e2e/tools.mjs). */
const datasetsList = [
  { datasetId: 'ds_1', name: 'segment_sample_DATA', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-20T00:00:00Z', sourceJobIds: ['1003'], sourceVideo: 'traffic.mp4', jobName: 'traffic', jobDeleted: false, versionCount: 2, frameCount: 419, classCounts: { car: 1183, truck: 572, boat: 100, bike: 84 }, classColors: {}, outputsCount: 4, sizeBytes: 5976871, samples, health: { state: 'ready', warnings: 2 }, newestVersion: { versionId: 'dsv_1', jobId: '1003', datasetId: 'ds_1', number: 1, name: 'v1', notes: '', createdAt: '2026-12-20T00:00:00Z', source: 'draft', state: 'ready', error: null, frameCount: 419, classCounts: { car: 1183 }, split: { train: 335, val: 84 }, sizeBytes: 5976871 } },
  { datasetId: 'ds_2', name: 'acceptance-583-publish', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-20T00:00:00Z', sourceJobIds: ['1005'], sourceVideo: 'acceptance.mp4', jobName: 'acceptance-583-publish', jobDeleted: false, versionCount: 1, frameCount: 419, classCounts: { car: 250 }, classColors: {}, outputsCount: 0, sizeBytes: 2097152, samples, health: { state: 'ready', warnings: 4 }, newestVersion: { versionId: 'dsv_2', jobId: '1005', datasetId: 'ds_2', number: 1, name: 'v1', notes: '', createdAt: '2026-12-20T00:00:00Z', source: 'draft', state: 'ready', error: null, frameCount: 419, classCounts: { car: 250 }, split: { train: 350, val: 69 }, sizeBytes: 2097152 } },
  { datasetId: 'ds_3', name: 'processing_data', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-20T00:00:00Z', sourceJobIds: [], sourceVideo: null, jobName: null, jobDeleted: false, versionCount: 1, frameCount: 100, classCounts: { car: 50 }, classColors: {}, outputsCount: 0, sizeBytes: 0, newestVersion: { versionId: 'dsv_3', jobId: null, datasetId: 'ds_3', number: 1, name: 'v1', notes: '', createdAt: '2026-12-20T00:00:00Z', source: 'draft', state: 'processing', error: null, frameCount: 100, classCounts: { car: 50 }, split: null, sizeBytes: 0 } },
];

const datasetView = { datasetId: 'ds_1', name: 'segment_sample_DATA', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-20T00:00:00Z', sourceJobIds: ['1003'], sourceVideo: 'traffic.mp4', jobName: 'traffic', jobDeleted: false, versionCount: 2, frameCount: 419, classCounts: { car: 1183, truck: 572, boat: 100, bike: 84 }, classColors: {}, outputsCount: 4, sizeBytes: 5976871, samples, newestVersion: datasetsList[0].newestVersion };

const versionsList = {
  items: [
    { versionId: 'dsv_1', jobId: '1003', datasetId: 'ds_1', number: 1, name: 'v1', notes: '', createdAt: '2026-12-20T00:00:00Z', source: 'draft', state: 'ready', error: null, frameCount: 419, classCounts: { car: 1183, truck: 572, boat: 100, bike: 84 }, split: { train: 335, val: 84 }, sizeBytes: 5976871, readiness: [
      { code: 'val_near_train', reason: 'Validation images are near copies of training images.', nextStep: 'Scores will look better than the model does on new footage.', severity: 'warn', classIds: [] },
      { code: 'few_boxes', reason: 'boat and bike have few boxes.', nextStep: 'The model will often miss them.', severity: 'warn', classIds: [] },
    ] },
    { versionId: 'dsv_2', jobId: '1003', datasetId: 'ds_1', number: 2, name: 'v2', notes: '', createdAt: '2026-12-21T00:00:00Z', source: 'draft', state: 'ready', error: null, frameCount: 419, classCounts: { car: 1183 }, split: { train: 335, val: 84 }, sizeBytes: 5976871, readiness: [] },
  ],
};

const versionDetail = versionsList.items[0];

/** The earlier runs of the version: three finished and one failed, as the mock's table shows. */
const earlierRuns = [
  { outputId: 'out-1', tool: 'train', kind: 'training', jobId: '1003', versionId: 'dsv_1', settings: { modelId: 'yolo26n', preset: 'fast', epochs: 3, batchSize: 16, imageSize: 640 }, state: 'COMPLETED', percent: 100, createdAt: '2026-12-28T00:00:00Z', endedAt: '2026-12-28T01:00:00Z', error: null, result: { modelRunId: 'run-1' } },
  { outputId: 'out-2', tool: 'train', kind: 'training', jobId: '1003', versionId: 'dsv_1', settings: { modelId: 'yolo26n', preset: 'fast', epochs: 20, batchSize: 16, imageSize: 640 }, state: 'COMPLETED', percent: 100, createdAt: '2026-12-28T00:00:00Z', endedAt: '2026-12-28T02:00:00Z', error: null, result: { modelRunId: 'run-2' } },
  { outputId: 'out-3', tool: 'train', kind: 'training', jobId: '1003', versionId: 'dsv_1', settings: { modelId: 'rfdetr-seg-small', preset: 'fast', epochs: 10, batchSize: 4, imageSize: 640 }, state: 'COMPLETED', percent: 100, createdAt: '2026-12-28T00:00:00Z', endedAt: '2026-12-28T03:00:00Z', error: null, result: { modelRunId: 'run-3' } },
  { outputId: 'out-4', tool: 'train', kind: 'training', jobId: '1003', versionId: 'dsv_1', settings: { modelId: 'rfdetr-seg-small', epochs: 10, batchSize: 4, imageSize: 640 }, state: 'FAILED', percent: 40, createdAt: '2026-12-28T00:00:00Z', endedAt: '2026-12-28T00:30:00Z', error: 'out of memory', result: null },
];

/** The run that is training on the version while the banner is up. */
const activeRun = { outputId: 'out-live', tool: 'train', kind: 'training', jobId: '1003', versionId: 'dsv_1', settings: { modelId: 'yolo26n' }, state: 'TRAINING', percent: 46, createdAt: '2026-12-28T00:00:00Z', endedAt: null, error: null, result: null };

const machines = [
  { machineId: 'm1', name: 'DESKTOP-KS3MBKD', os: 'windows', connectorVersion: '0.1.0', online: true, status: 'idle', lastSeenAt: null, gpus: [{ name: 'NVIDIA GeForce RTX 5080', vramMb: 16384, freeVramMb: 13312, disabled: false }, { name: 'NVIDIA GeForce RTX 3090', vramMb: 24576, freeVramMb: 24576, disabled: false }], currentRun: null },
];

const targets = {
  default: 'cloud',
  targets: [
    { type: 'cloud', available: true },
    { type: 'machine', machineId: 'm1', name: 'DESKTOP-KS3MBKD', available: true, devices: [
      { deviceId: 'g0', name: 'NVIDIA GeForce RTX 5080', vramMb: 16384, freeVramMb: 13312, available: true },
      { deviceId: 'g1', name: 'NVIDIA GeForce RTX 3090', vramMb: 24576, freeVramMb: 24576, available: true },
    ] },
  ],
};

/**
 * The mocked API: the datasets list and the dataset's routes, the contract and the models, the compute
 * targets, the stateful preferences, and the run page's routes once Start training has navigated to it.
 * `outputs` answers the version's outputs list; `startPosts` records each start POST's body and headers.
 */
function mockTrain(page, { outputs = earlierRuns, startPosts = [], prefs = {} } = {}) {
  return page.route('http://api.test/**', async (route) => {
    const url = new URL(route.request().url());
    const p = url.pathname;
    const m = route.request().method();
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    // The Output dock reads the job's logs; an empty history keeps its 404s out of the console.
    if (/^\/api\/v1\/jobs\/[^/]+\/logs$/.test(p)) return json(route, { items: [], hasOlder: false });
    if (p === '/api/v1/auth/config') return json(route, { mode: 'disabled' });
    if (p === '/api/v1/me') return json(route, { userId: 1, displayName: 'Test User', status: 'active' });
    if (p === '/api/v1/me/preferences') {
      if (m === 'GET') return json(route, prefs);
      const body = route.request().postDataJSON();
      prefs = { ...prefs, ...body };
      return json(route, prefs);
    }
    if (p === '/health/ready') return json(route, { status: 'ready' });
    if (p === '/api/v1/me/notifications') return json(route, { items: [], unreadCount: 0, nextCursor: null });
    if (p === '/api/v1/me/activity') return json(route, { items: [] });
    if (p === '/api/v1/me/job-updates') return route.fulfill({ status: 200, contentType: 'text/event-stream', headers: { 'access-control-allow-origin': '*' }, body: '' });
    if (p === '/api/v1/jobs' && m === 'GET') return json(route, { items: [], total: 0, nextCursor: null });
    if (p === '/api/v1/models') return json(route, []);
    if (p === '/api/v1/compute/machines') return json(route, { items: machines });
    if (p === '/api/v1/compute/targets') return json(route, targets);
    if (p === '/api/v1/compute/workloads') return json(route, []);
    if (p === '/api/v1/catalog/training-contract') return json(route, contractFixture);
    if (p === '/api/v1/catalog/training-models') return json(route, modelsFixture);
    if (p === '/api/v1/datasets') return json(route, { items: datasetsList, total: datasetsList.length, nextCursor: null });
    if (p === '/api/v1/datasets/ds_1') return json(route, datasetView);
    if (p === '/api/v1/datasets/ds_1/versions') return json(route, versionsList);
    if (p === '/api/v1/datasets/ds_1/versions/dsv_1') return json(route, versionDetail);
    if (p === '/api/v1/datasets/ds_1/versions/dsv_1/outputs') return json(route, { items: outputs, nextCursor: null });
    if (p === '/api/v1/datasets/ds_1/versions/dsv_1/training-runs' && m === 'POST') {
      startPosts.push({ body: route.request().postDataJSON(), headers: route.request().headers() });
      return json(route, { runId: 'tr-new', status: 'QUEUED', percent: 0 }, 202);
    }
    if (/^\/api\/v1\/jobs\/[^/]+\/runs$/.test(p)) return json(route, { items: [], total: 0, nextCursor: null });
    if (/^\/api\/v1\/jobs\/[^/]+\/versions\/[^/]+$/.test(p)) return json(route, { datasetId: 'ds_1', versionId: 'dsv_1', name: 'v1', datasetName: 'segment_sample_DATA', jobId: '1003' });
    if (/^\/api\/v1\/jobs\/[^/]+\/dataset\/files\/content$/.test(p)) return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'image/png' }, body: PNG_1PX });
    if (/^\/api\/v1\/runs$/.test(p)) return json(route, { items: [], total: 0, nextCursor: null });
    if (/^\/api\/v1\/training-runs\/[^/]+$/.test(p)) return json(route, { ...queued, runId: 'tr-new' });
    return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
  });
}

const browser = await launch();
const problems = [];

async function shoot({ theme = 'light', width = 1440, height = 900, path = '/tools/train', outputs, prefs = {}, startPosts, quiet = false } = {}) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  page.on('console', (msg) => msg.type() === 'error' && !quiet && problems.push('console: ' + msg.text()));
  await page.addInitScript(() => localStorage.setItem('onboarding_done', '1'));
  await page.route('**/config.json', (r) => json(r, { apiBaseUrl: 'http://api.test' }));
  mockTrain(page, { outputs, prefs, startPosts });
  await page.emulateMedia({ colorScheme: theme });
  await page.goto(`${APP}${path}`);
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(400);
  return page;
}

const check = (name, ok, detail) => {
  if (!ok) problems.push(`${name}: ${detail}`);
};

const text = async (page, needle) => (await page.getByText(needle).count()) > 0;

/** The focused element's description, for the Tab walk: its accessible name (aria-label, its label, then its text) and its outline. */
const activeInfo = (page) =>
  page.evaluate(() => {
    const el = document.activeElement;
    if (!(el instanceof HTMLElement)) return { name: '', ring: false };
    const style = getComputedStyle(el);
    // A text input keeps its ring on the .input wrapper around it (Field.css), so both are read.
    const wrap = el.closest('.input');
    const wrapStyle = wrap ? getComputedStyle(wrap) : null;
    const ring =
      (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0) ||
      (wrapStyle != null && wrapStyle.outlineStyle !== 'none' && parseFloat(wrapStyle.outlineWidth) > 0);
    let name = el.getAttribute('aria-label') ?? '';
    if (!name && el.id) name = el.ownerDocument.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.textContent ?? '';
    if (!name) name = (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
    return { name, ring };
  });

/** Press Tab until the focused element matches `want` (a substring of its name), at most 80 times. */
async function tabTo(page, want) {
  for (let i = 0; i < 80; i++) {
    await page.keyboard.press('Tab');
    const info = await activeInfo(page);
    if (info.name.toLowerCase().includes(want.toLowerCase())) return info;
  }
  return null;
}

// 1. The chooser: no dataset in the address, Start off with its reason; the search narrows the list.
{
  const page = await shoot({});
  check('chooser heading', (await page.getByRole('heading', { name: 'Choose a dataset to train on' }).count()) === 1, 'the heading is missing');
  check('chooser counts the datasets', await text(page, '3 datasets'), 'the count is missing');
  check('chooser lists the ready rows as links', (await page.locator('a.train-ds-row').count()) === 2, `found ${await page.locator('a.train-ds-row').count()} ready rows`);
  check('chooser shows the processing row with its reason', (await page.locator('.train-ds-row-off').count()) === 1 && (await page.getByText('Not ready: processing').count()) === 1, 'the processing row is missing');
  const start = page.getByRole('button', { name: 'Start training' });
  check('chooser: Start is off', await start.isDisabled(), 'Start is enabled with no dataset');
  check('chooser: Start says why', await text(page, 'Choose a dataset first.'), 'the reason line is missing');
  await page.getByRole('searchbox', { name: 'Search datasets' }).fill('acceptance');
  await page.waitForTimeout(150);
  check('chooser search narrows the list', (await page.locator('a.train-ds-row').count()) === 1, `found ${await page.locator('a.train-ds-row').count()} rows for "acceptance"`);
  await page.getByRole('searchbox', { name: 'Search datasets' }).fill('');
  await page.waitForTimeout(150);
  await page.screenshot({ path: 'e2e/out/train-page-choose-dataset-light-1440.png' });
  await page.close();
}

// 2. The ready state: the chooser row opens the dataset card, the earlier runs and the panel.
{
  const page = await shoot({});
  await page.locator('a.train-ds-row').first().click();
  await page.waitForFunction(() => new URLSearchParams(location.search).get('dataset') === 'ds_1');
  await page.waitForTimeout(600);
  check('ready: the dataset card names the dataset', (await page.getByRole('heading', { name: 'segment_sample_DATA' }).count()) === 1, 'the dataset name is missing');
  check('ready: the fact line counts images, boxes and classes', await text(page, '419 images, 1,939 boxes, 4 classes'), 'the fact line is missing');
  check('ready: four pictures', (await page.locator('.train-tool-pic img').count()) === 4, `found ${await page.locator('.train-tool-pic img').count()} pictures`);
  check('ready: the version select is there', (await page.getByRole('combobox', { name: 'Dataset version' }).count()) === 1, 'the version select is missing');
  check('ready: the boxes per class rows', (await page.locator('.train-tool-box-row').count()) === 4, `found ${await page.locator('.train-tool-box-row').count()} class rows`);
  check('ready: the split line', await text(page, '335 train, 84 validation'), 'the split line is missing');
  check('ready: the health warnings with See health', (await page.locator('.train-tool-warn').count()) === 2 && (await page.getByRole('link', { name: 'See health' }).count()) === 2, 'the warnings are missing');
  check('ready: the earlier runs table', (await page.locator('.train-tool-table tbody tr').count()) === 4, `found ${await page.locator('.train-tool-table tbody tr').count()} run rows`);
  check('ready: the failed row says Failed', (await page.locator('.train-tool-failed').count()) === 1, 'the failed row is missing');
  check('ready: the panel shows the presets', (await page.getByRole('radio', { name: /Balanced/ }).count()) === 1, 'the preset cards are missing');
  check('ready: no banner while nothing runs', (await page.locator('.train-tool-banner').count()) === 0, 'a banner is shown');
  check('ready: Start is on', await page.getByRole('button', { name: 'Start training' }).isEnabled(), 'Start is off with a ready dataset');
  check('ready: the footer summary names the model, the epochs and where', await text(page, 'yolo26n, 50 epochs, Cloud GPU'), 'the summary line is missing');

  // The Tab walk: Change, the version select, Use settings, the base model trigger, a preset, a field, Start.
  const change = await tabTo(page, 'Change');
  check('Tab reaches Change', change != null && change.ring, `Change was ${JSON.stringify(change)}`);
  const version = await tabTo(page, 'Dataset version');
  check('Tab reaches the version select', version != null && version.ring, `the version select was ${JSON.stringify(version)}`);
  const use = await tabTo(page, 'Use settings');
  check('Tab reaches Use settings', use != null && use.ring, `Use settings was ${JSON.stringify(use)}`);
  const model = await tabTo(page, 'Base model');
  check('Tab reaches the base model control', model != null && model.ring, `the model control was ${JSON.stringify(model)}`);
  const preset = await tabTo(page, 'Fast');
  check('Tab reaches a preset', preset != null && preset.ring, `a preset was ${JSON.stringify(preset)}`);
  const field = await tabTo(page, 'Epochs');
  check('Tab reaches a field', field != null && field.ring, `a field was ${JSON.stringify(field)}`);
  const startBtn = await tabTo(page, 'Start training');
  check('Tab reaches Start training', startBtn != null && startBtn.ring, `Start was ${JSON.stringify(startBtn)}`);

  // Changing epochs shows "Custom, from …" and Reset; Reset restores the preset's values.
  const epochs = page.getByRole('spinbutton', { name: 'Epochs' });
  await epochs.fill('7');
  await page.waitForTimeout(200);
  check('a changed value shows Custom, from Balanced', (await page.getByText(/Custom, from Balanced/).count()) === 1, 'the custom note is missing');
  check('the custom note carries Reset', (await page.locator('.train-tool-custom button').count()) === 1, 'Reset is missing');
  await page.locator('.train-tool-custom button').click();
  await page.waitForTimeout(200);
  check('Reset restores the preset', (await page.getByText(/Custom, from/).count()) === 0 && (await epochs.inputValue()) === '50', `epochs read "${await epochs.inputValue()}"`);

  // The model search narrows the list, and a nonsense search says so.
  await page.getByRole('button', { name: 'Base model' }).click();
  await page.waitForTimeout(200);
  const allRows = await page.locator('.model-picker-row').count();
  check('the model list opens with its groups', allRows > 1 && (await page.locator('.model-picker-group-label').count()) >= 1, `found ${allRows} rows`);
  await page.getByRole('searchbox', { name: 'Search base models' }).fill('yolo26s');
  await page.waitForTimeout(150);
  const fewRows = await page.locator('.model-picker-row').count();
  check('the model search narrows the list', fewRows > 0 && fewRows < allRows, `rows went ${allRows} -> ${fewRows}`);
  await page.getByRole('searchbox', { name: 'Search base models' }).fill('zzz');
  await page.waitForTimeout(150);
  check('a nonsense search says no models match', (await page.getByText('No models match').count()) === 1, 'the empty line is missing');
  await page.getByRole('searchbox', { name: 'Search base models' }).fill('');
  await page.waitForTimeout(150);
  await page.screenshot({ path: 'e2e/out/train-page-model-list-light-1440.png' });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  await page.close();
}

// The ready state in light at 1440 on a page nothing was typed into, so the panel shows its top.
{
  const page = await shoot({});
  await page.locator('a.train-ds-row').first().click();
  await page.waitForFunction(() => new URLSearchParams(location.search).get('dataset') === 'ds_1');
  await page.waitForTimeout(600);
  await page.screenshot({ path: 'e2e/out/train-page-ready-light-1440.png' });
  await page.close();
}

// The ready state in dark at 1440, and in light at 1280 and 390.
{
  const page = await shoot({ theme: 'dark' });
  await page.locator('a.train-ds-row').first().click();
  await page.waitForFunction(() => new URLSearchParams(location.search).get('dataset') === 'ds_1');
  await page.waitForTimeout(600);
  await page.screenshot({ path: 'e2e/out/train-page-ready-dark-1440.png' });
  await page.close();
}
{
  const page = await shoot({ width: 1280, height: 800 });
  await page.locator('a.train-ds-row').first().click();
  await page.waitForFunction(() => new URLSearchParams(location.search).get('dataset') === 'ds_1');
  await page.waitForTimeout(600);
  const sideways = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  check('no horizontal scroll at 1280', !sideways, 'the page scrolls sideways');
  await page.screenshot({ path: 'e2e/out/train-page-ready-light-1280.png' });
  await page.close();
}
{
  const page = await shoot({ width: 390, height: 844 });
  await page.locator('a.train-ds-row').first().click();
  await page.waitForFunction(() => new URLSearchParams(location.search).get('dataset') === 'ds_1');
  await page.waitForTimeout(600);
  const sideways = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  check('no horizontal scroll at 390', !sideways, 'the page scrolls sideways');
  const cols = await page.evaluate(() => getComputedStyle(document.querySelector('.train-tool-view')).gridTemplateColumns.split(' ').length);
  check('one column at 390', cols === 1, `columns are ${cols}`);
  await page.screenshot({ path: 'e2e/out/train-page-ready-light-390.png' });
  await page.close();
}

// 4. The running state: a run trains on the version, the banner offers Open the run, Start is off.
{
  const page = await shoot({ outputs: [...earlierRuns, activeRun] });
  await page.locator('a.train-ds-row').first().click();
  await page.waitForFunction(() => new URLSearchParams(location.search).get('dataset') === 'ds_1');
  await page.waitForTimeout(600);
  check('running: the banner says a run is in progress', await text(page, 'A training run is already in progress.'), 'the banner is missing');
  check('running: the banner offers Open the run', (await page.getByRole('link', { name: 'Open the run' }).count()) === 1, 'the link is missing');
  check('running: Start is off with the reason', (await page.getByRole('button', { name: 'Start training' }).isDisabled()) && (await page.getByText('A training run is already in progress.').count()) >= 1, 'Start is on while a run trains');
  await page.screenshot({ path: 'e2e/out/train-page-running-light-1440.png' });
  await page.close();
}

// 5. Use settings: the row reads "In the panel", the panel shows "Custom, from …" only when a value differs.
{
  const page = await shoot({});
  await page.locator('a.train-ds-row').first().click();
  await page.waitForFunction(() => new URLSearchParams(location.search).get('dataset') === 'ds_1');
  await page.waitForTimeout(600);
  // out-1's epochs (3) differ from the Fast preset's (20): the note shows.
  await page.locator('.train-tool-table tbody tr').first().getByRole('button', { name: 'Use settings' }).click();
  await page.waitForTimeout(300);
  check('use settings: the row reads In the panel', (await page.getByText('In the panel').count()) === 1, 'the row did not change');
  check('use settings: a differing value shows Custom, from Fast', (await page.getByText(/Custom, from Fast/).count()) === 1, 'the custom note is missing');
  check('use settings: the panel shows the run\'s epochs', (await page.getByRole('spinbutton', { name: 'Epochs' }).inputValue()) === '3', 'the epochs did not copy');
  await page.screenshot({ path: 'e2e/out/train-page-use-settings-light-1440.png' });
  // out-2's settings are exactly the Fast preset's: no note.
  await page.locator('.train-tool-table tbody tr').nth(1).getByRole('button', { name: 'Use settings' }).click();
  await page.waitForTimeout(300);
  check('use settings: equal values show no note', (await page.getByText(/Custom, from/).count()) === 0, 'the note shows for equal values');
  await page.close();
}

// Start training posts the run with an idempotency key and lands on the new run's page.
{
  const startPosts = [];
  const page = await shoot({ startPosts });
  await page.locator('a.train-ds-row').first().click();
  await page.waitForFunction(() => new URLSearchParams(location.search).get('dataset') === 'ds_1');
  await page.waitForTimeout(600);
  await page.getByRole('button', { name: 'Start training' }).click();
  await page.waitForFunction(() => location.pathname === '/runs/tr-new', { timeout: 15000 }).catch(() => undefined);
  check('start: lands on the new run\'s page', page.url().includes('/runs/tr-new'), `url is ${page.url()}`);
  check('start: the toast says Training started.', await text(page, 'Training started.'), 'the toast is missing');
  check('start: one POST was made', startPosts.length === 1, `found ${startPosts.length} posts`);
  const post = startPosts[0];
  check('start: the POST carries an idempotency key', typeof post?.headers['idempotency-key'] === 'string' && post.headers['idempotency-key'].length > 0, `the header was ${post?.headers['idempotency-key']}`);
  check('start: the POST body names the model and the parameters', post?.body?.modelId === 'yolo26n' && post?.body?.parameters?.epochs === 50 && post?.body?.target?.type === 'cloud', `the body was ${JSON.stringify(post?.body)}`);
  check('start: the run page says Queued', await text(page, 'Queued'), 'the queued heading is missing');
  await page.close();
}

console.log('problems:', problems.length ? problems.slice(0, 5) : 'none');
await browser.close();
process.exit(problems.length ? 1 : 0);
