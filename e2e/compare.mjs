// Real-browser check of the Compare runs page (#265): the picker, the comparison in its states, both themes.
// The API is mocked at http://api.test from the app's own fixtures; the two-family, the differing-settings and the
// five-run comparisons are derived in this script from src/test/fixtures/training-comparison.json.
import { launch } from './browser.mjs';
import fs from 'node:fs';

const FIX = new URL('../src/test/fixtures/', import.meta.url);
const fx = (name) => JSON.parse(fs.readFileSync(new URL(name, FIX), 'utf8'));
const APP = process.env.APP ?? 'http://localhost:5173';

const comparison = fx('training-comparison.json');
const contract = fx('training-contract.json');
const models = fx('training-models.json');

// The fixture's two finished runs (train-a, train-b), one family, one base model.
const fixtureRuns = comparison.runs;
const clone = (run, over) => ({ ...structuredClone(run), ...over });

// The mask metrics a segment-family run records, one per epoch, falling gently like the fixture's own curves.
const maskPoints = (run) =>
  run.epochs.map((point) => ({
    ...point,
    maskPrecision: +(0.95 - point.epoch * 0.008).toFixed(3),
    maskRecall: +(0.85 - point.epoch * 0.006).toFixed(3),
    maskMap50: +(0.9 - point.epoch * 0.007).toFixed(3),
    maskMap5095: +(0.65 - point.epoch * 0.005).toFixed(3),
    valSegLoss: +(2.1 - point.epoch * 0.05).toFixed(3),
    trainSegLoss: +(1.9 - point.epoch * 0.05).toFixed(3),
  }));

// The two-family answer: the fixture's first run, then the same run in the segment family, then an RF-DETR segment
// run (its family does not list the augmentation parameter, so that row reads "Not used").
const segmentRun = clone(fixtureRuns[0], {
  runId: 'train-seg',
  family: 'ultralytics.segment',
  modelId: 'yolo26s-seg',
  settings: { family: 'ultralytics.segment', task: 'segment' },
});
segmentRun.epochs = maskPoints(segmentRun);
const rfdetrRun = clone(fixtureRuns[1], {
  runId: 'train-rfdetr',
  family: 'rfdetr.segment',
  modelId: 'rfdetr-seg-small',
  settings: { family: 'rfdetr.segment', task: 'segment' },
});
rfdetrRun.epochs = maskPoints(rfdetrRun);
const familiesComparison = { ...comparison, task: 'segment', runs: [fixtureRuns[0], segmentRun, rfdetrRun] };

// The differing-settings answer: the fixture's two runs, one with the Balanced preset, one with a changed Best.
const settingsOf = (preset, over) => ({ family: 'ultralytics.detect', task: 'detect', preset, parameters: { epochs: 50, batchSize: 16, imageSize: 640, learningRate: 'auto', augmentation: 'standard', patience: 20 }, ...over });
const differencesComparison = {
  ...comparison,
  runs: [
    clone(fixtureRuns[0], { settings: settingsOf('balanced') }),
    clone(fixtureRuns[1], { settings: settingsOf('best', { presetChanged: true, parameters: { epochs: 150, batchSize: 16, imageSize: 640, learningRate: 0.001, augmentation: 'strong', patience: 40 } }) }),
  ],
};

// The five-run answer: the fixture's runs cloned to five, with different presets, epoch counts and scores; the
// first and the last share their scores, so that row shows a tie.
const fiveRuns = [0, 1, 2, 3, 4].map((index) => {
  const base = fixtureRuns[index % 2];
  const run = clone(base, {
    runId: `train-five-${index + 1}`,
    settings: settingsOf(['balanced', 'best', 'fast', 'balanced', 'best'][index], index === 1 || index === 4 ? { presetChanged: true } : {}),
  });
  const factor = [1, 1.1, 0.9, 1.2, 1][index];
  run.epochs = run.epochs.map((point) => ({ ...point, map5095: +(point.map5095 * factor).toFixed(3) }));
  return run;
});
const fiveComparison = { ...comparison, runs: fiveRuns };

