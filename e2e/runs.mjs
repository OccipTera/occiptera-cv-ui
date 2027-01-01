// Screenshots and checks of the Runs page (#832): the one table of every run, its filters in the address,
// the side-panel Runs line with the number of active runs, in light and dark at 1440, 1280 and 390.
// The API is mocked in this file (the runs fixture is the app's own), so nothing needs signing in.
// Files land in e2e/out/runs-*.png.
import fs from 'node:fs';
import { launch } from './browser.mjs';

const APP = process.env.APP ?? 'http://localhost:5173';
const FIX = new URL('../src/test/fixtures/', import.meta.url);
const runsFixture = JSON.parse(fs.readFileSync(new URL('runs-list.json', FIX), 'utf8'));
const contractFixture = JSON.parse(fs.readFileSync(new URL('training-contract.json', FIX), 'utf8'));
const modelsFixture = JSON.parse(fs.readFileSync(new URL('training-models.json', FIX), 'utf8'));
const comparisonFixture = JSON.parse(fs.readFileSync(new URL('training-comparison.json', FIX), 'utf8'));

const json = (route, body, status = 200, headers = {}) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });

const daysAgo = (n) => new Date(Date.now() - n * 86_400_000).toISOString();
const minsAgo = (n) => new Date(Date.now() - n * 60_000).toISOString();

/** The eight kinds the API lists, in the order the filter shows them. */
const KINDS = ['tracking', 'reanchor', 'training', 'quality', 'export', 'model-export', 'evaluation', 'prediction'];

const datasets = [
  { datasetId: 'ds_1', name: 'segment_sample_DATA', createdAt: daysAgo(20), updatedAt: daysAgo(5), sourceJobIds: ['1003'], sourceVideo: 'witcher.mp4', jobDeleted: false, jobName: 'test_with_multi', versionCount: 1, frameCount: 492, classCounts: { car: 400 }, classColors: { car: '#ef4444' }, outputsCount: 1, sizeBytes: 1572864, newestVersion: { versionId: 'dsv_1', jobId: '1003', datasetId: 'ds_1', number: 1, name: 'v1', notes: '', createdAt: daysAgo(5), source: 'draft', state: 'ready', error: null, frameCount: 492, classCounts: { car: 400 }, split: { train: 400, val: 92 }, sizeBytes: 1572864 } },
  { datasetId: 'ds_2', name: 'test_with_multi', createdAt: daysAgo(21), updatedAt: daysAgo(6), sourceJobIds: ['1005'], sourceVideo: 'acceptance.mp4', jobDeleted: false, jobName: 'acceptance-583-publish', versionCount: 1, frameCount: 419, classCounts: { car: 250 }, classColors: { car: '#ef4444' }, outputsCount: 1, sizeBytes: 2097152, newestVersion: { versionId: 'dsv_2', jobId: '1005', datasetId: 'ds_2', number: 1, name: 'v1', notes: '', createdAt: daysAgo(6), source: 'draft', state: 'ready', error: null, frameCount: 419, classCounts: { car: 250 }, split: { train: 350, val: 69 }, sizeBytes: 2097152 } },
];

const jobCards = [
  { jobId: '1001', name: 'yolo26n', status: 'COMPLETED', draft: false, objectsCount: 12, step: 'needs_boxes', flaggedPending: 0, videoFile: 'traffic.mp4', thumbnailUrl: null, createdAt: daysAgo(6), lastAccessedAt: daysAgo(6) },
  { jobId: '1002', name: '24541-343454486', status: 'TRACKING', draft: false, objectsCount: 4, step: 'tracking', flaggedPending: 0, videoFile: 'beach.mp4', thumbnailUrl: null, live: { percent: 42, stage: 'tracking', status: 'TRACKING', currentFrame: 176, totalFrames: 419 }, createdAt: daysAgo(12), lastAccessedAt: daysAgo(1) },
];

