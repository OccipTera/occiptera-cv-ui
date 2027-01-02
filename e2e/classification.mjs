// Real-browser check of the image classification screens (#241): the "Image classification" group of the
// base-model picker, the chosen model's family hint, image size and batch size and its licence warning, and
// the results of a classification run (three tiles, the matrix sentence, the Object pictures card, the
// captioned sample pictures), in both themes. The API is mocked from the contract fixtures; the sample
// pictures are synthetic SVG squares drawn here (no files).
import { launch } from './browser.mjs';
import fs from 'node:fs';

const FIX = new URL('../src/test/fixtures/', import.meta.url);
const fx = (name) => JSON.parse(fs.readFileSync(new URL(name, FIX), 'utf8'));
const APP = process.env.APP ?? 'http://localhost:5173';

// The sample pictures: one synthetic square per index, drawn as a data URI (like obb.mjs draws its frames).
const square = (i) => {
  const fills = ['#b9d3ea', '#c9cfd6', '#d8c9b4', '#cfd8c9', '#d8c9cf', '#c9d3d8'];
  const fill = fills[i % fills.length];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 240 240"><rect width="240" height="240" fill="${fill}"/><rect x="60" y="90" width="120" height="90" fill="#5b6067"/><rect x="90" y="40" width="60" height="60" fill="#7d8a6b"/><rect y="180" width="240" height="12" fill="#e0b64a"/></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
};
const frameLinks = (count) => ({ items: Array.from({ length: count }, (_, i) => ({ index: i + 1, url: square(i) })) });

// What the mocked API serves for the run the screens show.
const state = { runState: 'complete' };

const runMetrics = () => (state.runState === 'detection' ? fx('training-run-complete.json') : fx(`training-run-classification-${state.runState}.json`));

const modelDetail = () => ({ runId: 'run-1', jobId: '1001', datasetId: 'ds_1', datasetName: 'clip', versionId: 'dsv_1', versionName: 'first cut', versionNumber: 1, modelId: 'timm-convnext-tiny', status: 'COMPLETED', settings: { modelId: 'timm-convnext-tiny', epochs: 50, batchSize: 64, imageSize: 224 }, startedAt: '2026-11-19T10:00:00+00:00', finishedAt: '2026-11-19T11:00:00+00:00', finalMetrics: { top1Accuracy: 0.92 }, hasWeights: true });

// The version the Train tool opens on: the address names it, and the versions list carries it as ready.
const versionDetail = { versionId: 'dsv_1', jobId: '1001', datasetId: 'ds_1', number: 1, name: 'v1', state: 'ready', frameCount: 90, classCounts: { car: 3 }, split: { train: 72, val: 18 } };

const json = (route, body, status = 200, headers = {}) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });

const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.addInitScript(() => localStorage.setItem('onboarding_done', '1'));
const problems = [];
page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
page.on('console', (msg) => {
  // The SSE endpoints are refused on purpose (as in obb.mjs); their 503s are expected browser noise.
  if (msg.type() === 'error' && !msg.text().includes('503')) problems.push('console: ' + msg.text());
});