// The picker's list: six finished detection runs and one finished classification run, oldest first.
const pickOutput = (outputId, modelId, task, endedAt) => ({
  outputId,
  tool: 'train',
  kind: 'training',
  jobId: '1001',
  versionId: 'dsv_3',
  settings: { modelId, task, preset: 'balanced', parameters: { epochs: 50, batchSize: 16, imageSize: 640 } },
  state: 'COMPLETED',
  percent: 100,
  createdAt: endedAt,
  endedAt,
  error: null,
  result: null,
});
// The ids are the comparison's own run ids for the first two, so a ?pick= of the compared runs ticks them here too.
const pickOutputs = [
  pickOutput('train-a', 'yolo26n', 'detect', '2026-12-11T10:22:00+00:00'),
  pickOutput('train-b', 'yolo26s', 'detect', '2026-12-14T09:12:00+00:00'),
  pickOutput('train-c', 'yolo26m', 'detect', '2026-12-18T14:31:00+00:00'),
  pickOutput('train-d', 'yolo26n', 'detect', '2026-12-20T16:05:00+00:00'),
  pickOutput('train-e', 'yolo26s', 'detect', '2026-12-22T09:12:00+00:00'),
  pickOutput('train-f', 'yolo26m', 'detect', '2026-12-27T18:40:00+00:00'),
  pickOutput('train-g', 'yolo26s-cls', 'classify', '2026-12-28T11:00:00+00:00'),
];

const state = { outputs: pickOutputs, comparison: null, status: 200, delay: 0 };

const json = (route, body, status = 200, headers = {}) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });

const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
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
  if (p === '/api/v1/me/notifications') return json(route, { items: [], unreadCount: 0, nextCursor: null });
  if (p === '/api/v1/me/activity') return json(route, { items: [], recent: [], activitySeenAt: null });
  if (p === '/health/ready') return json(route, { status: 'ready' });
  if (p === '/api/v1/jobs' && m === 'GET') return json(route, { items: [], total: 0, nextCursor: null });
  if (p === '/api/v1/jobs/1001/runs') return json(route, { items: [] });
  if (p === '/api/v1/datasets/ds_1') return json(route, { datasetId: 'ds_1', name: 'Parking lot cams', sourceJobIds: ['1001'], jobDeleted: false, versionCount: 1 });
  if (p === '/api/v1/datasets/ds_1/versions/dsv_3') return json(route, { versionId: 'dsv_3', jobId: '1001', datasetId: 'ds_1', number: 3, name: 'v3', state: 'ready', frameCount: 90, classCounts: { car: 3 }, split: { train: 72, val: 18 } });
  if (p === '/api/v1/models') return json(route, [{ runId: 'train-a', finalMetrics: { map50: 0.71 } }]);
  if (p === '/api/v1/datasets/ds_1/versions/dsv_3/outputs') return json(route, { items: state.outputs });
  if (p === '/api/v1/datasets/ds_1/versions/dsv_3/training-comparison') {
    if (state.delay) await new Promise((r) => setTimeout(r, state.delay));
    return json(route, state.comparison, state.status);
  }
  if (p === '/api/v1/catalog/training-contract') return json(route, contract);
  if (p === '/api/v1/catalog/training-models') return json(route, models);
  if (p.endsWith('/logs')) return json(route, { items: [], hasOlder: false, source: 'live' });
  if (p.endsWith('/events') || p.endsWith('/job-updates')) return json(route, { code: 'http.503' }, 503);
  return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
});

