// The Runs tab of the dataset page (#836): the runs table of this dataset, all versions, with the link to the same
// filter on /runs, in light and dark at 1440, 1280 and 390. The API is mocked in this file, so nothing needs
// signing in; the app must be running (APP). Screenshots land in e2e/out/ and, when SHOTS_DIR is set, there too.
// Run with: node e2e/dataset-runs.mjs.
import fs from 'node:fs';
import { launch } from './browser.mjs';

const APP = process.env.APP ?? 'http://localhost:5350';
const SHOTS = process.env.SHOTS_DIR ?? '';
fs.mkdirSync('e2e/out', { recursive: true });
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

const problems = [];
const browser = await launch();

const json = (route, body, status = 200, headers = {}) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });

const daysAgo = (n) => new Date(Date.now() - n * 86_400_000).toISOString();

const FIX = new URL('../src/test/fixtures/', import.meta.url);
const contractFixture = JSON.parse(fs.readFileSync(new URL('training-contract.json', FIX), 'utf8'));
const modelsFixture = JSON.parse(fs.readFileSync(new URL('training-models.json', FIX), 'utf8'));
const comparisonFixture = JSON.parse(fs.readFileSync(new URL('training-comparison.json', FIX), 'utf8'));

const VERSIONS = [
  { versionId: 'dsv_2', jobId: '1001', datasetId: 'ds_1', number: 2, name: 'v2', notes: '', createdAt: daysAgo(5), source: 'draft', state: 'ready', error: null, frameCount: 120, classCounts: { car: 30 }, classColors: null, classNames: null, split: { train: 90, val: 30 }, sizeBytes: 1 },
  { versionId: 'dsv_1', jobId: '1001', datasetId: 'ds_1', number: 1, name: 'v1', notes: '', createdAt: daysAgo(10), source: 'draft', state: 'ready', error: null, frameCount: 100, classCounts: { car: 25 }, classColors: null, classNames: null, split: { train: 75, val: 25 }, sizeBytes: 1 },
];

/** One row of the runs list, as the API carries it; the training ones can be ticked for the comparison. */
function runRow(over) {
  return {
    runId: 'run-0', jobId: '1001', jobName: 'yolo26n', kind: 'tracking', state: 'COMPLETED', percent: 100, stage: null, error: null, ended: true, cancellable: false, title: '',
    datasetId: 'ds_1', datasetName: 'segment_sample_DATA', versionId: 'dsv_1', versionName: 'v1', task: null, score: null, scoreName: null,
    placement: null, trainingRunId: null, evaluationId: null, exportId: null, predictionId: null,
    startedAt: daysAgo(4), finishedAt: daysAgo(4), queuedAt: null, currentFrame: null, totalFrames: null, queuePosition: null,
    ...over,
  };
}

/** The rows of the "rows" state: a running tracking, two finished training of one version, one of another, a failed evaluation, a finished export, and one of another dataset. */
const ROWS = [
  runRow({ runId: 'run-track-1', kind: 'tracking', state: 'RUNNING', percent: 42, ended: false, cancellable: false, finishedAt: null, currentFrame: 176, totalFrames: 419, startedAt: new Date(Date.now() - 12 * 60_000).toISOString() }),
  runRow({ runId: 'tr-a', kind: 'training', trainingRunId: 'tr-a', task: 'detect', score: 0.5, scoreName: 'mAP50-95', startedAt: daysAgo(6), finishedAt: daysAgo(6) }),
  runRow({ runId: 'tr-b', kind: 'training', trainingRunId: 'tr-b', task: 'detect', score: 0.71, scoreName: 'mAP50-95', startedAt: daysAgo(5), finishedAt: daysAgo(5) }),
  runRow({ runId: 'tr-c', kind: 'training', trainingRunId: 'tr-c', task: 'detect', versionId: 'dsv_2', versionName: 'v2', startedAt: daysAgo(4), finishedAt: daysAgo(4) }),
  runRow({ runId: 'run-eval-failed', kind: 'evaluation', state: 'FAILED', error: 'out of memory', task: 'detect', startedAt: daysAgo(3), finishedAt: daysAgo(3) }),
  runRow({ runId: 'run-export-done', kind: 'export', exportId: 'exp_1', startedAt: daysAgo(2), finishedAt: daysAgo(2) }),
  runRow({ runId: 'run-other-dataset', datasetId: 'ds_2', datasetName: 'test_with_multi', versionId: 'dsv_2', versionName: 'v1', startedAt: daysAgo(1), finishedAt: daysAgo(1) }),
];

