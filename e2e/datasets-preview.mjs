// The Datasets list with its preview (#834): the list with a row selected, the no-pictures state, the empty
// state and the error state, in light and dark at 1440x1130, 1280x800 and 390x844. The API is mocked here
// (the pictures are drawn as SVG by this script), so no backend and no sign-in are needed; the app must be
// running (APP, default http://localhost:5334). Screenshots land in SHOTS_DIR
// (default H:/occiptera-cv-workspace/.qwen/acceptance/834-screens/) as datasets-<state>-<theme>-<width>.png.
// Run with: node e2e/datasets-preview.mjs.
import fs from 'node:fs';
import { launch } from './browser.mjs';

const APP = process.env.APP ?? 'http://localhost:5334';
const SHOTS = process.env.SHOTS_DIR ?? 'H:/occiptera-cv-workspace/.qwen/acceptance/834-screens';
fs.mkdirSync(SHOTS, { recursive: true });

const problems = [];
const browser = await launch();

const json = (route, body, status = 200, headers = {}) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });

const daysAgo = (n) => new Date(Date.now() - n * 86_400_000).toISOString();

/** A picture of the size the boxes are drawn in, so the overlay's viewBox matches the image's own pixels. */
const picture = (fill) => `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="${fill}"/></svg>`;

const samples = (datasetId, frames) =>
  frames.map((frame, i) => ({
    frame,
    split: i % 2 === 0 ? 'train' : 'val',
    jobId: '1001',
    previewUrl: `/api/v1/preview/${datasetId}/${frame}`,
    boxes: [
      { classId: 0, className: 'car', box: [20 + i * 10, 30, 120, 80], outline: null },
      { classId: 1, className: 'truck', box: [180, 60, 90, 60], outline: null },
    ],
    findings: [],
  }));

const datasets = [
  {
    datasetId: 'ds_1', name: 'segment_sample_DATA', createdAt: daysAgo(20), updatedAt: daysAgo(5), sourceJobIds: ['1003'], sourceVideo: 'witcher.mp4',
    jobDeleted: false, jobName: 'test_with_multi', versionCount: 1, frameCount: 492, classCounts: { car: 400, truck: 120 }, classColors: { car: '#ef4444', truck: '#22c55e' },
    outputsCount: 18, sizeBytes: 5976883, health: { state: 'ready', warnings: 4, headline: null }, samples: samples('ds_1', [0, 1, 2, 3]),
    newestVersion: { versionId: 'dsv_1', jobId: '1003', datasetId: 'ds_1', number: 1, name: 'v1', notes: '', createdAt: daysAgo(5), source: 'draft', state: 'ready', error: null, frameCount: 492, classCounts: { car: 400, truck: 120 }, split: { train: 400, val: 92 }, sizeBytes: 5976883 },
  },
  {
    datasetId: 'ds_2', name: 'acceptance-583-publish', createdAt: daysAgo(21), updatedAt: daysAgo(6), sourceJobIds: ['1005'], sourceVideo: 'acceptance.mp4',
    jobDeleted: false, jobName: 'acceptance-583-publish', versionCount: 1, frameCount: 419, classCounts: { car: 250 }, classColors: { car: '#ef4444' },
    outputsCount: 3, sizeBytes: 2097152, health: { state: 'ready', warnings: 0, headline: null }, samples: samples('ds_2', [0, 1]),
    newestVersion: { versionId: 'dsv_2', jobId: '1005', datasetId: 'ds_2', number: 1, name: 'v1', notes: '', createdAt: daysAgo(6), source: 'draft', state: 'ready', error: null, frameCount: 419, classCounts: { car: 250 }, split: { train: 350, val: 69 }, sizeBytes: 2097152 },
  },
  {
    datasetId: 'ds_3', name: 'witchter_failed_data', createdAt: daysAgo(22), updatedAt: daysAgo(7), sourceJobIds: [], sourceVideo: null,
    jobDeleted: true, jobName: null, versionCount: 1, frameCount: 304, classCounts: { car: 100 }, classColors: null,
    outputsCount: 1, sizeBytes: null, health: null, samples: null,
    newestVersion: { versionId: 'dsv_3', jobId: '1006', datasetId: 'ds_3', number: 1, name: 'v1', notes: '', createdAt: daysAgo(7), source: 'draft', state: 'ready', error: null, frameCount: 304, classCounts: { car: 100 }, split: { train: 250, val: 54 }, sizeBytes: null },
  },
  {
    datasetId: 'ds_4', name: 'local_small_dataset', createdAt: daysAgo(23), updatedAt: daysAgo(8), sourceJobIds: ['1007'], sourceVideo: 'testset.mp4',
    jobDeleted: false, jobName: 'testset', versionCount: 1, frameCount: 207, classCounts: { car: 60 }, classColors: null,
    outputsCount: 33, sizeBytes: 1048576, health: null, samples: null,
    newestVersion: { versionId: 'dsv_4', jobId: '1007', datasetId: 'ds_4', number: 1, name: 'v1', notes: '', createdAt: daysAgo(8), source: 'draft', state: 'ready', error: null, frameCount: 207, classCounts: { car: 60 }, split: { train: 170, val: 37 }, sizeBytes: 1048576 },
  },
];

