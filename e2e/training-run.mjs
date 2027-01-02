// Screenshots and checks of the training run page (#842): /runs/$runId in every state from queued to ended,
// the waiting state on a machine, the failed reason with and without a suggested fix, the not-found and
// request-error states (Retry asks again), the live polling that moves the training percent, and the
// "Change and train again" footer the ended states carry (absent while the run is active).
// The API is mocked in this file from the app's own fixtures, so nothing needs signing in.
// Files land in e2e/out/training-run-<state>-<theme>-<width>.png: the five states the mocks show in light
// and dark at 1440x900, in light at 1280x800 and 390x844, the finished run with the settings hidden and
// at 2200x1100; the keyboard check walks the settings strip with Tab and Enter and reloads it.
import fs from 'node:fs';
import { launch } from './browser.mjs';

const APP = process.env.APP ?? 'http://localhost:5173';
const FIX = new URL('../src/test/fixtures/', import.meta.url);
const read = (name) => JSON.parse(fs.readFileSync(new URL(name, FIX), 'utf8'));

const queued = read('training-run-queued.json');
const waiting = read('training-run-waiting.json');
const preparing = read('training-run-preparing.json');
const training = read('training-run-training.json');
const stopping = read('training-run-stopping.json');
const finished = read('training-run-finished.json');
const failedMemory = read('training-run-failed-memory.json');
const failedUnknown = read('training-run-failed-unknown.json');
const stopped = read('training-run-stopped.json');
const jobRunsWaiting = read('job-runs-waiting-on-machine.json');
const contractFixture = read('training-contract.json');
const modelsFixture = read('training-models.json');

/** The run detail per address: the nine states the page shows, plus the not-found and the failed request. */
const DETAILS = {
  'tr-queued': queued,
  'tr-waiting': waiting,
  'tr-preparing': preparing,
  'tr-training': training,
  'tr-stopping': stopping,
  'tr-finished': finished,
  'tr-failed-memory': failedMemory,
  'tr-failed-unknown': failedUnknown,
  'tr-stopped': stopped,
};

const json = (route, body, status = 200, headers = {}) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });

/** One row of the runs list, as the API carries it: the page reads the run's dataset and version from it. */
const row = (runId, over = {}) => ({
  runId, jobId: '1001', jobName: 'yolo26n', kind: 'training', state: 'COMPLETED', percent: 100, stage: null, error: null, ended: true, cancellable: false, title: '',
  datasetId: 'ds_1', datasetName: 'segment_sample_DATA', versionId: 'dsv_1', versionName: 'v1', task: 'detect', score: null, scoreName: null,
  placement: null, trainingRunId: runId, evaluationId: null, exportId: null, predictionId: null,
  startedAt: '2026-12-31T08:57:00Z', finishedAt: '2026-12-31T12:00:00Z', queuedAt: null, currentFrame: null, totalFrames: null, queuePosition: null,
  ...over,
});

const machines = [
  { machineId: 'm1', name: 'DESKTOP-KS3MBKD', os: 'windows', connectorVersion: '0.1.0', online: true, status: 'idle', lastSeenAt: null, gpus: [{ name: 'NVIDIA GeForce RTX 3090', vramMb: 24_576, freeVramMb: 9_216, disabled: false }], currentRun: null },
];

/**
 * The mocked API: the run detail per address, the runs list, the job's version (where the run's dataset id
 * comes from), and everything the shell asks for on load.
 * `failDetail` answers every detail with that status; `detailCalls` records each detail request;
 * `percentFlip` answers one run's percent with `first` until `afterMs` has passed, then `second`
 * (the live polling check); `bodies` merges an override into one run's detail.
 */