/** Three active runs for the panel's Runs line; the idle fixture sends none. */
const activity = [
  { runId: 'run-track-1', jobId: '1002', jobName: '24541-343454486', kind: 'tracking', state: 'RUNNING', percent: 42, startedAt: minsAgo(12), ended: false, cancellable: false, placement: null },
  { runId: 'run-train-1', jobId: '1001', jobName: 'yolo26n', kind: 'training', state: 'RUNNING', percent: 68, startedAt: minsAgo(3), ended: false, cancellable: true, placement: null },
  { runId: 'run-export-queued', jobId: '1003', jobName: 'test_with_multi v1', kind: 'export', state: 'QUEUED', percent: 0, startedAt: null, ended: false, cancellable: true, placement: null },
];

const machines = [
  { machineId: 'm1', name: 'DESKTOP-KS3MBKD', os: 'windows', connectorVersion: '0.1.0', online: true, status: 'idle', lastSeenAt: null, gpus: [{ name: 'NVIDIA GeForce RTX 3090', vramMb: 24_576, freeVramMb: 9_216, disabled: false }], currentRun: null },
];

/** A finished training run row, as the runs list carries it: two of one version and task, one of another task, one of another version, six of one task. */
const trainRun = (trainingRunId, finishedAt, over) => ({
  runId: trainingRunId, jobId: '1001', jobName: 'yolo26n', kind: 'training', state: 'COMPLETED', percent: 100, stage: null, error: null, ended: true, cancellable: false, title: '',
  datasetId: 'ds_1', datasetName: 'segment_sample_DATA', versionId: 'dsv_1', versionName: 'v1', task: 'detect', score: 0.5, scoreName: 'mAP50-95',
  placement: null, trainingRunId, evaluationId: null, exportId: null, predictionId: null, startedAt: finishedAt, finishedAt, queuedAt: null, currentFrame: null, totalFrames: null, queuePosition: null,
  ...over,
});
const extraRuns = [
  trainRun('tr-a', '2026-12-20T12:00:00Z'),
  trainRun('tr-b', '2026-12-21T12:00:00Z'),
  trainRun('tr-d', '2026-12-22T12:00:00Z', { task: 'segment' }),
  trainRun('tr-o', '2026-12-23T12:00:00Z', { datasetId: 'ds_2', datasetName: 'test_with_multi', versionId: 'dsv_2', versionName: 'v1' }),
  ...Array.from({ length: 6 }, (_, i) => trainRun(`tr-f${i + 1}`, `2026-12-2${4 + i}T12:00:00Z`)),
];

/** The mocked API: the runs list filtered the way the API filters it, and everything the shell asks for on load. */
function mockRuns(page, { runs = runsFixture.items, act = activity, failRuns = false, delayRuns = 0, posts = [], downloads = [], runsCalls = [] } = {}) {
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
    if (p === '/api/v1/me/activity') return json(route, { items: act });
    if (p === '/api/v1/runs') {
      runsCalls.push(url);
      if (failRuns) return json(route, { code: 'http.500', detail: 'boom' }, 500);
      if (delayRuns) await new Promise((resolve) => setTimeout(resolve, delayRuns));
      const kinds = url.searchParams.getAll('kind');
      const status = url.searchParams.get('status');
      const datasetId = url.searchParams.get('datasetId');
      const items = runs.filter((run) => {
        if (kinds.length > 0 && !kinds.includes(run.kind)) return false;
        if (status) {
          // The app sends the API's own word in the request; "active" covers the running and queued states.
          const state = String(run.state).toUpperCase();
          const wanted = String(status).toUpperCase();
          if (wanted === 'ACTIVE' ? !(state === 'RUNNING' || state === 'QUEUED') : state !== wanted) return false;
        }
        if (datasetId && run.datasetId !== datasetId) return false;
        return true;
      });
      return json(route, { items, nextCursor: null });
    }
    if (p === '/api/v1/compute/machines') return json(route, { items: machines });
    if (m === 'POST' && /\/cancel$/.test(p)) {
      posts.push(p);
      return json(route, { state: 'CANCELLING' });
    }
    if (p.endsWith('/download')) {
      downloads.push(p);
      return json(route, { url: 'http://api.test/files/export.zip' });
    }
    if (p === '/api/v1/me/job-updates') return route.fulfill({ status: 200, contentType: 'text/event-stream', headers: { 'access-control-allow-origin': '*' }, body: '' });
    if (p === '/api/v1/jobs' && m === 'GET') return json(route, { items: jobCards, total: jobCards.length, nextCursor: null, stats: { jobs: jobCards.length, objectsLabeled: 16, framesReviewed: 0 } });
    if (p === '/api/v1/datasets') return json(route, { items: datasets });
    if (p === '/api/v1/models') return json(route, []);
    // The tick boxes read the tier rule; the comparison page reads the contract, the catalogue and the comparison.
    if (p === '/api/v1/catalog/training-contract') return json(route, contractFixture);
    if (p === '/api/v1/catalog/training-models') return json(route, modelsFixture);
    if (p.endsWith('/outputs')) return json(route, { items: [] });
    if (p.endsWith('/training-comparison')) return json(route, comparisonFixture);
    return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
  });
}