const runs = [
  { runId: 'tr-a', jobId: '1003', jobName: 'test_with_multi', kind: 'training', state: 'COMPLETED', percent: 100, ended: true, datasetId: 'ds_1', datasetName: 'segment_sample_DATA', versionId: 'dsv_1', versionName: 'v1', score: 0.712, scoreName: 'mAP50', startedAt: daysAgo(4), finishedAt: daysAgo(4) },
  { runId: 'tr-b', jobId: '1003', jobName: 'test_with_multi', kind: 'training', state: 'RUNNING', percent: 68, ended: false, datasetId: 'ds_1', datasetName: 'segment_sample_DATA', versionId: 'dsv_1', versionName: 'v1', score: null, startedAt: daysAgo(1) },
  { runId: 'tr-c', jobId: '1003', jobName: 'test_with_multi', kind: 'training', state: 'FAILED', percent: 0, ended: true, datasetId: 'ds_1', datasetName: 'segment_sample_DATA', versionId: 'dsv_1', versionName: 'v1', score: null, startedAt: daysAgo(2) },
  { runId: 'tr-d', jobId: '1003', jobName: 'test_with_multi', kind: 'training', state: 'COMPLETED', percent: 100, ended: true, datasetId: 'ds_1', datasetName: 'segment_sample_DATA', versionId: 'dsv_1', versionName: 'v1', score: 0.5, scoreName: 'mAP50-95', startedAt: daysAgo(6), finishedAt: daysAgo(6) },
  { runId: 'tr-e', jobId: '1005', jobName: 'acceptance-583-publish', kind: 'training', state: 'COMPLETED', percent: 100, ended: true, datasetId: 'ds_2', datasetName: 'acceptance-583-publish', versionId: 'dsv_2', versionName: 'v1', score: null, startedAt: daysAgo(3), finishedAt: daysAgo(3) },
];