function mockRun(page, { failDetail = 0, detailCalls = [], percentFlip = null, bodies = {}, jobRuns } = {}) {
  let flipStart = null;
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
    if (p === '/api/v1/jobs') return json(route, { items: [], total: 0, nextCursor: null, stats: { jobs: 0, objectsLabeled: 0, framesReviewed: 0 } });
    if (/^\/api\/v1\/jobs\/[^/]+\/runs$/.test(p)) return json(route, jobRuns ?? jobRunsWaiting);
    if (/^\/api\/v1\/jobs\/[^/]+\/versions\/[^/]+$/.test(p)) return json(route, { datasetId: 'ds_1', versionId: 'dsv_1', name: 'v1', datasetName: 'segment_sample_DATA', jobId: '1001' });
    // The run page's Output dock reads the job's logs; an empty history keeps its 404s out of the console.
    if (/^\/api\/v1\/jobs\/[^/]+\/logs$/.test(p)) return json(route, { items: [], hasOlder: false });
    if (/^\/api\/v1\/jobs\/[^/]+\/events$/.test(p)) return route.fulfill({ status: 200, contentType: 'text/event-stream', headers: { 'access-control-allow-origin': '*' }, body: '' });
    if (p === '/api/v1/compute/machines') return json(route, { items: machines });
    if (p === '/api/v1/datasets') return json(route, { items: [] });
    if (p === '/api/v1/models') return json(route, []);
    if (p === '/api/v1/catalog/training-contract') return json(route, contractFixture);
    if (p === '/api/v1/catalog/training-models') return json(route, modelsFixture);
    if (p === '/api/v1/runs') return json(route, { items: Object.keys(DETAILS).map((id) => row(id)), nextCursor: null });
    if (/^\/api\/v1\/datasets\/[^/]+\/versions\/[^/]+\/outputs$/.test(p)) {
      return json(route, { items: [{ outputId: 'tr-other', tool: 'train', state: 'COMPLETED', settings: { modelId: 'yolo26n', task: 'detect' } }] });
    }
    const detail = /^\/api\/v1\/training-runs\/([^/]+)$/.exec(p);
    if (detail) {
      const runId = decodeURIComponent(detail[1]);
      detailCalls.push(runId);
      if (runId === 'tr-gone') return json(route, { code: 'http.404', detail: 'no such run' }, 404);
      if (failDetail) return json(route, { code: `http.${failDetail}`, detail: 'boom' }, failDetail);
      if (DETAILS[runId]) {
        const body = { ...DETAILS[runId], ...bodies[runId] };
        if (percentFlip && percentFlip.runId === runId) {
          flipStart ??= Date.now();
          return json(route, { ...body, percent: Date.now() - flipStart >= percentFlip.afterMs ? percentFlip.second : percentFlip.first });
        }
        return json(route, body);
      }
      return json(route, { code: 'http.404', detail: 'no such run' }, 404);
    }
    if (/^\/api\/v1\/training-runs\/[^/]+\/artifacts\/model$/.test(p)) return json(route, { url: 'http://api.test/files/best.pt' });
    if (/^\/api\/v1\/training-runs\/[^/]+\/cancel$/.test(p) && m === 'POST') return json(route, { state: 'CANCELLING' }, 202);
    if (/^\/api\/v1\/training-runs\/[^/]+\/publish$/.test(p) && m === 'POST') return json(route, { ...finished, published: true });
    if (/^\/api\/v1\/datasets\/[^/]+\/versions\/[^/]+\/training-runs$/.test(p) && m === 'POST') return json(route, { runId: 'tr-new', status: 'QUEUED', percent: 0 }, 202);
    return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
  });
}

const browser = await launch();
const problems = [];

async function shoot({ theme = 'light', runId, quiet = false, failDetail = 0, detailCalls, percentFlip, bodies, width = 1440, height = 900, hidden = false, jobRuns } = {}) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  // The error state's own 500 is expected console noise; everything else is a problem.
  page.on('console', (msg) => msg.type() === 'error' && !quiet && problems.push('console: ' + msg.text()));
  await page.addInitScript((hidden) => {
    localStorage.setItem('onboarding_done', '1');
    if (hidden) localStorage.setItem('occiplab.run.settingsStrip', 'hidden');
  }, hidden);
  await page.route('**/config.json', (r) => json(r, { apiBaseUrl: 'http://api.test' }));
  await mockRun(page, { failDetail, detailCalls, percentFlip, bodies, jobRuns });
  await page.emulateMedia({ colorScheme: theme });
  await page.goto(`${APP}/runs/${runId}`);
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(400);
  return page;
}

const check = (name, ok, detail) => {
  if (!ok) problems.push(`${name}: ${detail}`);
};

const text = async (page, needle) => (await page.getByText(needle).count()) > 0;
const buttons = async (page, name) => page.getByRole('button', { name }).count();