const browser = await launch();
const problems = [];

async function shoot(name, { width, height, theme, idle = true, quiet = false, ...mockOpts }, wait = 600) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  // The error state's own 500 is expected console noise; everything else is a problem.
  page.on('console', (m) => m.type() === 'error' && !quiet && problems.push('console: ' + m.text()));
  page.on('response', (r) => r.status() >= 400 && console.log('BAD', r.status(), r.url()));
  await page.addInitScript(() => localStorage.setItem('onboarding_done', '1'));
  await page.route('**/config.json', (r) => json(r, { apiBaseUrl: 'http://api.test' }));
  await mockRuns(page, mockOpts);
  await page.emulateMedia({ colorScheme: theme });
  await page.goto(`${APP}/runs`);
  if (idle) await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(wait);
  return page;
}

const check = (name, ok, detail) => {
  if (!ok) problems.push(`${name}: ${detail}`);
};

// The table in light and dark at 1440 and 1280, and narrow at 390.
for (const theme of ['light', 'dark']) {
  await shoot(`runs-${theme}`, { width: 1440, height: 1130, theme }).then(async (page) => {
    await page.screenshot({ path: `e2e/out/runs-${theme}.png` });
    await page.close();
  });
  await shoot(`runs-1280-${theme}`, { width: 1280, height: 900, theme }).then(async (page) => {
    await page.screenshot({ path: `e2e/out/runs-1280-${theme}.png` });
    await page.close();
  });
  await shoot(`runs-narrow-${theme}`, { width: 390, height: 844, theme }).then(async (page) => {
    await page.screenshot({ path: `e2e/out/runs-narrow-${theme}.png` });
    await page.close();
  });
}

// The filtered, empty, none and error states, light.
{
  const page = await shoot('runs-filtered-light', { width: 1440, height: 1130, theme: 'light' });
  await page.goto(`${APP}/runs?status=failed`);
  await page.waitForTimeout(400);
  check('filtered shows the failed run', await page.getByText('Failed: out of memory').count() === 1, 'the failed row is missing');
  await page.screenshot({ path: 'e2e/out/runs-filtered-light.png' });
  await page.close();
}
{
  const page = await shoot('runs-empty-light', { width: 1440, height: 1130, theme: 'light' });
  await page.goto(`${APP}/runs?kind=quality&status=failed`);
  await page.waitForTimeout(400);
  check('filtered empty state', await page.getByText('No runs match these filters').count() === 1, 'the empty state is missing');
  await page.screenshot({ path: 'e2e/out/runs-empty-light.png' });
  await page.close();
}
{
  const page = await shoot('runs-none-light', { width: 1440, height: 1130, theme: 'light', runs: [] });
  check('none state', await page.getByText(/No runs yet\./).count() === 1, 'the none state is missing');
  await page.screenshot({ path: 'e2e/out/runs-none-light.png' });
  await page.close();
}
{
  const page = await shoot('runs-error-light', { width: 1440, height: 1130, theme: 'light', failRuns: true, quiet: true });
  check('error state', await page.getByRole('alert').first().textContent().then((t) => t.includes('The runs could not be loaded.')).catch(() => false), 'the error state is missing');
  await page.screenshot({ path: 'e2e/out/runs-error-light.png' });
  await page.close();
}
{
  // The loading state: the list answers slowly enough for the skeleton to be up when the shot is taken.
  const page = await shoot('runs-loading-light', { width: 1440, height: 1130, theme: 'light', delayRuns: 1200, idle: false }, 350);
  check('loading state', await page.locator('.skeleton-region').count() >= 1, 'the skeleton is missing');
  await page.screenshot({ path: 'e2e/out/runs-loading-light.png' });
  await page.close();
}