await page.route('**/config.json', (r) => json(r, { apiBaseUrl: 'http://api.test' }));
await page.route('http://api.test/**', async (route) => {
  const url = new URL(route.request().url());
  const p = url.pathname;
  const m = route.request().method();
  if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
  if (p === '/api/v1/auth/config') return json(route, { mode: 'disabled' });
  if (p === '/api/v1/me') return json(route, { userId: 1, displayName: 'Test User', status: 'active' });
  if (p === '/api/v1/me/preferences') return json(route, {});
  if (p === '/api/v1/me/notifications') return json(route, { items: [], unreadCount: 0, nextCursor: null });
  if (p === '/api/v1/me/activity') return json(route, { items: [], recent: [], activitySeenAt: null });
  if (p === '/health/ready') return json(route, { status: 'ready' });
  if (p === '/api/v1/jobs' && m === 'GET') return json(route, { items: [], total: 0, nextCursor: null });
  // The side panel reads the datasets and models lists on every page; the model page reads the try-outs.
  if (p === '/api/v1/datasets') return json(route, { items: [], total: 0, nextCursor: null });
  if (p === '/api/v1/models') return json(route, []);
  if (p === '/api/v1/training-runs/run-1/predictions') return json(route, { runnable: true, reason: null, message: null, items: [] });
  if (p === '/api/v1/datasets/ds_1') return json(route, { datasetId: 'ds_1', name: 'Street', sourceJobIds: ['1001'], jobDeleted: false, versionCount: 1 });
  if (p === '/api/v1/datasets/ds_1/versions') return json(route, { items: [versionDetail] });
  if (p === '/api/v1/datasets/ds_1/versions/dsv_1') return json(route, versionDetail);
  if (p === '/api/v1/datasets/ds_1/versions/dsv_1/outputs') {
    const run1 = state.runState === 'running'
      ? { outputId: 'run-1', tool: 'train', kind: 'training', jobId: '1001', versionId: 'dsv_1', settings: { modelId: 'timm-convnext-tiny' }, state: 'TRAINING', percent: 24, createdAt: '2026-11-14T10:00:00+00:00', endedAt: null, error: null, result: null }
      : { outputId: 'run-1', tool: 'train', kind: 'training', jobId: '1001', versionId: 'dsv_1', settings: { modelId: 'timm-convnext-tiny' }, state: 'COMPLETED', percent: 100, createdAt: '2026-11-14T10:00:00+00:00', endedAt: '2026-11-14T10:30:00+00:00', error: null, result: { modelRunId: 'run-1' } };
    return json(route, { items: [run1] });
  }
  if (p === '/api/v1/compute/targets') return json(route, { default: 'cloud', targets: [{ type: 'cloud', available: true }] });
  if (p === '/api/v1/compute/machines') return json(route, { items: [] });
  if (p === '/api/v1/compute/workloads') return json(route, []);
  if (p === '/api/v1/runs') return json(route, { items: [], total: 0, nextCursor: null });
  if (p === '/api/v1/catalog/training-models') return json(route, fx('training-models.json'));
  if (p === '/api/v1/catalog/training-contract') return json(route, fx('training-contract.json'));
  if (p === '/api/v1/models/run-1') return json(route, modelDetail());
  // The job's run list carries the time left of a running run (a fixture ETA of 40 minutes, with the run well past 10%).
  if (p === '/api/v1/jobs/1001/runs') return json(route, { items: state.runState === 'running' ? [{ runId: 'run-1', jobId: '1001', kind: 'training', state: 'TRAINING', percent: 24, stage: 'training', etaSeconds: 2400, queuePosition: null, queuedAt: null, startedAt: new Date(Date.now() - 600000).toISOString(), finishedAt: null, error: null, ended: false, cancellable: true }] : [] });
  // The run detail carries the job id, so the run page reads the job's run list and shows the time left.
  if (p === '/api/v1/training-runs/run-1') return json(route, { runId: 'run-1', jobId: '1001', status: state.runState === 'running' ? 'TRAINING' : 'COMPLETED', metrics: runMetrics() });
  if (p === '/api/v1/training-runs/run-1/artifacts/predictions') return json(route, frameLinks(6));
  if (p === '/api/v1/training-runs/run-1/package') return json(route, { manifest: { family: 'timm.classify' }, source: 'package', tier: 'free', weights: { file: 'weights/best.pt', format: 'ultralytics-pt', formatLabel: 'PyTorch weights', size: 5400000, sha256: 'a'.repeat(64), recordedSha256: 'a'.repeat(64), checksum: 'verified' }, licence: { code: 'Apache-2.0', weights: 'Apache-2.0', commercialHostedUse: 'ok', obligations: [], texts: [], source: '', checkedOn: '2026-12-01' }, files: [{ name: 'model.json', size: 900 }] });
  if (p === '/api/v1/training-runs/run-1/exports') return json(route, { exports: [], formats: ['ultralytics-pt'] });
  if (p.endsWith('/logs')) return json(route, { items: [], hasOlder: false, source: 'live' });
  // The SSE endpoints are refused on purpose (as in obb.mjs); the app falls back to polling.
  if (p.endsWith('/events') || p.endsWith('/job-updates')) return json(route, { code: 'http.503' }, 503);
  return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
});