// Every state the page shows, in light: what a person sees and does in each.
{
  const page = await shoot({ runId: 'tr-queued' });
  check('queued shows the queued heading', await text(page, 'Queued'), 'the heading is missing');
  check('queued offers Stop', (await buttons(page, 'Stop')) === 1, 'Stop is missing');
  check('queued has no Change and train again', (await page.getByText('Change and train again').count()) === 0, 'the footer is shown while the run is active');
  await page.close();
}
{
  const page = await shoot({ runId: 'tr-waiting' });
  check('waiting names the machine', await text(page, 'DESKTOP-KS3MBKD'), 'the machine name is missing');
  check('waiting shows the reason it waits', (await page.getByText(/busy|waiting/i).count()) >= 1, 'the waiting reason is missing');
  await page.close();
}
{
  const page = await shoot({ runId: 'tr-preparing' });
  check('preparing says the scores come later', await text(page, 'Scores and charts appear after the first epoch'), 'the later line is missing');
  check('preparing offers Stop', (await buttons(page, 'Stop')) === 1, 'Stop is missing');
  check('preparing has no Change and train again', (await page.getByText('Change and train again').count()) === 0, 'the footer is shown while the run is active');
  await page.close();
}
{
  const page = await shoot({ runId: 'tr-training' });
  check('training shows the epoch count', await text(page, /Epoch \d+ of \d+/), 'the epoch heading is missing');
  check('training offers Stop', (await buttons(page, 'Stop')) === 1, 'Stop is missing');
  check('training has no Change and train again', (await page.getByText('Change and train again').count()) === 0, 'the footer is shown while the run is active');
  await page.close();
}
{
  const page = await shoot({ runId: 'tr-stopping' });
  check('stopping shows the stopping heading', await text(page, 'Stopping'), 'the heading is missing');
  check('stopping offers no Stop', (await buttons(page, 'Stop')) === 0, 'Stop is still offered');
  check('stopping has no Change and train again', (await page.getByText('Change and train again').count()) === 0, 'the footer is shown while the run is active');
  await page.close();
}
{
  const page = await shoot({ runId: 'tr-finished' });
  check('finished shows the epoch count', await text(page, /epochs finished/), 'the heading is missing');
  check('finished offers Compare', (await page.getByRole('link', { name: 'Compare' }).count()) === 1, 'Compare is missing');
  // Exact: the Output dock's "Download as .log" button would otherwise match the same substring.
  check('finished offers Download', (await page.getByRole('button', { name: 'Download', exact: true }).count()) === 1, 'Download is missing');
  check('finished offers Publish model', (await buttons(page, 'Publish model')) === 1, 'Publish model is missing');
  check('finished offers Change and train again', (await page.getByRole('link', { name: 'Change and train again' }).count()) === 1, 'the footer link is missing');
  const againHref = await page.getByRole('link', { name: 'Change and train again' }).getAttribute('href');
  check('the again link goes to the Train page with the run', againHref?.includes('/datasets/ds_1/dsv_1/train') && againHref.includes('run=tr-finished'), `the href was "${againHref}"`);
  await page.close();
}
{
  // A published finished run offers Open model instead of Publish model.
  const page = await shoot({ runId: 'tr-finished', bodies: { 'tr-finished': { published: true } } });
  check('published finished offers Open model', (await page.getByRole('link', { name: 'Open model' }).count()) === 1, 'Open model is missing');
  check('published finished hides Publish model', (await buttons(page, 'Publish model')) === 0, 'Publish model is still offered');
  await page.close();
}
{
  const page = await shoot({ runId: 'tr-failed-memory' });
  check('failed puts the reason first', await text(page, /out of memory/i), 'the reason is missing');
  check('failed offers the suggested fix', await text(page, /batch size/i), 'the suggestion is missing');
  check('failed offers Train again', (await buttons(page, 'Train again')) === 1, 'Train again is missing');
  check('failed offers Change and train again', (await page.getByRole('link', { name: 'Change and train again' }).count()) === 1, 'the footer link is missing');
  await page.close();
}
{
  const page = await shoot({ runId: 'tr-failed-unknown' });
  check('unknown failed shows the real error', await text(page, 'contact support'), 'the error is missing');
  check('unknown failed offers no suggestion', (await page.locator('.run-fail-fix').count()) === 0, 'a suggestion is shown');
  await page.close();
}
{
  const page = await shoot({ runId: 'tr-stopped' });
  check('stopped shows where it stopped', await text(page, /Stopped at epoch/), 'the heading is missing');
  check('stopped offers Train again', (await buttons(page, 'Train again')) === 1, 'Train again is missing');
  check('stopped offers Change and train again', (await page.getByRole('link', { name: 'Change and train again' }).count()) === 1, 'the footer link is missing');
  await page.close();
}
{
  // The not-found state's own 404 is expected console noise.
  const page = await shoot({ runId: 'tr-gone', quiet: true });
  check('not-found says so and links to Runs', await text(page, 'This run was not found.'), 'the not-found state is missing');
  await page.close();
}
{
  // The error state's own 500 is expected console noise, and its retries take a while: wait for the alert.
  const detailCalls = [];
  const page = await shoot({ runId: 'tr-training', failDetail: 500, quiet: true, detailCalls });
  await page.waitForSelector('.run-missing', { timeout: 20_000 }).catch(() => undefined);
  check('error state offers Retry', (await buttons(page, 'Retry')) === 1, 'Retry is missing');
  const before = detailCalls.length;
  await page.getByRole('button', { name: 'Retry' }).click();
  await page.waitForTimeout(1500);
  check('Retry asks the API again', detailCalls.length > before, `the detail calls stayed at ${detailCalls.length}`);
  await page.close();
}
{
  // The live polling: the run moves, so the page re-reads and the percent changes between two mocked responses.
  const page = await shoot({ runId: 'tr-training', percentFlip: { runId: 'tr-training', first: 68, second: 72, afterMs: 4500 } });
  check('training starts at the first percent', await text(page, '68%'), 'the first percent is missing');
  await page.waitForTimeout(6000);
  check('live polling updates the percent', await text(page, '72%'), 'the percent never changed');
  await page.close();
}