// All eight kinds can appear: each kind filter asks the API for that kind and shows only its rows.
{
  const runsCalls = [];
  const page = await shoot('runs-kinds-light', { width: 1440, height: 1130, theme: 'light', runsCalls });
  for (const kind of KINDS) {
    await page.goto(`${APP}/runs?kind=${kind}`);
    await page.waitForTimeout(300);
    const last = runsCalls.at(-1);
    const asked = last ? last.searchParams.getAll('kind') : [];
    const expected = runsFixture.items.filter((run) => run.kind === kind).length;
    const shown = await page.locator('table.runs-table tbody tr').count();
    check(`kind ${kind}`, asked.includes(kind) && shown === expected, `asked ${asked.join(',')} showed ${shown}, expected ${expected}`);
  }
  await page.close();
}

// The filters change the address and the request params.
{
  const runsCalls = [];
  const page = await shoot('runs-filters-light', { width: 1440, height: 1130, theme: 'light', runsCalls });
  await page.getByRole('group', { name: 'Kind' }).getByRole('button', { name: 'Training' }).click();
  await page.waitForTimeout(300);
  check('kind filter address', page.url().includes('kind=training'), `url is ${page.url()}`);
  check('kind filter request', runsCalls.at(-1)?.searchParams.getAll('kind').join(',') === 'training', `asked ${runsCalls.at(-1)?.search}`);
  await page.getByRole('combobox', { name: 'Status' }).click();
  await page.getByRole('option', { name: 'Failed' }).click();
  await page.waitForTimeout(300);
  check('status filter request', runsCalls.at(-1)?.searchParams.get('status') === 'failed', `asked ${runsCalls.at(-1)?.search}`);
  await page.getByRole('combobox', { name: 'Dataset' }).click();
  await page.getByRole('option', { name: 'segment_sample_DATA' }).click();
  await page.waitForTimeout(300);
  check('dataset filter request', runsCalls.at(-1)?.searchParams.get('datasetId') === 'ds_1', `asked ${runsCalls.at(-1)?.search}`);
  await page.close();
}

// Stop only on the cancellable training run, and it posts the cancel; a finished export shows Download.
{
  const posts = [];
  const downloads = [];
  // The download's own link is a fake address, so its 404 is expected console noise.
  const page = await shoot('runs-stop-light', { width: 1440, height: 1130, theme: 'light', posts, downloads, quiet: true });
  const stops = await page.getByRole('button', { name: /^Stop / }).count();
  check('stop count', stops === 1, `found ${stops} Stop buttons, expected 1`);
  await page.getByRole('button', { name: 'Stop Training' }).click();
  await page.waitForTimeout(300);
  check('stop posts cancel', posts.includes('/api/v1/training-runs/run-train-1/cancel'), `posts are ${posts.join(', ')}`);
  const downloadsBtn = await page.getByRole('button', { name: 'Download export' }).count();
  check('download count', downloadsBtn === 1, `found ${downloadsBtn} Download buttons, expected 1`);
  await page.getByRole('button', { name: 'Download export' }).click();
  await page.waitForTimeout(300);
  check('download asks the API', downloads.includes('/api/v1/datasets/ds_1/exports/exp_1/download'), `downloads are ${downloads.join(', ')}`);
  await page.close();
}

// The panel's Runs line: current on /runs with the active count, and no badge when nothing is active.
{
  const page = await shoot('runs-panel-light', { width: 1440, height: 1130, theme: 'light' });
  const line = page.getByRole('complementary', { name: 'Navigation' }).getByRole('link', { name: 'Runs' });
  check('panel runs current', await line.getAttribute('aria-current') === 'page', 'the Runs line is not current');
  check('panel runs count', (await line.textContent()).includes('3 active'), `text is ${await line.textContent()}`);
  await page.close();
  const idle = await shoot('runs-idle-light', { width: 1440, height: 1130, theme: 'light', act: [] });
  check('idle has no badge', !(await idle.getByRole('complementary', { name: 'Navigation' }).getByRole('link', { name: 'Runs' }).textContent()).includes('active'), 'the idle line shows a badge');
  await idle.close();
}

