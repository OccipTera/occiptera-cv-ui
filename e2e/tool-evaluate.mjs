// Screenshots and checks of the Evaluate tool page (#837, workspace#837): the shared tool layout at /tools/evaluate —
// the dataset step, the model and image-set step, the summary with the start button, and the recent evaluations —
// plus the old start address redirecting here with its search kept.
// The API is mocked in this file; files land in e2e/out/tool-evaluate-*.png and are copied to SHOTS_DIR.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { launch } from './browser.mjs';

const APP = process.env.APP ?? 'http://localhost:5173';
// The acceptance screenshots the brief names; no machine-specific path is committed, so it is derived from this file.
const SHOTS = process.env.SHOTS_DIR ?? fileURLToPath(new URL('../../../.qwen/acceptance/837-screens/', import.meta.url));

const FIX = new URL('../src/test/fixtures/', import.meta.url);
const contract = JSON.parse(fs.readFileSync(new URL('training-contract.json', FIX), 'utf8'));

const json = (route, body, status = 200, headers = {}) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });

/** The datasets the first step lists: two ready, one still processing (the shape of e2e/tool-export.mjs). */
const datasetsFixture = [
  { datasetId: 'ds_1', name: 'segment_sample_DATA', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-20T00:00:00Z', sourceJobIds: ['1003'], sourceVideo: 'witcher.mp4', jobDeleted: false, jobName: 'test_with_multi', versionCount: 2, frameCount: 492, classCounts: { car: 400, person: 92 }, classColors: {}, outputsCount: 1, sizeBytes: 5969396, newestVersion: { versionId: 'dsv_2', jobId: '1003', datasetId: 'ds_1', number: 2, name: 'v2', notes: '', createdAt: '2026-12-20T00:00:00Z', source: 'draft', state: 'ready', error: null, frameCount: 492, classCounts: { car: 400 }, split: { train: 400, val: 92 }, sizeBytes: 5969396 } },
  { datasetId: 'ds_2', name: 'test_with_multi', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-20T00:00:00Z', sourceJobIds: ['1005'], sourceVideo: 'acceptance.mp4', jobDeleted: false, jobName: 'acceptance-583-publish', versionCount: 1, frameCount: 419, classCounts: { car: 250 }, classColors: {}, outputsCount: 1, sizeBytes: 2097152, newestVersion: { versionId: 'dsv_2', jobId: '1005', datasetId: 'ds_2', number: 1, name: 'v1', notes: '', createdAt: '2026-12-20T00:00:00Z', source: 'draft', state: 'ready', error: null, frameCount: 419, classCounts: { car: 250 }, split: { train: 350, val: 69 }, sizeBytes: 2097152 } },
  { datasetId: 'ds_3', name: 'processing_data', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-20T00:00:00Z', sourceJobIds: [], sourceVideo: null, jobDeleted: false, jobName: null, versionCount: 1, frameCount: 100, classCounts: { car: 50 }, classColors: {}, outputsCount: 0, sizeBytes: 0, newestVersion: { versionId: 'dsv_3', jobId: null, datasetId: 'ds_3', number: 1, name: 'v1', notes: '', createdAt: '2026-12-20T00:00:00Z', source: 'draft', state: 'processing', error: null, frameCount: 100, classCounts: { car: 50 }, split: null, sizeBytes: 0 } },
];

const version = (number) => ({ versionId: `dsv_${number}`, jobId: '1003', datasetId: 'ds_1', number, name: `v${number}`, notes: '', createdAt: '2026-12-20T00:00:00Z', source: 'draft', state: 'ready', error: null, frameCount: 492, classCounts: { car: 400, person: 92 }, split: { train: 400, val: 92 }, sizeBytes: 5969396 });

/** One model as the candidates endpoint carries it (the shape of e2e/evaluate.mjs). */
const cand = (runId, over = {}) => ({ runId, baseModel: 'yolo26s', family: 'ultralytics.detect', task: 'detect', evaluable: true, placement: 'machine', sameVersion: false, sameVideo: false, finishedAt: '2026-12-18T12:00:00+00:00', finalMetrics: { map5095: 0.61 }, trainedOn: { datasetId: 'ds_1', datasetName: 'segment_sample_DATA', versionId: 'dsv_2', versionName: 'v2', versionNumber: 2 }, classes: { model: 4, shared: 4, modelOnly: [], versionOnly: [] }, ...over });
const SPLITS = [{ id: 'val', label: 'Validation', help: '', frames: 92 }, { id: 'train', label: 'Training', help: '', frames: 400 }, { id: 'all', label: 'All frames', help: '', frames: 492 }];
const candidatesFixture = {
  models: [
    // A run id longer than eight characters, so the card's "run " piece shows its last eight and not the whole id.
    cand('run_20261224_1e6a9c2f', { sameVideo: true }),
    cand('train-b', { baseModel: 'yolo26n', finishedAt: '2026-12-09T12:00:00+00:00', finalMetrics: { map5095: 0.57 }, classes: { model: 4, shared: 2, modelOnly: ['bus'], versionOnly: ['truck', 'bike'] } }),
    cand('train-c', { baseModel: 'yolo26n-seg', task: 'segment', placement: 'cloud', evaluable: false, disabledReason: 'family', disabledMessage: 'Evaluating segmentation models comes later.', finalMetrics: { map5095: 0.49 } }),
    cand('train-d', { baseModel: 'rfdetr-base', placement: 'cloud', evaluable: false, disabledReason: 'family', disabledMessage: 'This kind of model cannot be evaluated yet.', finalMetrics: { map5095: 0.66 } }),
    cand('train-e', { baseModel: 'yolo26m', placement: 'cloud', evaluable: false, disabledReason: 'not-yet', disabledMessage: 'The weights no longer match the checksum recorded at the end of training.', finalMetrics: { map5095: 0.63 } }),
  ],
  splits: SPLITS,
};

/** The mocked API: everything the shell and the page ask for; `opts` picks the state of the candidates and the datasets. */
function mockEvaluate(page, { datasets = datasetsFixture, candidates = candidatesFixture, delayCandidates = 0, failCandidates = false, failVersions = 0, postEvaluation = null } = {}) {
  let versionReads = 0;
  return page.route('http://api.test/**', async (route) => {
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
    if (p === '/api/v1/compute/machines') return json(route, { items: [] });
    if (p === '/api/v1/jobs' && m === 'GET') return json(route, { items: [], total: 0, nextCursor: null });
    if (p === '/api/v1/datasets') return json(route, { items: datasets });
    if (p === '/api/v1/datasets/ds_1/versions') {
      versionReads += 1;
      // The app retries a 500 twice, so the failing state needs the first three reads to fail before Retry can bring the page back.
      if (versionReads <= failVersions) return json(route, { code: 'http.500', detail: 'boom' }, 500);
      return json(route, { items: [version(2), version(1)] });
    }
    if (p === '/api/v1/datasets/ds_1/versions/dsv_2/health') return json(route, { state: 'ready', report: { summary: { warnings: 4 } } });
    if (p === '/api/v1/datasets/ds_1/versions/dsv_2/evaluations/candidates') {
      if (delayCandidates) await new Promise((resolve) => setTimeout(resolve, delayCandidates));
      if (failCandidates) return json(route, { code: 'http.500', detail: 'boom' }, 500);
      return json(route, candidates);
    }
    if (p === '/api/v1/runs' && m === 'GET') return json(route, { items: [], nextCursor: null });
    if (p === '/api/v1/datasets/ds_1/versions/dsv_2/evaluations' && m === 'POST') {
      posts.push({ key: route.request().headers()['idempotency-key'] ?? '', body: route.request().postDataJSON() });
      if (postEvaluation) return postEvaluation(route);
      return json(route, { code: 'http.409', title: 'Conflict', status: 409, detail: 'An evaluation is already running.' }, 409);
    }
    if (p === '/api/v1/catalog/training-contract') return json(route, contract);
    if (p === '/api/v1/catalog/training-models') return json(route, []);
    if (p === '/api/v1/models') return json(route, []);
    // The live streams are served as empty 200 event-streams (as e2e/tools.mjs does): a 503 here would log a console error on every page load.
    if (p.endsWith('/events') || p.endsWith('/job-updates')) return route.fulfill({ status: 200, contentType: 'text/event-stream', headers: { 'access-control-allow-origin': '*' }, body: '' });
    return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
  });
}

const browser = await launch();
const problems = [];
const posts = [];

async function shoot({ width = 1440, height = 1130, theme = 'light', path = '/tools/evaluate', quiet = false, waitNetwork = true, ...opts } = {}) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  page.on('console', (m) => m.type() === 'error' && !quiet && problems.push('console: ' + m.text()));
  await page.addInitScript(() => localStorage.setItem('onboarding_done', '1'));
  await page.route('**/config.json', (r) => json(r, { apiBaseUrl: 'http://api.test' }));
  mockEvaluate(page, opts);
  await page.emulateMedia({ colorScheme: theme });
  await page.goto(`${APP}${path}`);
  // The loading state is watched while the datasets request is still pending, so it must not wait for the network to go idle.
  if (waitNetwork) {
    await page.waitForLoadState('networkidle').catch(() => undefined);
    await page.waitForTimeout(400);
  }
  return page;
}

const check = (name, ok, detail) => {
  if (!ok) problems.push(`${name}: ${detail}`);
};

// (a) no dataset in the address: the searchable list, no model step, the start off.
{
  const page = await shoot({});
  await page.getByRole('searchbox', { name: 'Search datasets' }).waitFor();
  check('list shows the two ready rows as links', (await page.locator('a.train-ds-row').count()) === 2, `found ${await page.locator('a.train-ds-row').count()}`);
  check('the processing row is shown but not a link', (await page.locator('.train-ds-row-off').count()) === 1, 'the processing row is missing');
  check('start is off with no dataset', await page.getByRole('button', { name: 'Start evaluation', exact: true }).isDisabled(), 'the start is enabled');
  // Exact, so it matches the summary's "Choose a dataset" row and not the start hint "Choose a dataset first."
  check('the summary says to choose a dataset', (await page.getByRole('region', { name: 'Summary' }).getByText('Choose a dataset', { exact: true }).count()) === 1, 'the summary line is missing');
  check('the summary says to choose a model', (await page.getByRole('region', { name: 'Summary' }).getByText('Choose a model', { exact: true }).count()) === 1, 'the model line is missing');
  check('there is no model step yet', (await page.getByRole('heading', { level: 2, name: 'Model and images to score' }).count()) === 0, 'the model step is shown');
  for (const theme of ['light', 'dark']) {
    for (const [width, height] of [[1440, 1130], [1280, 1000], [390, 844]]) {
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ colorScheme: theme });
      await page.waitForTimeout(100);
      await page.screenshot({ path: `e2e/out/tool-evaluate-nodataset-${theme}-${width}.png` });
    }
  }
  await page.close();
}