/** The mocked API: the dataset with its versions, the runs list filtered and paged the way the API does, and the shell. */
function mockApi(page, { runs = ROWS, failFirst = 0, delayRuns = 0, runsCalls = [] } = {}) {
  let failsLeft = failFirst;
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
    if (p === '/api/v1/me/job-updates') return route.fulfill({ status: 200, contentType: 'text/event-stream', headers: { 'access-control-allow-origin': '*' }, body: '' });
    if (p === '/api/v1/runs') {
      runsCalls.push(url);
      if (failsLeft > 0) {
        failsLeft--;
        return json(route, { code: 'http.500', detail: 'boom' }, 500);
      }
      if (delayRuns) await new Promise((resolve) => setTimeout(resolve, delayRuns));
      const datasetId = url.searchParams.get('datasetId');
      const limit = Number(url.searchParams.get('limit') ?? '30');
      const cursor = Number(url.searchParams.get('cursor') ?? '0');
      const items = runs.filter((one) => !datasetId || one.datasetId === datasetId);
      return json(route, { items: items.slice(cursor, cursor + limit), nextCursor: cursor + limit < items.length ? String(cursor + limit) : null });
    }
    if (p === '/api/v1/datasets') return json(route, { items: [] });
    if (p === '/api/v1/datasets/ds_1') return json(route, { datasetId: 'ds_1', name: 'segment_sample_DATA', createdAt: daysAgo(20), updatedAt: daysAgo(5), sourceJobIds: ['1001'], sourceVideo: 'witcher.mp4', jobDeleted: false, jobName: 'test_with_multi', versionCount: VERSIONS.length, newestVersion: VERSIONS[0], frameCount: 220, classCounts: { car: 55 }, classColors: null, outputsCount: 0, sizeBytes: 1048576, health: null, samples: null });
    if (p === '/api/v1/datasets/ds_1/versions') return json(route, { items: VERSIONS, nextCursor: null });
    if (/^\/api\/v1\/datasets\/ds_1\/versions\/[^/]+\/health$/.test(p)) return json(route, { state: 'none', percent: 0 });
    if (/^\/api\/v1\/datasets\/ds_1\/versions\/[^/]+\/outputs$/.test(p)) return json(route, { items: [], nextCursor: null });
    if (p === '/api/v1/compute/machines') return json(route, { items: [] });
    if (p === '/api/v1/jobs') return json(route, { items: [], total: 0, nextCursor: null });
    if (p === '/api/v1/models') return json(route, []);
    // The tick boxes read the tier rule and the comparison page reads the contract, the catalogue and the comparison.
    if (p === '/api/v1/catalog/training-contract') return json(route, contractFixture);
    if (p === '/api/v1/catalog/training-models') return json(route, modelsFixture);
    if (p.endsWith('/training-comparison')) return json(route, comparisonFixture);
    return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
  });
}

const check = (name, ok, detail) => {
  if (!ok) problems.push(`${name}: ${detail}`);
};

const STATES = [
  ['rows', {}],
  ['empty', { runs: [] }],
  ['loading', { delayRuns: 1200 }],
  // The app retries a 500 twice, so the error state needs the first three requests to fail.
  ['error', { failFirst: 3 }],
  ['more', { runs: Array.from({ length: 35 }, (_, i) => runRow({ runId: `run-${i}`, kind: i % 2 === 0 ? 'tracking' : 'quality' })) }],
];

const SIZES = [
  ['1440', 1440, 1130],
  ['1280', 1280, 900],
  ['390', 390, 844],
];

async function shoot(state, { width, height, theme, ...mockOpts }, wait = 600) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  // The error state's own 500 is expected console noise; everything else is a problem.
  page.on('console', (msg) => msg.type() === 'error' && state !== 'error' && problems.push('console: ' + msg.text()));
  await page.addInitScript(() => localStorage.setItem('onboarding_done', '1'));
  await page.route('**/config.json', (r) => json(r, { apiBaseUrl: 'http://api.test' }));
  await mockApi(page, mockOpts);
  await page.emulateMedia({ colorScheme: theme });
  await page.goto(`${APP}/datasets/ds_1?tab=runs`);
  if (state !== 'loading') await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(wait);
  return page;
}