// The keyboard reaches the filters, a row link and Stop, each with a visible focus ring.
{
  const page = await shoot('runs-tab-light', { width: 1440, height: 1130, theme: 'light' });
  const seen = [];
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press('Tab');
    seen.push(
      await page.evaluate(() => {
        const el = document.activeElement;
        if (!el) return '';
        const style = getComputedStyle(el);
        const ring = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0 ? 'outline' : style.boxShadow !== 'none' ? 'shadow' : 'none';
        return `${el.tagName}|${el.getAttribute('aria-label') ?? ''}|${(el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 30)}|${el.getAttribute('href') ?? ''}|${ring}`;
      }),
    );
  }
  const kindButton = seen.some((s) => s.startsWith('BUTTON') && /\|Training\|/.test(s));
  const rowLink = seen.some((s) => s.startsWith('A|') && /\/datasets\/|\/jobs\/|\/models/.test(s));
  const stop = seen.some((s) => s.startsWith('BUTTON') && /^BUTTON\|Stop /.test(s));
  check('tab reaches the kind filter', kindButton, `walk: ${seen.slice(0, 24).join(' ; ')}`);
  check('tab reaches a row link', rowLink, `walk: ${seen.slice(0, 24).join(' ; ')}`);
  check('tab reaches Stop', stop, `walk: ${seen.slice(0, 24).join(' ; ')}`);
  check('focus ring visible', seen.some((s) => s.endsWith('|outline') || s.endsWith('|shadow')), `walk: ${seen.slice(0, 24).join(' ; ')}`);
  await page.close();
}

// The panel link reaches /runs.
{
  const page = await browser.newPage({ viewport: { width: 1440, height: 1130 } });
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  page.on('console', (m) => m.type() === 'error' && problems.push('console: ' + m.text()));
  await page.addInitScript(() => localStorage.setItem('onboarding_done', '1'));
  await page.route('**/config.json', (r) => json(r, { apiBaseUrl: 'http://api.test' }));
  await mockRuns(page, {});
  await page.goto(`${APP}/`);
  await page.waitForTimeout(400);
  await page.getByRole('complementary', { name: 'Navigation' }).getByRole('link', { name: 'Runs' }).click();
  await page.waitForTimeout(400);
  check('panel link reaches /runs', page.url().includes('/runs'), `url is ${page.url()}`);
  await page.close();
}