const fail = [];
const check = (ok, what) => { console.log(ok ? 'PASS' : 'FAIL', what); if (!ok) fail.push(what); };
const boxes = () => page.locator('.cmp-pick input[type="checkbox"]');
const rows = () => page.locator('.cmp-pick tbody tr');
// The ECharts plots paint a moment after the card appears; wait for the first path, then look.
const waitCharts = () => page.waitForFunction(() => document.querySelector('.chart-canvas svg path') != null, { timeout: 15000 }).catch(() => {});
async function shot(name) {
  await page.screenshot({ path: `e2e/out/compare-${name}.png` });
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `e2e/out/compare-${name}-dark.png` });
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
  await page.waitForTimeout(400);
}

// The picker: the version's finished runs, oldest first, with a tick each; the Compare button waits for two.
state.outputs = pickOutputs;
state.comparison = null;
state.status = 200;
state.delay = 0;
await page.goto(`${APP}/datasets/ds_1/dsv_3/experiment`);
await page.waitForSelector('.cmp-pick', { timeout: 15000 });
check((await boxes().count()) === 7, 'pick: one tick per finished run, seven of them');
check((await page.getByRole('button', { name: 'Compare 0 runs' }).isDisabled()), 'pick: Compare waits for two ticks');
check((await page.getByText('0 runs chosen').count()) === 1, 'pick: the live region counts the ticks');
for (const index of [0, 1, 2]) await boxes().nth(index).check();
check((await page.getByRole('button', { name: 'Compare 3 runs' }).isEnabled()), 'pick: three ticks enable Compare');
check((await page.getByText('3 runs chosen').count()) === 1, 'pick: the live region follows the ticks');
const classifyRow = page.locator('.cmp-pick tbody tr', { hasText: 'Image classification' });
check(await classifyRow.locator('input').isDisabled(), 'pick: the run of another task cannot be ticked once one is');
check((await classifyRow.locator('.cmp-reason').textContent()) === 'Different task: Image classification', 'pick: the row says why (' + (await classifyRow.locator('.cmp-reason').textContent()) + ')');
await page.locator('.cmp-pick tbody tr').nth(3).locator('td').nth(1).click();
check((await boxes().nth(3).isChecked()), 'pick: a click on the row ticks it');
await page.locator('.cmp-pick tbody tr').nth(3).locator('td').nth(1).click();
check(!(await boxes().nth(3).isChecked()), 'pick: a second click unticks it');
await shot('pick');

// The fifth tick fills the comparison: the sixth run is full, with its reason on the row.
for (const index of [3, 4]) await boxes().nth(index).check();
check((await page.getByRole('button', { name: 'Compare 5 runs' }).isEnabled()), 'pick-max: five ticks enable Compare');
check(await boxes().nth(5).isDisabled(), 'pick-max: the sixth run is full');
check((await rows().nth(5).locator('.cmp-reason').textContent()) === 'Five runs at most', 'pick-max: the full row says why');
await shot('pick-max');

// A version with fewer than two finished runs says so and points to Train.
state.outputs = [pickOutputs[0]];
await page.goto(`${APP}/datasets/ds_1/dsv_3/experiment`);
await page.getByText('Two finished runs are needed').waitFor({ timeout: 15000 });
check((await page.getByRole('link', { name: 'Train a model' }).count()) === 1, 'pick-empty: the empty state offers Train a model');
await shot('pick-empty');

// The loading shape while the comparison is on its way.
state.outputs = pickOutputs;
state.comparison = comparison;
state.status = 200;
state.delay = 2500;
await page.goto(`${APP}/datasets/ds_1/dsv_3/experiment?runs=train-a,train-b`);
await page.waitForSelector('[aria-busy="true"]', { timeout: 15000 });
check((await page.locator('.cmp-skel-row').count()) > 0, 'loading: the grey rows stand in for the tables');
await shot('loading');
await page.waitForSelector('.cmp-table', { timeout: 15000 });

