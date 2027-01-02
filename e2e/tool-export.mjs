// Screenshots and checks of the Export tool page (#837, workspace#837): the shared tool layout at /tools/export —
// the dataset step (the searchable list, or the chosen dataset with its version), the format step, the summary with
// the start button, and the recent exports table — plus the old address redirecting here with its search kept.
// The API is mocked in this file; files land in e2e/out/tool-export-*.png and are copied to SHOTS_DIR.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { launch } from './browser.mjs';

const APP = process.env.APP ?? 'http://localhost:5173';
// The acceptance screenshots the brief names; no machine-specific path is committed, so it is derived from this file.
const SHOTS = process.env.SHOTS_DIR ?? fileURLToPath(new URL('../../../.qwen/acceptance/837-screens/', import.meta.url));

const json = (route, body, status = 200, headers = {}) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });

/** The datasets the first step lists: two ready, one still processing (the shape of e2e/tools.mjs). */
const datasetsFixture = [
  { datasetId: 'ds_1', name: 'segment_sample_DATA', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-20T00:00:00Z', sourceJobIds: ['1003'], sourceVideo: 'witcher.mp4', jobDeleted: false, jobName: 'test_with_multi', versionCount: 2, frameCount: 492, classCounts: { car: 400, person: 92 }, classColors: {}, outputsCount: 1, sizeBytes: 5969396, newestVersion: { versionId: 'dsv_2', jobId: '1003', datasetId: 'ds_1', number: 2, name: 'v2', notes: '', createdAt: '2026-12-20T00:00:00Z', source: 'draft', state: 'ready', error: null, frameCount: 492, classCounts: { car: 400 }, split: { train: 400, val: 92 }, sizeBytes: 5969396 } },
  { datasetId: 'ds_2', name: 'test_with_multi', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-20T00:00:00Z', sourceJobIds: ['1005'], sourceVideo: 'acceptance.mp4', jobDeleted: false, jobName: 'acceptance-583-publish', versionCount: 1, frameCount: 419, classCounts: { car: 250 }, classColors: {}, outputsCount: 1, sizeBytes: 2097152, newestVersion: { versionId: 'dsv_2', jobId: '1005', datasetId: 'ds_2', number: 1, name: 'v1', notes: '', createdAt: '2026-12-20T00:00:00Z', source: 'draft', state: 'ready', error: null, frameCount: 419, classCounts: { car: 250 }, split: { train: 350, val: 69 }, sizeBytes: 2097152 } },
  { datasetId: 'ds_3', name: 'processing_data', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-20T00:00:00Z', sourceJobIds: [], sourceVideo: null, jobDeleted: false, jobName: null, versionCount: 1, frameCount: 100, classCounts: { car: 50 }, classColors: {}, outputsCount: 0, sizeBytes: 0, newestVersion: { versionId: 'dsv_3', jobId: null, datasetId: 'ds_3', number: 1, name: 'v1', notes: '', createdAt: '2026-12-20T00:00:00Z', source: 'draft', state: 'processing', error: null, frameCount: 100, classCounts: { car: 50 }, split: null, sizeBytes: 0 } },
];

const version = (number) => ({ versionId: `dsv_${number}`, jobId: '1003', datasetId: 'ds_1', number, name: `v${number}`, notes: '', createdAt: '2026-12-20T00:00:00Z', source: 'draft', state: 'ready', error: null, frameCount: 492, classCounts: { car: 400, person: 92 }, split: { train: 400, val: 92 }, sizeBytes: 5969396 });

/** One finished export of ds_1 v2, for the states that have something to show. */
const exportOutput = (over = {}) => ({ outputId: 'exp_1', tool: 'export', kind: 'export', jobId: '1003', versionId: 'dsv_2', settings: { format: 'yolo', includeFrames: false }, state: 'COMPLETED', percent: 100, createdAt: '2026-12-20T00:00:00Z', endedAt: '2026-12-20T00:05:00Z', error: null, result: { downloadPath: '/api/v1/datasets/ds_1/exports/exp_1/download' }, ...over });

/** The mocked API: everything the shell and the page ask for; `opts` picks the state of the outputs and the datasets. */
function mockExport(page, { datasets = datasetsFixture, failDatasets = false, delayDatasets = 0, failVersions = 0, outputs = [] } = {}) {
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
    if (p === '/api/v1/datasets') {
      if (failDatasets) return json(route, { code: 'http.500', detail: 'boom' }, 500);
      if (delayDatasets) await new Promise((resolve) => setTimeout(resolve, delayDatasets));
      return json(route, { items: datasets });
    }
    if (p === '/api/v1/datasets/ds_1/versions') {
      versionReads += 1;
      // The app retries a 500 twice, so the failing state needs the first three reads to fail before Retry can bring the page back.
      if (versionReads <= failVersions) return json(route, { code: 'http.500', detail: 'boom' }, 500);
      return json(route, { items: [version(2), version(1)] });
    }
    if (p === '/api/v1/datasets/ds_1/versions/dsv_2/outputs') return json(route, { items: outputs });
    if (p === '/api/v1/datasets/ds_1/versions/dsv_2/health') return json(route, { state: 'ready', report: { summary: { warnings: 4 } } });
    if (p === '/api/v1/runs' && m === 'GET') return json(route, { items: [], nextCursor: null });
    if (p === '/api/v1/catalog/training-contract') return json(route, { tasks: [], families: [] });
    if (p === '/api/v1/catalog/training-models') return json(route, []);
    if (p === '/api/v1/models') return json(route, []);
    // The live streams are served as empty 200 event-streams (as e2e/tools.mjs does): a 503 here would log a console error on every page load.
    if (p.endsWith('/events') || p.endsWith('/job-updates')) return route.fulfill({ status: 200, contentType: 'text/event-stream', headers: { 'access-control-allow-origin': '*' }, body: '' });
    return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
  });
}

const browser = await launch();
const problems = [];

async function shoot({ width = 1440, height = 1130, theme = 'light', path = '/tools/export', quiet = false, waitNetwork = true, ...opts } = {}) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  page.on('console', (m) => m.type() === 'error' && !quiet && problems.push('console: ' + m.text()));
  await page.addInitScript(() => localStorage.setItem('onboarding_done', '1'));
  await page.route('**/config.json', (r) => json(r, { apiBaseUrl: 'http://api.test' }));
  mockExport(page, opts);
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

// (a) no dataset in the address: the searchable list, the inert format step, the start off.
{
  const page = await shoot({});
  await page.getByRole('searchbox', { name: 'Search datasets' }).waitFor();
  check('list shows the two ready rows as links', (await page.locator('a.train-ds-row').count()) === 2, `found ${await page.locator('a.train-ds-row').count()}`);
  check('the processing row is shown but not a link', (await page.locator('.train-ds-row-off').count()) === 1, 'the processing row is missing');
  check('start is off with no dataset', await page.getByRole('button', { name: 'Export', exact: true }).isDisabled(), 'the start is enabled');
  // Exact, so it matches the summary's "Choose a dataset" row and not the start hint "Choose a dataset first."
  check('the summary says to choose a dataset', (await page.getByRole('region', { name: 'Summary' }).getByText('Choose a dataset', { exact: true }).count()) === 1, 'the summary line is missing');
  check('the format step is inert', await page.getByRole('radio', { name: /YOLO/ }).isDisabled(), 'the formats are enabled');
  await page.getByRole('searchbox', { name: 'Search datasets' }).fill('acceptance');
  await page.waitForTimeout(150);
  check('search narrows the list', (await page.locator('a.train-ds-row').count()) === 1, `found ${await page.locator('a.train-ds-row').count()}`);
  await page.close();
}

// (b) the filled state at each size in both themes, and the checks that go with it.
for (const [width, height] of [[1440, 1130], [1280, 1000], [390, 844]]) {
  for (const theme of ['light', 'dark']) {
    const page = await shoot({ width, height, theme, path: '/tools/export?dataset=ds_1&version=dsv_2', outputs: [exportOutput()] });
    await page.getByRole('radio', { name: /YOLO/ }).waitFor();
    await page.screenshot({ path: `e2e/out/tool-export-filled-${theme}-${width}.png` });
    if (width === 1440 && theme === 'light') {
      check('the chosen view names the dataset and its version', (await page.getByRole('region', { name: 'Dataset' }).getByText('segment_sample_DATA').count()) === 1, 'the name is missing');
      check('the version select offers the ready versions', (await page.getByRole('combobox', { name: 'Version' }).count()) === 1, 'the version select is missing');
      check('the fact line carries the counts and the size', (await page.getByText('492 images, 2 classes, 5.7 MB').count()) === 1, 'the fact line is missing');
      check('the health warnings show with See health', (await page.getByText('4 warnings').count()) === 1 && (await page.getByRole('link', { name: 'See health' }).count()) === 1, 'the health line is missing');
      check('the summary rows are filled', (await page.getByRole('region', { name: 'Summary' }).getByText('segment_sample_DATA v2').count()) === 1, 'the dataset row is missing');
      check('the start is on with a version chosen', await page.getByRole('button', { name: 'Export', exact: true }).isEnabled(), 'the start is disabled');
      check('the hint is the mock one', (await page.getByText('The file appears in Runs when it is ready.').count()) === 1, 'the hint is missing');
      check('the recent exports card offers All runs', (await page.getByRole('region', { name: 'Recent exports' }).getByRole('link', { name: 'All runs' }).count()) === 1, 'the link is missing');
    }
    await page.close();
  }
}

// (c) Start posts once with an Idempotency-Key and lands on the Runs page with the new run on top.
{
  const page = await shoot({ path: '/tools/export?dataset=ds_1&version=dsv_2' });
  const posts = [];
  await page.route('http://api.test/api/v1/datasets/ds_1/versions/dsv_2/exports', async (route) => {
    posts.push(route.request().headers()['idempotency-key'] ?? '');
    return json(route, exportOutput({ state: 'RUNNING', percent: 0, endedAt: null, result: null }), 202);
  });
  await page.getByRole('radio', { name: /YOLO/ }).waitFor();
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await page.waitForFunction(() => location.pathname === '/runs', undefined, { timeout: 10000 });
  check('start posts once', posts.length === 1, `posted ${posts.length} times`);
  check('the post carries an Idempotency-Key', posts[0] !== '', 'no key');
  const search = new URL(page.url()).searchParams;
  check('the runs page is filtered to the exports of the dataset', search.get('kind') === 'export' && search.get('dataset') === 'ds_1', `search is ${page.url()}`);
  await page.close();
}

// (d) ?from= seeds the form from that output.
{
  const page = await shoot({ path: '/tools/export?dataset=ds_1&version=dsv_2&from=exp_old', outputs: [exportOutput({ outputId: 'exp_new', settings: { format: 'voc', includeFrames: true } }), exportOutput({ outputId: 'exp_old', settings: { format: 'coco', includeFrames: false } })] });
  await page.getByRole('radio', { name: /COCO JSON/ }).waitFor();
  check('the ?from= output format is checked', await page.getByRole('radio', { name: /COCO JSON/ }).isChecked(), 'the format is not the ?from= one');
  check('the ?from= output frames are not', !(await page.getByRole('checkbox', { name: 'Include the images cut from the video' }).isChecked()), 'the checkbox is checked');
  await page.close();
}

// (e) a running export blocks the start; a failed one shows its reason.
{
  const page = await shoot({ path: '/tools/export?dataset=ds_1&version=dsv_2', outputs: [exportOutput({ state: 'RUNNING', percent: 42, endedAt: null, result: null })] });
  await page.getByRole('progressbar').waitFor();
  check('a running export disables the start', await page.getByRole('button', { name: 'Export', exact: true }).isDisabled(), 'the start is enabled');
  for (const theme of ['light', 'dark']) {
    for (const [width, height] of [[1440, 1130], [1280, 1000], [390, 844]]) {
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ colorScheme: theme });
      await page.waitForTimeout(200);
      await page.screenshot({ path: `e2e/out/tool-export-running-${theme}-${width}.png` });
    }
  }
  await page.close();
}
{
  const page = await shoot({ path: '/tools/export?dataset=ds_1&version=dsv_2', outputs: [exportOutput({ state: 'FAILED', error: 'The export worker crashed.', endedAt: null, result: null })] });
  await page.getByRole('alert').waitFor();
  check('the failed export shows its reason', (await page.getByRole('alert').getByText('The export worker crashed.').count()) === 1, 'the reason is missing');
  check('the start is on again after a failure', await page.getByRole('button', { name: 'Export', exact: true }).isEnabled(), 'the start is disabled');
  for (const theme of ['light', 'dark']) {
    for (const [width, height] of [[1440, 1130], [1280, 1000], [390, 844]]) {
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ colorScheme: theme });
      await page.waitForTimeout(200);
      await page.screenshot({ path: `e2e/out/tool-export-failed-${theme}-${width}.png` });
    }
  }
  await page.close();
}