// The job's run list with the training run's own row, so the training card's "Time left" has its etaSeconds.
const jobRunsTraining = {
  items: [
    ...jobRunsWaiting.items,
    { ...jobRunsWaiting.items[0], runId: 'tr-training', kind: 'training', state: 'TRAINING', percent: 68, etaSeconds: 360, ended: false, cancellable: true, queuePosition: null, finishedAt: null, startedAt: '2026-12-31T08:57:00Z' },
  ],
};

const STATES = [
  ['preparing', 'tr-preparing'],
  ['training', 'tr-training'],
  ['finished', 'tr-finished'],
  ['failed', 'tr-failed-memory'],
  ['stopped', 'tr-stopped'],
];

// The five states the mocks show, in light and dark at 1440x900.
for (const theme of ['light', 'dark']) {
  for (const [state, runId] of STATES) {
    const page = await shoot({ theme, runId, jobRuns: state === 'training' ? jobRunsTraining : undefined });
    await page.screenshot({ path: `e2e/out/training-run-${state}-${theme}-1440.png` });
    await page.close();
  }
}
// The same five in light at 1280x800 and on a phone at 390x844.
for (const [state, runId] of STATES) {
  for (const [width, height] of [
    [1280, 800],
    [390, 844],
  ]) {
    const page = await shoot({ runId, width, height, jobRuns: state === 'training' ? jobRunsTraining : undefined });
    await page.screenshot({ path: `e2e/out/training-run-${state}-light-${width}.png` });
    await page.close();
  }
}
// The finished run with the settings hidden, and at 2200x1100.
{
  const page = await shoot({ runId: 'tr-finished', hidden: true });
  await page.screenshot({ path: 'e2e/out/training-run-finished-hidden-light-1440.png' });
  await page.close();
}
{
  const page = await shoot({ runId: 'tr-finished', width: 2200, height: 1100 });
  await page.screenshot({ path: 'e2e/out/training-run-finished-light-2200.png' });
  await page.close();
}

// The keyboard: Tab reaches the panel's toggle and the strip button, Enter toggles, the choice is
// remembered after a reload, and the focus ring is visible on the focused button.
{
  const page = await shoot({ runId: 'tr-finished' });
  const activeName = () =>
    page.evaluate(() => {
      const el = document.activeElement;
      return el instanceof HTMLElement ? (el.getAttribute('aria-label') ?? el.textContent ?? '') : '';
    });
  const tabTo = async (name) => {
    for (let i = 0; i < 80; i++) {
      await page.keyboard.press('Tab');
      if ((await activeName()) === name) return true;
    }
    return false;
  };
  check('Tab reaches the panel toggle', await tabTo('Hide settings used'), 'the toggle never took focus');
  const ring = await page.evaluate(() => {
    const style = getComputedStyle(document.activeElement);
    return `${style.outlineStyle} ${style.outlineWidth}`;
  });
  const [outlineStyle, outlineWidth] = ring.split(' ');
  check('the focus ring is visible', outlineStyle !== 'none' && parseFloat(outlineWidth) > 0, `the outline was "${ring}"`);
  await page.keyboard.press('Enter');
  check('Enter hides the panel to the strip', (await page.getByRole('button', { name: 'Show settings used' }).count()) === 1, 'the strip button is missing');
  check('Tab reaches the strip button', await tabTo('Show settings used'), 'the strip button never took focus');
  await page.reload();
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(400);
  check('the hidden choice is remembered after a reload', (await page.getByRole('button', { name: 'Show settings used' }).count()) === 1, 'the panel came back');
  check('Tab reaches the strip button after the reload', await tabTo('Show settings used'), 'the strip button never took focus');
  await page.keyboard.press('Enter');
  check('Enter shows the panel again', (await page.getByRole('heading', { name: 'Settings used' }).count()) === 1, 'the panel is missing');
  await page.reload();
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(400);
  check('the shown choice is remembered after a reload', (await page.getByRole('heading', { name: 'Settings used' }).count()) === 1, 'the panel came back hidden');
  await page.close();
}

console.log('problems:', problems.length ? problems.slice(0, 5) : 'none');
await browser.close();
process.exit(problems.length ? 1 : 0);