// The tick boxes and the compare bar (#832): the ticks fix the version and the task, the bar counts them, and Compare opens the comparison.
{
  const runs = [...runsFixture.items, ...extraRuns];
  const page = await shoot('runs-ticked-light', { width: 1440, height: 1130, theme: 'light', runs });
  await page.waitForSelector('table.runs-table tbody tr');
  const boxes = page.locator('table.runs-table tbody input[type="checkbox"]');
  const bar = page.getByRole('region', { name: 'Compare runs' });
  check('ticks only on the finished training runs', (await boxes.count()) === 11, `found ${await boxes.count()} tick boxes`);
  check('the bar waits for the first tick', (await bar.count()) === 0, 'the bar is up with no tick');
  // Five detect ticks fill the comparison: the sixth detect run is full and says why.
  for (const i of [5, 6, 7, 8, 9]) await boxes.nth(i).check();
  check('five ticks disable the rest', await boxes.nth(10).isDisabled(), 'the sixth detect run is not disabled');
  check('the full row says why', ((await boxes.nth(10).locator('xpath=ancestor::tr[1]').textContent()) ?? '').includes('Five runs at most'), 'the full row carries no reason');
  check('the bar counts five', ((await bar.textContent()) ?? '').includes('5 runs selected'), `bar text is ${await bar.textContent()}`);
  await boxes.nth(5).uncheck();
  check('unticking one makes room', !(await boxes.nth(10).isDisabled()), 'the sixth run stays disabled after an untick');
  await page.getByRole('button', { name: 'Clear' }).click();
  await page.waitForTimeout(200);
  check('clear empties the address', new URL(page.url()).searchParams.get('pick') === '', `url is ${page.url()}`);
  // Two segment ticks fix the version and the task; the others say why.
  await boxes.nth(1).check();
  check('Compare waits for two', await page.getByRole('button', { name: 'Compare' }).isDisabled(), 'Compare is enabled with one tick');
  await boxes.nth(2).check();
  check('Compare opens with two', await page.getByRole('button', { name: 'Compare' }).isEnabled(), 'Compare is disabled with two ticks');
  check('the bar counts two', ((await bar.textContent()) ?? '').includes('2 runs selected'), `bar text is ${await bar.textContent()}`);
  check('the bar names the version', ((await bar.textContent()) ?? '').includes('segment_sample_DATA v1'), `bar text is ${await bar.textContent()}`);
  check('the other task is off with its reason', ((await boxes.nth(3).locator('xpath=ancestor::tr[1]').textContent()) ?? '').includes('Different task: segment'), 'the segment row carries no reason');
  check('the other version is off with its reason', ((await boxes.nth(4).locator('xpath=ancestor::tr[1]').textContent()) ?? '').includes('Different dataset version'), 'the other-version row carries no reason');
  check('pick is in the address', decodeURIComponent(page.url()).includes('pick=tr-a,tr-b'), `url is ${page.url()}`);
  await page.evaluate(() => { const el = document.querySelector('.view-slot'); if (el) el.scrollTop = 0; });
  await page.waitForTimeout(100);
  await page.screenshot({ path: 'e2e/out/runs-ticked-light.png' });
  await page.close();
}
for (const [name, width, height, theme] of [['runs-ticked-dark', 1440, 1130, 'dark'], ['runs-ticked-1280-light', 1280, 900, 'light'], ['runs-ticked-narrow-light', 390, 844, 'light']]) {
  const page = await shoot(name, { width, height, theme, runs: [...runsFixture.items, ...extraRuns] });
  await page.waitForSelector('table.runs-table tbody tr');
  const boxes = page.locator('table.runs-table tbody input[type="checkbox"]');
  await boxes.nth(1).check();
  await boxes.nth(2).check();
  await page.waitForTimeout(200);
  await page.evaluate(() => { const el = document.querySelector('.view-slot'); if (el) el.scrollTop = 0; });
  await page.waitForTimeout(100);
  await page.screenshot({ path: `e2e/out/${name}.png` });
  await page.close();
}

// Compare lands on the comparison with the ticked runs, oldest first; the old address keeps working.
{
  const page = await shoot('runs-compare-light', { width: 1440, height: 1130, theme: 'light', runs: [...runsFixture.items, ...extraRuns] });
  await page.waitForSelector('table.runs-table tbody tr');
  const boxes = page.locator('table.runs-table tbody input[type="checkbox"]');
  await boxes.nth(1).check();
  await boxes.nth(2).check();
  await page.getByRole('button', { name: 'Compare' }).click();
  await page.waitForFunction(() => location.pathname === '/runs/compare');
  check('compare lands on the comparison', decodeURIComponent(page.url()).includes('runs=tr-a,tr-b'), `url is ${page.url()}`);
  await page.waitForSelector('table[aria-label="Scores"]', { timeout: 15000 }).catch(() => undefined);
  check('the comparison shows', (await page.locator('table[aria-label="Scores"]').count()) === 1, 'the scores table is missing');
  await page.close();
}
{
  const page = await shoot('runs-old-address-light', { width: 1440, height: 1130, theme: 'light', runs: [...runsFixture.items, ...extraRuns] });
  await page.goto(`${APP}/datasets/ds_1/dsv_1/experiment?runs=tr-a,tr-b`);
  await page.waitForFunction(() => location.pathname === '/runs/compare');
  check('the old address with runs ends on the comparison', decodeURIComponent(page.url()).includes('runs=tr-a,tr-b'), `url is ${page.url()}`);
  await page.goto(`${APP}/datasets/ds_1/dsv_1/experiment?pick=tr-a`);
  await page.waitForFunction(() => location.pathname === '/runs');
  await page.waitForSelector('table.runs-table tbody tr');
  const boxes = page.locator('table.runs-table tbody input[type="checkbox"]');
  check('the old address with pick ends on the runs with the tick', await boxes.nth(1).isChecked(), 'the pick run is not ticked');
  await page.close();
}

console.log('problems:', problems.length ? problems.slice(0, 5) : 'none');
await browser.close();
process.exit(problems.length ? 1 : 0);