// A refused comparison keeps the API's own sentence, and Choose runs returns to the picker with the same ticks.
state.status = 409;
state.comparison = { code: 'http.409', detail: 'Runs can only be compared on the same dataset version.' };
await page.goto(`${APP}/datasets/ds_1/dsv_3/experiment?runs=train-a,train-b`);
await page.getByText('Runs can only be compared on the same dataset version.').first().waitFor({ timeout: 15000 });
check((await page.locator('section[role="alert"]').count()) === 1, 'error: the refusal sits in an alert');
await shot('error');
await page.getByRole('button', { name: 'Choose runs' }).click();
await page.waitForSelector('.cmp-pick', { timeout: 15000 });
check((await boxes().count()) === 7, 'error: Choose runs returns to the picker');
check((await boxes().nth(0).isChecked()) && (await boxes().nth(1).isChecked()), 'error: the refused runs stay ticked');

// The comparison of the fixture's two runs: the address holds the choice, a reload shows it again.
state.status = 200;
state.comparison = comparison;
state.delay = 0;
await page.goto(`${APP}/datasets/ds_1/dsv_3/experiment?runs=train-a,train-b`);
await page.waitForSelector('.cmp-table', { timeout: 15000 });
await waitCharts();
check(page.url().includes('runs=train-a'), 'compare: the address holds the runs');
const scoreTable = page.locator('table[aria-label="Scores"]');
check((await scoreTable.locator('thead th').count()) === 3, 'compare: one column per run beside the metric column');
check((await scoreTable.locator('thead th').nth(1).textContent()).includes('A'), 'compare: the oldest run is A');
check((await scoreTable.locator('thead th').nth(2).textContent()).includes('B'), 'compare: the newer run is B');
// The best cell of each ranked row: mAP50-95 belongs to B (0.498 over 0.450), the box loss to A (0.500 under 0.610).
const bestCells = () => scoreTable.locator('.cmp-best').count();
check((await bestCells()) === 2, 'compare: the two ranked rows mark their best (' + (await bestCells()) + ' marked)');
check((await page.getByText('Best', { exact: true }).count()) === 2, 'compare: the marked cells say Best for screen readers');
await page.reload();
await page.waitForSelector('.cmp-table', { timeout: 15000 });
check(page.url().includes('runs=train-a'), 'compare: a reload keeps the runs in the address');
check((await scoreTable.locator('thead th').count()) === 3, 'compare: a reload shows the same comparison');
// The legend hides one line of its own chart only.
await waitCharts();
const firstCard = page.locator('.res-card').first();
await firstCard.locator('.chart-legend-item').first().click();
await page.waitForTimeout(300);
check((await firstCard.locator('.chart-legend-item[aria-pressed="false"]').count()) === 1, 'compare: the legend button goes off on its chart');
check((await page.locator('.res-card').nth(1).locator('.chart-legend-item[aria-pressed="false"]').count()) === 0, 'compare: the other charts keep their lines');
await firstCard.locator('.chart-legend-item').first().click();
await shot('compare');
// Change runs goes back to the picker with the compared runs still ticked.
await page.getByRole('button', { name: 'Change runs' }).click();
await page.waitForSelector('.cmp-pick', { timeout: 15000 });
check((await boxes().nth(0).isChecked()) && (await boxes().nth(1).isChecked()), 'compare: Change runs keeps the ticks');

// The differing settings: the rows that differ are highlighted, and Only differences hides the rest.
state.comparison = differencesComparison;
await page.goto(`${APP}/datasets/ds_1/dsv_3/experiment?runs=train-a,train-b`);
await page.waitForSelector('table[aria-label="Settings"]', { timeout: 15000 });
const settingsTable = page.locator('table[aria-label="Settings"]');
const differs = () => settingsTable.locator('tbody tr.cmp-differs').count();
check((await differs()) === 5, 'compare-differences: the five settings that differ are highlighted (' + (await differs()) + ')');
await page.getByRole('switch', { name: 'Only differences' }).click();
await page.waitForTimeout(300);
check((await settingsTable.locator('tbody tr').count()) === 5, 'compare-differences: Only differences keeps the differing rows');
check((await settingsTable.locator('tbody tr', { hasText: 'Base model' }).count()) === 0, 'compare-differences: the equal rows go');
await shot('compare-differences');
// With two runs of the same settings, Only differences has nothing to hide and says so.
state.comparison = comparison;
await page.goto(`${APP}/datasets/ds_1/dsv_3/experiment?runs=train-a,train-b`);
await page.waitForSelector('table[aria-label="Settings"]', { timeout: 15000 });
check((await page.locator('table[aria-label="Settings"] tbody tr').count()) === 9, 'same settings: the table lists every setting');
await page.getByRole('switch', { name: 'Only differences' }).click();
await page.waitForTimeout(300);
check((await page.getByText('These runs used the same settings.').count()) === 1, 'same settings: Only differences says there is nothing to hide');