// (b) the filled state at each size in both themes, and the checks that go with it.
for (const [width, height] of [[1440, 1130], [1280, 1000], [390, 844]]) {
  for (const theme of ['light', 'dark']) {
    const page = await shoot({ width, height, theme, path: '/tools/evaluate?dataset=ds_1&version=dsv_2' });
    await page.getByRole('radio', { name: /yolo26s/ }).first().waitFor();
    await page.screenshot({ path: `e2e/out/tool-evaluate-filled-${theme}-${width}.png` });
    if (width === 1440 && theme === 'light') {
      check('the chosen view names the dataset and its version', (await page.getByRole('region', { name: 'Dataset' }).getByText('segment_sample_DATA').count()) === 1, 'the name is missing');
      check('the version select offers the ready versions', (await page.getByRole('combobox', { name: 'Version' }).count()) === 1, 'the version select is missing');
      check('the fact line carries the counts and the size', (await page.getByText('492 images, 2 classes, 5.7 MB').count()) === 1, 'the fact line is missing');
      check('the health warnings show with See health', (await page.getByText('4 warnings').count()) === 1 && (await page.getByRole('link', { name: 'See health' }).count()) === 1, 'the health line is missing');
      check('the evaluable models are the radios', (await page.getByRole('radiogroup', { name: 'Model to evaluate' }).getByRole('radio').count()) === 2, 'the radios are missing');
      check('the first evaluable model is chosen', await page.getByRole('radio', { name: /yolo26s/ }).first().isChecked(), 'the first model is not checked');
      const overlapSub = (await (await page.getByRole('radio', { name: /yolo26n/ }).first()).locator('.ev-tool-card-sub').textContent()) ?? '';
      check('the overlap line is on the card', overlapSub.includes('2 of 4 classes match'), 'the overlap line is missing');
      const runSub = (await (await page.getByRole('radio', { name: /yolo26s/ }).first()).locator('.ev-tool-card-sub').textContent()) ?? '';
      check('the card sub line ends with the run id', runSub.includes('run 1e6a9c2f') && !runSub.includes('run_20261224'), `sub is ${runSub}`);
      check('the listed note is there', (await page.getByText('Models with no class in common with this dataset are listed as unavailable.').count()) === 1, 'the note is missing');
      check('the image-set cards carry the counts', (await page.getByRole('radiogroup', { name: 'Images to score' }).getByRole('radio').count()) === 3, 'the image cards are missing');
      check('the same-video note shows under the image sets', (await page.locator('p.ev-note[role="status"]', { hasText: 'This version comes from the same video the model trained on' }).count()) === 1, 'the note is missing');
      check('the summary rows are filled', (await page.getByRole('region', { name: 'Summary' }).getByText('segment_sample_DATA v2').count()) === 1, 'the dataset row is missing');
      check('the summary names the model with its training score', (await page.getByRole('region', { name: 'Summary' }).getByText('yolo26s, training mAP50-95 0.61').count()) === 1, 'the model row is missing');
      check('the summary says where the pick runs', (await page.getByRole('region', { name: 'Summary' }).getByText('Your machine').count()) === 1, 'the runs-on row is missing');
      check('the start is on with a version chosen', await page.getByRole('button', { name: 'Start evaluation', exact: true }).isEnabled(), 'the start is disabled');
      check('the hint is the mock one', (await page.getByText('You can leave this page. The run shows in Runs.').count()) === 1, 'the hint is missing');
      check('the recent evaluations card offers All runs', (await page.getByRole('region', { name: 'Recent evaluations' }).getByRole('link', { name: 'All runs' }).count()) === 1, 'the link is missing');
      // The models that cannot be evaluated sit behind the counted disclosure, with the API reason.
      await page.getByRole('button', { name: /^Show 3 models that cannot be evaluated$/ }).click();
      check('the blocked models show with their reasons', (await page.getByRole('list', { name: 'Models that cannot be evaluated' }).getByRole('listitem').count()) === 3, 'the blocked list is missing');
      await page.screenshot({ path: 'e2e/out/tool-evaluate-filled-blocked-light-1440.png' });
    }
    await page.close();
  }
}