/** The mocked API: the datasets, the runs filtered by dataset, and the pictures as SVG. */
function mockApi(page, { failDatasets = false, emptyDatasets = false } = {}) {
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
    if (p === '/api/v1/datasets') {
      if (failDatasets) return json(route, { code: 'http.500', detail: 'boom' }, 500);
      return json(route, { items: emptyDatasets ? [] : datasets });
    }
    // The dataset page the name link opens: one dataset, its versions, and the chosen version's health and outputs.
    const detail = p.match(/^\/api\/v1\/datasets\/([^/]+)$/);
    if (detail) {
      const d = datasets.find((x) => x.datasetId === detail[1]);
      return d ? json(route, d) : json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
    }
    const versions = p.match(/^\/api\/v1\/datasets\/([^/]+)\/versions$/);
    if (versions) {
      const d = datasets.find((x) => x.datasetId === versions[1]);
      return json(route, { items: d?.newestVersion ? [d.newestVersion] : [], nextCursor: null });
    }
    if (/^\/api\/v1\/datasets\/[^/]+\/versions\/[^/]+\/health$/.test(p)) return json(route, { state: 'none', percent: 0 });
    if (/^\/api\/v1\/datasets\/[^/]+\/versions\/[^/]+\/outputs$/.test(p)) return json(route, { items: [], nextCursor: null });
    // The Images tab of the dataset page asks for its gallery; this script checks the list and the preview, so an empty page is enough.
    if (/^\/api\/v1\/datasets\/[^/]+\/versions\/[^/]+\/images$/.test(p)) return json(route, { items: [], total: 0, nextCursor: null, filters: { splits: {}, classes: [], findings: { checked: true, message: null, truncated: false, items: [] } }, frame: { width: 320, height: 180 }, pictures: { available: true, message: null, reason: null }, indexTruncated: false, skippedFiles: 0, skippedLines: 0 });
    if (p === '/api/v1/runs') {
      const datasetId = url.searchParams.get('datasetId');
      const limit = Number(url.searchParams.get('limit') ?? '30');
      const items = runs.filter((run) => !datasetId || run.datasetId === datasetId).slice(0, limit);
      return json(route, { items, nextCursor: null });
    }
    if (p.startsWith('/api/v1/preview/')) return route.fulfill({ status: 200, contentType: 'image/svg+xml', headers: { 'access-control-allow-origin': '*' }, body: picture('#3b4252') });
    if (p === '/api/v1/compute/machines') return json(route, { items: [] });
    if (p === '/api/v1/jobs') return json(route, { items: [], total: 0, nextCursor: null });
    if (p === '/api/v1/models') return json(route, []);
    if (p === '/api/v1/me/job-updates') return route.fulfill({ status: 200, contentType: 'text/event-stream', headers: { 'access-control-allow-origin': '*' }, body: '' });
    return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
  });
}

const check = (name, ok, detail) => {
  if (!ok) problems.push(`${name}: ${detail}`);
};

async function shoot(state, { width, height, theme, ...mockOpts }, wait = 600) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  page.on('console', (m) => m.type() === 'error' && state !== 'error' && problems.push('console: ' + m.text()));
  await page.addInitScript(() => localStorage.setItem('onboarding_done', '1'));
  await page.route('**/config.json', (r) => json(r, { apiBaseUrl: 'http://api.test' }));
  await mockApi(page, mockOpts);
  await page.emulateMedia({ colorScheme: theme });
  await page.goto(`${APP}/datasets`);
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(wait);
  return page;
}

const SIZES = [
  ['1440', 1440, 1130],
  ['1280', 1280, 800],
  ['390', 390, 844],
];