// Two families: the metric a family does not list reads Not comparable, the parameter it lacks reads Not used,
// and the losses are shown unmarked with the reason.
state.comparison = familiesComparison;
await page.goto(`${APP}/datasets/ds_1/dsv_3/experiment?runs=train-a,train-seg,train-rfdetr`);
await page.waitForSelector('table[aria-label="Scores"]', { timeout: 15000 });
await waitCharts();
const familyScores = page.locator('table[aria-label="Scores"]');
// Seven: the four mask rows and the mask-shape loss for the detect run, plus mask precision and recall for the
// RF-DETR run, whose family lists neither of those two.
check((await familyScores.locator('.cmp-none', { hasText: 'Not comparable' }).count()) === 7, 'compare-families: the metrics a family does not list say Not comparable (' + (await familyScores.locator('.cmp-none', { hasText: 'Not comparable' }).count()) + ')');
// Two: the image size and the augmentation, which the RF-DETR segment family does not have.
check((await page.locator('table[aria-label="Settings"] .cmp-none', { hasText: 'Not used' }).count()) === 2, 'compare-families: the parameters the RF-DETR family lacks read Not used');
check((await page.getByText('Not ranked: loss scales differ between base models.').count()) === 1, 'compare-families: the losses carry the unranked reason');
await shot('compare-families');

// Five runs: the letters run A to E and every chart carries five lines.
state.comparison = fiveComparison;
await page.goto(`${APP}/datasets/ds_1/dsv_3/experiment?runs=train-five-1,train-five-2,train-five-3,train-five-4,train-five-5`);
await page.waitForSelector('table[aria-label="Scores"]', { timeout: 15000 });
await waitCharts();
const fiveHeads = page.locator('table[aria-label="Scores"] thead th');
check((await fiveHeads.count()) === 6, 'compare-five: five run columns beside the metric column');
const heads = (await fiveHeads.allTextContents()).join('|');
check(heads.includes('A') && heads.includes('E'), 'compare-five: the letters run A to E (' + heads.slice(0, 60) + ')');
check((await page.locator('.res-card').first().locator('.chart-legend-item').count()) === 5, 'compare-five: every chart names its five lines');
await shot('compare-five');

// The narrow screen: no sideways scroll of the page, the tables scroll inside their own box.
await page.setViewportSize({ width: 390, height: 844 });
state.comparison = comparison;
await page.goto(`${APP}/datasets/ds_1/dsv_3/experiment?runs=train-a,train-b`);
await page.waitForSelector('.cmp-table', { timeout: 15000 });
await waitCharts();
const scroll = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, inner: window.innerWidth }));
check(scroll.doc <= scroll.inner, 'narrow: the page does not scroll sideways (' + scroll.doc + ' <= ' + scroll.inner + ')');
const wrap = page.locator('.cmp-body .dt-wrap').first();
const inner = await wrap.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
check(inner.scroll > inner.client, 'narrow: the scores table scrolls inside its own box (' + inner.scroll + ' > ' + inner.client + ')');
await shot('narrow');
await page.setViewportSize({ width: 1440, height: 900 });

check(problems.length === 0, 'no page errors ' + problems.join('; '));
console.log('problems:', problems.length ? problems.slice(0, 5) : 'none');
await browser.close();
process.exit(fail.length ? 1 : 0);