for (const theme of ['light', 'dark']) {
  for (const [label, width, height] of SIZES) {
    for (const [state, mockOpts] of STATES) {
      const page = await shoot(state, { width, height, theme, ...mockOpts }, state === 'loading' ? 350 : 600);
      if (state === 'rows') {
        check(`rows ${theme} ${label}: the table lists the dataset's runs`, (await page.locator('table.runs-table tbody tr').count()) === 6, `found ${await page.locator('table.runs-table tbody tr').count()} rows`);
        check(`rows ${theme} ${label}: the Dataset column is hidden`, (await page.locator('table.runs-table thead th').filter({ hasText: 'Dataset' }).count()) === 0, 'the Dataset column is shown');
        check(`rows ${theme} ${label}: the tab carries the count`, (await page.getByRole('tab', { name: /Runs/ }).textContent()).includes('6'), `tab text is ${await page.getByRole('tab', { name: /Runs/ }).textContent()}`);
        check(`rows ${theme} ${label}: the footnote counts the shown runs`, (await page.locator('.runs-shown').textContent()).includes('Showing 6 runs.'), 'the footnote is wrong');
      }
      if (state === 'empty') check(`empty ${theme} ${label}: the empty state`, (await page.getByText(/No runs yet\./).count()) === 1, 'the empty state is missing');
      if (state === 'loading') check(`loading ${theme} ${label}: the skeleton stands in`, (await page.locator('.skeleton-region').count()) >= 1, 'no skeleton');
      if (state === 'error') check(`error ${theme} ${label}: the error state`, (await page.locator('.ds-panel [role="alert"]').first().textContent().catch(() => ''))?.includes('The runs could not be loaded.'), 'the error state is missing');
      if (state === 'more') {
        check(`more ${theme} ${label}: the first page holds 30`, (await page.locator('table.runs-table tbody tr').count()) === 30, `found ${await page.locator('table.runs-table tbody tr').count()} rows`);
        check(`more ${theme} ${label}: the tab carries no count`, (await page.getByRole('tab', { name: /^Runs$/ }).count()) === 1, 'the tab shows a count');
        await page.getByRole('button', { name: 'Show more' }).click();
        await page.waitForTimeout(400);
        check(`more ${theme} ${label}: Load more brings the rest`, (await page.locator('table.runs-table tbody tr').count()) === 35, `found ${await page.locator('table.runs-table tbody tr').count()} rows`);
      }
      await page.screenshot({ path: `e2e/out/dataset-runs-${state}-${theme}-${width}.png` });
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/dataset-runs-${state}-${theme}-${width}.png` });
      if (state === 'error') {
        // The error state's Retry brings the rows back.
        await page.getByRole('button', { name: 'Retry' }).click();
        await page.waitForTimeout(400);
        check(`error ${theme} ${label}: Retry brings the rows`, (await page.locator('table.runs-table tbody tr').count()) === 6, `found ${await page.locator('table.runs-table tbody tr').count()} rows`);
      }
      await page.close();
    }
  }
}

// The request carries the dataset id and no version, and the link opens the same filter on /runs.
{
  const runsCalls = [];
  const page = await shoot('rows', { width: 1440, height: 1130, theme: 'light', runsCalls });
  await page.waitForSelector('table.runs-table tbody tr');
  const asked = runsCalls.at(-1);
  check('the request carries the dataset id', asked?.searchParams.get('datasetId') === 'ds_1', `asked ${asked?.search}`);
  check('the request carries no version', asked?.searchParams.get('version') === null, `asked ${asked?.search}`);
  check('the Open in Runs link carries the same filter', (await page.getByRole('link', { name: 'Open in Runs' }).getAttribute('href')) === '/runs?dataset=ds_1', `href is ${await page.getByRole('link', { name: 'Open in Runs' }).getAttribute('href')}`);
  // The address keeps the tab across a reload.
  await page.reload();
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(400);
  check('a reload keeps the Runs tab', page.url().includes('tab=runs') && (await page.getByRole('tab', { name: /Runs/ }).getAttribute('aria-selected')) === 'true', `url is ${page.url()}`);
  await page.close();
}

// The ticks live in the address as pick, and Compare opens the comparison.
{
  const page = await shoot('rows', { width: 1440, height: 1130, theme: 'light' });
  await page.waitForSelector('table.runs-table tbody tr');
  const boxes = page.locator('table.runs-table tbody input[type="checkbox"]');
  check('ticks only on the finished training runs', (await boxes.count()) === 3, `found ${await boxes.count()} tick boxes`);
  await boxes.nth(0).check();
  await boxes.nth(1).check();
  await page.waitForTimeout(200);
  check('the ticks are in the address', decodeURIComponent(page.url()).includes('pick=tr-a,tr-b'), `url is ${page.url()}`);
  const bar = page.getByRole('region', { name: 'Compare runs' });
  check('the bar counts two', ((await bar.textContent()) ?? '').includes('2 runs selected'), `bar text is ${await bar.textContent()}`);
  await page.getByRole('button', { name: 'Compare' }).click();
  await page.waitForFunction(() => location.pathname === '/runs/compare', null, { timeout: 10000 }).catch(() => undefined);
  check('Compare opens the comparison', page.url().includes('/runs/compare'), `url is ${page.url()}`);
  await page.close();
}

await browser.close();
console.log('problems:', problems.length ? problems.slice(0, 5) : 'none');
process.exit(problems.length ? 1 : 0);