const fail = [];
const check = (ok, what) => {
  console.log(ok ? 'PASS' : 'FAIL', what);
  if (!ok) fail.push(what);
};

// One screenshot per state, in both themes, at the mock's size.
async function shot(name, size) {
  await page.setViewportSize({ width: size[0], height: size[1] });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `e2e/out/classification-${name}.png`, fullPage: true });
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'dark';
  });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `e2e/out/classification-${name}-dark.png`, fullPage: true });
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'light';
  });
  await page.waitForTimeout(400);
}

const contract = fx('training-contract.json');
const classifyTask = contract.tasks.find((t) => t.id === 'classify');
const timmFamily = contract.families.find((f) => f.id === 'timm.classify');
const convnext = fx('training-models.json').find((m) => m.id === 'timm-convnext-tiny');

// The picker: the "Image classification" group with its six models (mock: train-picker-classification-open).
await page.setViewportSize({ width: 1440, height: 1250 });
await page.goto(`${APP}/tools/train?dataset=ds_1&version=dsv_1`);
await page.waitForSelector('.train-tool-view', { timeout: 15000 });
await page.waitForTimeout(800);
await page.getByRole('button', { name: 'Base model' }).click();
await page.waitForSelector('.model-picker-pop', { timeout: 5000 });
await page.waitForTimeout(300);
const groups = await page.locator('.model-picker-group-label').allTextContents();
check(groups.map((g) => g.trim()).includes(classifyTask.label), 'picker-open: the picker lists the Image classification group (' + groups.join('|') + ')');
const clsGroup = page.getByRole('group', { name: classifyTask.label });
const clsOptions = await clsGroup.getByRole('option').allTextContents();
check(clsOptions.length === 6 && clsOptions.some((o) => o.includes(convnext.name)), 'picker-open: the group lists six models, ConvNeXt-Tiny among them (' + clsOptions.join(', ') + ')');
await shot('picker-open', [1440, 1250]);

// Choosing ConvNeXt-Tiny: the family hint and the licence warning (mock: train-picker-classification-classification-chosen).
await page.getByRole('option', { name: /ConvNeXt-Tiny \(timm\)/ }).click();
await page.waitForTimeout(500);
const hint = (await page.locator('.setpanel-plain').allTextContents()).join('|');
check(hint.includes(timmFamily.help), 'picker-chosen: the hint is the timm.classify family help');
const imageSize = await page.getByRole('spinbutton', { name: 'Image size' }).inputValue();
const batchSize = await page.getByRole('spinbutton', { name: 'Batch size' }).inputValue();
check(imageSize === '224' && batchSize === '64', 'picker-chosen: the classifier presets fill image size 224 and batch 64 (' + imageSize + '/' + batchSize + ')');
// The compact licence line names the code and the hosted use; the family warning sits behind its Details toggle.
const licenceText = await page.locator('.licence-line').first().innerText();
check(licenceText.includes('Apache-2.0'), 'picker-chosen: the licence line names the code');
await page.getByRole('button', { name: 'Details' }).click();
const warningText = await page.locator('.model-licence').first().innerText();
check(warningText.includes(convnext.licence.warning), 'picker-chosen: the licence box shows the warning from training-models.json');
await page.getByRole('button', { name: 'Details' }).click();
await shot('picker-chosen', [1440, 1250]);