// (f) the loading and the failing states of the first step.
{
  const page = await shoot({ delayDatasets: 2000, waitNetwork: false });
  await page.getByRole('status', { name: 'Loading datasets' }).waitFor();
  for (const theme of ['light', 'dark']) {
    for (const [width, height] of [[1440, 1130], [1280, 1000], [390, 844]]) {
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ colorScheme: theme });
      await page.waitForTimeout(100);
      await page.screenshot({ path: `e2e/out/tool-export-loading-${theme}-${width}.png` });
    }
  }
  await page.close();
}
{
  // quiet: the failing datasets request is the state under test, so its console errors are expected noise (as e2e/tools.mjs does).
  const page = await shoot({ failDatasets: true, quiet: true });
  await page.locator('.train-step-error[role="alert"]').waitFor();
  check('the failing list says so with Retry', (await page.getByRole('button', { name: 'Retry' }).count()) === 1, 'the retry is missing');
  for (const theme of ['light', 'dark']) {
    for (const [width, height] of [[1440, 1130], [1280, 1000], [390, 844]]) {
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ colorScheme: theme });
      await page.waitForTimeout(100);
      await page.screenshot({ path: `e2e/out/tool-export-error-${theme}-${width}.png` });
    }
  }
  await page.close();
}

// (g) the old address ends here, keeping the dataset, the version and the from.
{
  const page = await shoot({ path: '/datasets/ds_1/dsv_2/export?from=exp_old' });
  await page.waitForFunction(() => location.pathname === '/tools/export', undefined, { timeout: 10000 });
  const search = new URL(page.url()).searchParams;
  check('the old address keeps its search', search.get('dataset') === 'ds_1' && search.get('version') === 'dsv_2' && search.get('from') === 'exp_old', `search is ${page.url()}`);
  check('the old address opens the export page', (await page.getByRole('heading', { level: 1, name: 'Export' }).count()) === 1, 'the heading is missing');
  await page.close();
}