// (c) Start posts once with an Idempotency-Key; the 409 is shown as an alert in the API's words.
{
  // quiet: the refused start is the state under test, so its console error is expected noise.
  const page = await shoot({ path: '/tools/evaluate?dataset=ds_1&version=dsv_2', quiet: true });
  await page.getByRole('radio', { name: /yolo26s/ }).first().waitFor();
  await page.getByRole('button', { name: 'Start evaluation', exact: true }).click();
  await page.getByRole('alert').waitFor({ timeout: 8000 });
  check('the 409 shows as an alert', (await page.getByRole('alert').getByText('An evaluation is already running.').count()) === 1, 'the alert is missing');
  check('start posts once', posts.length === 1, `posted ${posts.length} times`);
  check('the post carries an Idempotency-Key', posts[0]?.key !== '', 'no key');
  check('the post carries the model and the split', posts[0]?.body?.modelRunId === 'run_20261224_1e6a9c2f' && posts[0]?.body?.split === 'val', `body is ${JSON.stringify(posts[0]?.body)}`);
  check('the start is usable again after the refusal', await page.getByRole('button', { name: 'Start evaluation', exact: true }).isEnabled(), 'the start is disabled');
  for (const theme of ['light', 'dark']) {
    for (const [width, height] of [[1440, 1130], [1280, 1000], [390, 844]]) {
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ colorScheme: theme });
      await page.waitForTimeout(100);
      await page.screenshot({ path: `e2e/out/tool-evaluate-refused-${theme}-${width}.png` });
    }
  }
  await page.close();
}