// The model page of a three-class classification run (mock: results-classification-complete).
state.runState = 'complete';
await page.goto(`${APP}/models/run-1`);
await page.waitForSelector('.res-tile', { timeout: 15000 });
await page.waitForFunction(() => document.querySelector('.chart-canvas svg path') != null, { timeout: 15000 });
await page.waitForTimeout(800);
check((await page.locator('.res-tile').count()) === 3, 'results-complete: the three score tiles');
check((await page.getByText('Not recorded: always 100% with five classes or fewer.').count()) === 1, 'results-complete: the top-5 tile says it is not recorded with five classes or fewer');
check((await page.getByText('For each real class, how often the model called it each class. Rows are the true class, columns what the model said, on the validation pictures.').count()) >= 1, 'results-complete: the classify sentence under the confusion matrix');
const cropsCard = page.getByRole('heading', { name: 'Object pictures' }).locator('xpath=ancestor::section[1]');
check((await cropsCard.locator('.dt tbody tr').count()) === 3, 'results-complete: the Object pictures table has one row per class');
const completeDoc = fx('training-run-classification-complete.json');
const wrongCount = completeDoc.documents['sample-classes'].items.filter((item) => item.top[0].classId !== item.trueClassId).length;
check((await page.locator('.res-cap').count()) === 6, 'results-complete: six captioned sample pictures');
check((await page.locator('.res-cap-wrong').count()) === wrongCount, 'results-complete: the Wrong marks equal the fixture\'s wrong top guesses (' + wrongCount + ')');
check((await page.getByText('Object pictures the model did not train on, with its three best guesses.').count()) >= 1, 'results-complete: the sample card carries the sample-classes sentence');
await shot('results-complete', [1440, 1620]);

// The running state of a classification run (mock: results-classification-running): the Train tool says a run is
// in progress and Start is off, and the run page carries the progress and the time left from the job run list.
state.runState = 'running';
await page.goto(`${APP}/tools/train?dataset=ds_1&version=dsv_1`);
await page.waitForSelector('.train-tool-view', { timeout: 15000 });
await page.waitForTimeout(800);
check((await page.locator('.train-tool-banner').count()) === 1, 'results-running: a run in progress shows the banner');
check((await page.getByRole('button', { name: 'Start training' }).isDisabled()), 'results-running: a run in progress locks Start');
await page.goto(`${APP}/runs/run-1`);
await page.waitForSelector('.run-view', { timeout: 15000 });
await page.waitForTimeout(800);
check((await page.getByText(/40 min left/).count()) === 1, 'results-running: the run page shows the time left from the job run list');
await shot('results-running', [1440, 1500]);
state.runState = 'complete';

// The model page of an eight-class classification run (mock: results-classification-many-classes).
state.runState = 'many-classes';
await page.goto(`${APP}/models/run-1`);
await page.waitForSelector('.res-tile', { timeout: 15000 });
await page.waitForTimeout(800);
check((await page.getByText('Not recorded: always 100% with five classes or fewer.').count()) === 0, 'results-many-classes: the top-5 tile shows a score with eight classes');
check((await page.getByText(/has no validation pictures/).count()) >= 1, 'results-many-classes: the warning row for the class without validation pictures');
await shot('results-many-classes', [1440, 2300]);

// A detection run is unchanged: no Object pictures card and no captions.
state.runState = 'detection';
await page.goto(`${APP}/models/run-1`);
await page.waitForSelector('.res-tile', { timeout: 15000 });
await page.waitForTimeout(800);
check((await page.getByRole('heading', { name: 'Object pictures' }).count()) === 0, 'detection: no Object pictures card');
check((await page.locator('.res-cap').count()) === 0, 'detection: no captions');

check(problems.length === 0, 'no console/page errors ' + problems.join('; '));
await browser.close();
process.exit(fail.length ? 1 : 0);