// (h) the empty list state.
{
  const page = await shoot({ datasets: [] });
  await page.getByText('Publish a job to make your first dataset.').waitFor();
  await page.screenshot({ path: 'e2e/out/tool-export-empty-light-1440.png' });
  await page.close();
}

// (i) the versions request failing: the step says so with Retry, and Retry brings the page back.
{
  // quiet: the failing versions request is the state under test, so its console errors are expected noise.
  const page = await shoot({ path: '/tools/export?dataset=ds_1&version=dsv_2', failVersions: 3, quiet: true });
  await page.locator('.train-step-error[role="alert"]').waitFor();
  check('the failing versions show the alert with Retry', (await page.getByRole('button', { name: 'Retry' }).count()) === 1, 'the retry is missing');
  for (const theme of ['light', 'dark']) {
    for (const [width, height] of [[1440, 1130], [1280, 1000], [390, 844]]) {
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ colorScheme: theme });
      await page.waitForTimeout(100);
      await page.screenshot({ path: `e2e/out/tool-export-versions-error-${theme}-${width}.png` });
    }
  }
  await page.getByRole('button', { name: 'Retry' }).click();
  await page.getByRole('radio', { name: /YOLO/ }).waitFor();
  check('Retry brings the page back', await page.getByRole('button', { name: 'Export', exact: true }).isEnabled(), 'the start is disabled');
  await page.close();
}

fs.mkdirSync(SHOTS, { recursive: true });
for (const f of fs.readdirSync('e2e/out')) {
  if (/^tool-export-.*\.png$/.test(f)) fs.copyFileSync(`e2e/out/${f}`, `${SHOTS}/${f}`);
}

console.log('problems:', problems.length ? problems.slice(0, 5) : 'none');
await browser.close();
process.exit(problems.length ? 1 : 0);