for (const theme of ['light', 'dark']) {
  for (const [label, width, height] of SIZES) {
    // The list with a row selected: the newest row is selected at first, and clicking another moves the preview.
    {
      const page = await shoot('selected', { width, height, theme });
      const rows = page.locator('table.ds-table tbody tr');
      check(`selected ${theme} ${label}: rows`, (await rows.count()) === datasets.length, `found ${await rows.count()} rows`);
      check(`selected ${theme} ${label}: first row selected`, (await rows.nth(0).getAttribute('data-selected')) === 'true', 'the first row is not selected');
      check(`selected ${theme} ${label}: preview names the selection`, (await page.getByRole('complementary', { name: 'Preview' }).textContent()).includes('segment_sample_DATA'), 'the preview names another dataset');
      await page.screenshot({ path: `${SHOTS}/datasets-selected-${theme}-${width}.png` });
      if (width === 1440) {
        await rows.nth(1).click();
        await page.waitForTimeout(200);
        check('selected: clicking a row moves the selection', (await rows.nth(1).getAttribute('data-selected')) === 'true' && (await rows.nth(0).getAttribute('data-selected')) !== 'true', 'the selection did not move');
        check('selected: the preview follows', (await page.getByRole('complementary', { name: 'Preview' }).textContent()).includes('acceptance-583-publish'), 'the preview did not follow');
        check('selected: the list stays', page.url().includes('/datasets'), `url is ${page.url()}`);
        // The keyboard reaches the rows' preview buttons and Space selects them, with a visible ring.
        const pick = rows.nth(2).getByRole('button', { name: 'Preview witchter_failed_data' });
        await pick.focus();
        await page.keyboard.press('Space');
        await page.waitForTimeout(200);
        check('selected: Space on a row preview button selects it', (await rows.nth(2).getAttribute('data-selected')) === 'true', 'Space did not select');
        check('selected: the preview heading shows the selection', (await page.getByRole('complementary', { name: 'Preview' }).locator('h2').textContent()) === 'witchter_failed_data', 'the preview heading is wrong');
        const ring = await pick.evaluate((el) => {
          const style = getComputedStyle(el);
          return style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0;
        });
        check('selected: the focused preview button shows a ring', ring, 'no outline on the focused button');
        // Enter on the name link opens the dataset exactly once; the preview's Open link goes to the same place.
        const before = await page.evaluate(() => history.length);
        await rows.nth(0).getByRole('link').focus();
        await page.keyboard.press('Enter');
        await page.waitForTimeout(300);
        check('selected: Enter on the name link opens the dataset', page.url().endsWith('/datasets/ds_1'), `url is ${page.url()}`);
        check('selected: the history grew by one', (await page.evaluate(() => history.length)) === before + 1, `history is ${await page.evaluate(() => history.length)}`);
        await page.goBack();
        await page.waitForTimeout(300);
        check('selected: going back returns to the list', page.url().endsWith('/datasets'), `url is ${page.url()}`);
        await page.getByRole('complementary', { name: 'Preview' }).getByRole('link', { name: 'Open' }).click();
        await page.waitForTimeout(300);
        check('selected: the Open link goes to the same place', page.url().endsWith('/datasets/ds_1'), `url is ${page.url()}`);
      }
      if (width === 1280) {
        const visible = await page.locator('table.ds-table thead th:visible').allTextContents();
        check('selected 1280: Classes and Runs go', visible.join('|') === 'Dataset|Images|Health|Updated', `visible headers are ${visible.join('|')}`);
      }
      if (width === 390) {
        const table = await page.locator('.dt-wrap').boundingBox();
        const preview = await page.getByRole('complementary', { name: 'Preview' }).boundingBox();
        check('selected 390: the preview stacks below the table', preview !== null && table !== null && preview.y >= table.y + table.height - 4, `table y ${table?.y}, preview y ${preview?.y}`);
      }
      await page.close();
    }
    // The no-pictures state: a dataset without samples shows the placeholder and the reason.
    {
      const page = await shoot('nopics', { width, height, theme });
      const preview = page.getByRole('complementary', { name: 'Preview' });
      const rows = page.locator('table.ds-table tbody tr');
      await rows.nth(3).click();
      await page.waitForTimeout(200);
      check(`nopics ${theme} ${label}: the reason is written`, (await preview.textContent()).includes('No pictures yet'), 'the no-pictures reason is missing');
      await rows.nth(2).click();
      await page.waitForTimeout(200);
      check(`nopics ${theme} ${label}: the deleted job says so`, (await preview.textContent()).includes('The source job was deleted'), 'the deleted-job reason is missing');
      await page.screenshot({ path: `${SHOTS}/datasets-nopics-${theme}-${width}.png` });
      await page.close();
    }
    // The empty state.
    {
      const page = await shoot('empty', { width, height, theme, emptyDatasets: true });
      check(`empty ${theme} ${label}: the empty state`, (await page.getByText('Publish a job to make your first dataset.').count()) === 1, 'the empty state is missing');
      await page.screenshot({ path: `${SHOTS}/datasets-empty-${theme}-${width}.png` });
      await page.close();
    }
    // The error state.
    {
      const page = await shoot('error', { width, height, theme, failDatasets: true }, 400);
      const alert = await page.getByRole('alert').first().textContent().catch(() => '');
      check(`error ${theme} ${label}: the error state`, (alert ?? '').includes('The datasets could not be loaded.'), `alert is "${alert}"`);
      await page.screenshot({ path: `${SHOTS}/datasets-error-${theme}-${width}.png` });
      await page.close();
    }
  }
}

// The mock itself at 390, for comparing the narrow layout with the app's.
for (const theme of ['light', 'dark']) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.goto(`file:///H:/occiptera-cv-workspace/docs/design/784-datasets-tools-runs/mocks/datasets-tools-runs.html?page=datasets&theme=${theme}`);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `e2e/out/mock-datasets-${theme}-390.png` });
  await page.close();
}

await browser.close();
console.log(problems.length ? `problems:\n${problems.join('\n')}` : 'problems: none');
process.exit(problems.length ? 1 : 0);