// (d) a successful start goes to the Runs page, filtered to the evaluations of the dataset.
{
  const page = await shoot({
    path: '/tools/evaluate?dataset=ds_1&version=dsv_2',
    postEvaluation: (route) => json(route, { evaluationId: 'ev_new', state: 'QUEUED', percent: 0, placement: 'cloud', split: 'val', createdAt: '2026-12-20T00:00:00Z', versionId: 'dsv_2', classes: [], model: { baseModel: 'yolo26s', runId: 'train-a', task: 'detect' }, document: null }, 202),
  });
  await page.getByRole('radio', { name: /yolo26s/ }).first().waitFor();
  await page.getByRole('button', { name: 'Start evaluation', exact: true }).click();
  await page.waitForFunction(() => location.pathname === '/runs', undefined, { timeout: 10000 });
  const search = new URL(page.url()).searchParams;
  check('start lands on Runs filtered to the evaluations', search.get('kind') === 'evaluation' && search.get('dataset') === 'ds_1', `search is ${page.url()}`);
  await page.close();
}

// (e) the loading state of the model step.
{
  const page = await shoot({ path: '/tools/evaluate?dataset=ds_1&version=dsv_2', delayCandidates: 2000, waitNetwork: false });
  await page.getByRole('status', { name: 'Loading your models' }).waitFor();
  for (const theme of ['light', 'dark']) {
    for (const [width, height] of [[1440, 1130], [1280, 1000], [390, 844]]) {
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ colorScheme: theme });
      await page.waitForTimeout(100);
      await page.screenshot({ path: `e2e/out/tool-evaluate-loading-${theme}-${width}.png` });
    }
  }
  await page.close();
}

// (f) no models at all: the empty state with the Train link.
{
  const page = await shoot({ path: '/tools/evaluate?dataset=ds_1&version=dsv_2', candidates: { models: [], splits: SPLITS } });
  await page.getByText('You have no trained model yet.').waitFor();
  check('the empty state points to Train', (await page.getByRole('link', { name: 'Train a model on this version' }).count()) === 1, 'the Train link is missing');
  check('the start is off with no model', await page.getByRole('button', { name: 'Start evaluation', exact: true }).isDisabled(), 'the start is enabled');
  for (const theme of ['light', 'dark']) {
    for (const [width, height] of [[1440, 1130], [1280, 1000], [390, 844]]) {
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ colorScheme: theme });
      await page.waitForTimeout(100);
      await page.screenshot({ path: `e2e/out/tool-evaluate-nomodels-${theme}-${width}.png` });
    }
  }
  await page.close();
}

// (g) the versions request failing: the step says so with Retry, and Retry brings the page back.
{
  // quiet: the failing versions request is the state under test, so its console errors are expected noise.
  const page = await shoot({ path: '/tools/evaluate?dataset=ds_1&version=dsv_2', failVersions: 3, quiet: true });
  await page.locator('.train-step-error[role="alert"]').waitFor();
  check('the failing versions show the alert with Retry', (await page.getByRole('button', { name: 'Retry' }).count()) === 1, 'the retry is missing');
  for (const theme of ['light', 'dark']) {
    for (const [width, height] of [[1440, 1130], [1280, 1000], [390, 844]]) {
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ colorScheme: theme });
      await page.waitForTimeout(100);
      await page.screenshot({ path: `e2e/out/tool-evaluate-versions-error-${theme}-${width}.png` });
    }
  }
  await page.getByRole('button', { name: 'Retry' }).click();
  await page.getByRole('radiogroup', { name: 'Model to evaluate' }).waitFor();
  check('Retry brings the page back', (await page.getByRole('radiogroup', { name: 'Model to evaluate' }).getByRole('radio').count()) === 2, 'the models are missing');
  await page.close();
}

// (h) the old start address ends here, keeping the dataset, the version and the from.
{
  const page = await shoot({ path: '/datasets/ds_1/dsv_2/evaluate-model?from=ev_old' });
  await page.waitForFunction(() => location.pathname === '/tools/evaluate', undefined, { timeout: 10000 });
  const search = new URL(page.url()).searchParams;
  check('the old address keeps its search', search.get('dataset') === 'ds_1' && search.get('version') === 'dsv_2' && search.get('from') === 'ev_old', `search is ${page.url()}`);
  check('the old address opens the Evaluate tool', (await page.getByRole('heading', { level: 1, name: 'Evaluate a model' }).count()) === 1, 'the heading is missing');
  await page.close();
}

fs.mkdirSync(SHOTS, { recursive: true });
for (const f of fs.readdirSync('e2e/out')) {
  if (/^tool-evaluate-.*\.png$/.test(f)) fs.copyFileSync(`e2e/out/${f}`, `${SHOTS}/${f}`);
}

console.log('problems:', problems.length ? problems.slice(0, 5) : 'none');
await browser.close();
process.exit(problems.length ? 1 : 0);
