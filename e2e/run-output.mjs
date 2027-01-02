// Browser check and screenshots of the training run page's Output dock (#844): the dock sits at the bottom
// of the main column beside the settings panel and is dark in both themes; only this run's lines show; the
// three sizes and the choice the browser remembers; a failed run's taller opening; following new lines until
// the reader scrolls up; the level filter, the search, Copy and Download; and the deleted job's one sentence.
// The API is mocked in this file from the app's own fixtures (the run's job is 1001), so nothing needs
// signing in. Screenshots land in e2e/out/run-output-<state>-<theme>-<width>.png.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch } from './browser.mjs';

const APP = process.env.APP ?? 'http://localhost:5173';
const FIX = new URL('../src/test/fixtures/', import.meta.url);
const read = (name) => JSON.parse(fs.readFileSync(new URL(name, FIX), 'utf8'));

const training = read('training-run-training.json');
const failedMemory = read('training-run-failed-memory.json');
const finished = read('training-run-finished.json');
const jobRunsWaiting = read('job-runs-waiting-on-machine.json');
const contractFixture = read('training-contract.json');
const modelsFixture = read('training-models.json');

/** The run detail per address: the training run, the failed one and the finished one. */
const DETAILS = { 'tr-training': training, 'tr-failed-memory': failedMemory, 'tr-finished': finished };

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

/** The logs history the dock reads for one run: its own lines (the four levels in turn), another attempt's and the job's own. */
const BASE = 1700000000000;
const LEVELS = ['debug', 'info', 'warning', 'error'];
const historyFor = (runId) => {
  const lines = [];
  for (let i = 0; i < 12; i += 1) {
    lines.push({
      id: `${BASE + i}-0`,
      ts: `2026-12-31T10:00:${String(i * 4).padStart(2, '0')}+00:00`,
      jobId: '1001',
      attemptId: runId,
      scope: 'training',
      type: 'log',
      level: LEVELS[i % 4],
      event: 'training.log',
      message: i % 3 === 0 ? `checkpoint saved at epoch ${i + 1}` : `Epoch ${i + 1} of 50 finished in 22 s. Loss ${(0.9 - i * 0.05).toFixed(2)}, mAP50-95 ${(0.12 + i * 0.03).toFixed(2)}.`,
      data: {},
    });
  }
  lines.push({ id: `${BASE + 100}-0`, ts: '2026-12-31T10:08:00+00:00', jobId: '1001', attemptId: 'tr-other', scope: 'training', type: 'log', level: 'info', event: 'training.log', message: 'another attempt line', data: {} });
  lines.push({ id: `${BASE + 101}-0`, ts: '2026-12-31T10:08:01+00:00', jobId: '1001', attemptId: '', scope: 'job', type: 'log', level: 'info', event: 'job.log', message: 'job level line', data: {} });
  return lines;
};

/** Redis stream ids are `<ms>-<seq>`; compare numerically, not as text. */
const cmp = (a, b) => Number(a.split('-')[0]) - Number(b.split('-')[0]);

/** One live line as the SSE stream carries it. */
const liveLine = (seq, message) => ({
  id: `${BASE + 200 + seq}-0`,
  ts: '2026-12-31T10:09:00+00:00',
  jobId: '1001',
  attemptId: 'tr-training',
  scope: 'training',
  type: 'log',
  level: 'info',
  event: 'training.log',
  message,
  data: {},
});

/**
 * The mocked API: the run detail per address, the runs list, the job's version, the job's logs history
 * (404 when `logs404`) and the live stream (one queued batch per request when `live` is given, else a
 * keep-alive), plus everything the shell asks for on load.
 */
function mockRun(page, { logs404 = false, events404 = false, live = null, runId = 'tr-training' } = {}) {
  const history = historyFor(runId);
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
    if (/^\/api\/v1\/jobs\/[^/]+\/runs$/.test(p)) return json(route, jobRunsWaiting);
    if (/^\/api\/v1\/jobs\/[^/]+\/versions\/[^/]+$/.test(p)) return json(route, { datasetId: 'ds_1', versionId: 'dsv_1', name: 'v1', datasetName: 'segment_sample_DATA', jobId: '1001' });
    if (/^\/api\/v1\/jobs\/[^/]+\/logs$/.test(p)) {
      if (logs404) return json(route, { code: 'http.404', detail: 'no such job' }, 404);
      const limit = Number(url.searchParams.get('limit') ?? 200);
      const after = url.searchParams.get('after');
      const before = url.searchParams.get('before');
      let items;
      let hasOlder;
      if (after) { items = history.filter((e) => cmp(e.id, after) > 0).slice(0, limit); hasOlder = false; }
      else if (before) { const older = history.filter((e) => cmp(e.id, before) < 0); items = older.slice(-limit); hasOlder = older.length > limit; }
      else { items = history.slice(-limit); hasOlder = history.length > limit; }
      return json(route, { items, hasOlder, source: 'live' });
    }
    if (/^\/api\/v1\/jobs\/[^/]+\/events$/.test(p)) {
      if (events404) return json(route, { code: 'http.404', detail: 'no such job' }, 404);
      const batch = live ? live.shift() : null;
      const body = batch ? batch.map((e) => `id: ${e.id}\ndata: ${JSON.stringify(e)}\n\n`).join('') : ': keep-alive\n\n';
      return route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream', 'access-control-allow-origin': '*' }, body });
    }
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
      if (DETAILS[runId]) return json(route, DETAILS[runId]);
      return json(route, { code: 'http.404', detail: 'no such run' }, 404);
    }
    return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
  });
}

const browser = await launch();
const problems = [];

async function shoot({ theme = 'light', runId, width = 1440, height = 900, quiet = false, logs404 = false, events404 = false, live = null, storedSize = null, permissions } = {}) {
  const page = await browser.newPage({ viewport: { width, height }, ...(permissions ? { permissions } : {}) });
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  // The deleted job's own 404 is expected console noise; everything else is a problem.
  page.on('console', (msg) => msg.type() === 'error' && !quiet && problems.push('console: ' + msg.text()));
  await page.addInitScript((stored) => {
    localStorage.setItem('onboarding_done', '1');
    if (stored) localStorage.setItem('occiplab.run.outputSize', stored);
  }, storedSize);
  await page.route('**/config.json', (r) => json(r, { apiBaseUrl: 'http://api.test' }));
  mockRun(page, { logs404, events404, live, runId });
  await page.emulateMedia({ colorScheme: theme });
  await page.goto(`${APP}/runs/${runId}`);
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(400);
  return page;
}

const check = (name, ok, detail) => {
  if (!ok) problems.push(`${name}: ${detail}`);
};

const sizeOf = (page) => page.locator('.run-output').getAttribute('data-size');
/** The dock's height as a fraction of the main column's. */
const ratio = async (page) => {
  const dock = await page.locator('.run-output').boundingBox();
  const column = await page.locator('.run-content').boundingBox();
  return dock.height / column.height;
};
const distanceFromBottom = (page) => page.evaluate(() => {
  const el = document.querySelector('.run-output-log');
  return el.scrollHeight - el.scrollTop - el.clientHeight;
});
const seen = (page, needle) => page.waitForFunction((n) => [...document.querySelectorAll('.run-output-message')].some((e) => e.textContent === n), needle, { timeout: 10_000 });

// 1. The dock sits at the bottom of the main column, beside the settings panel, dark in both themes.
for (const theme of ['light', 'dark']) {
  const page = await shoot({ theme, runId: 'tr-training' });
  const dock = await page.locator('.run-output').boundingBox();
  const panel = await page.locator('.setpanel').boundingBox();
  check(`${theme}: the Output is beside the settings panel`, Boolean(dock && panel) && dock.x + dock.width <= panel.x + 1, `the dock ended at ${dock ? Math.round(dock.x + dock.width) : '?'} and the panel starts at ${panel ? Math.round(panel.x) : '?'}`);
  check(`${theme}: the Output is at the bottom of the main column`, Boolean(dock) && dock.y + dock.height >= 900 - 60, `the dock ended at ${dock ? Math.round(dock.y + dock.height) : '?'} of 900`);
  const lum = await page.evaluate(() => {
    const [r, g, b] = getComputedStyle(document.querySelector('.run-output')).backgroundColor.match(/\d+/g).map(Number);
    const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  });
  check(`${theme}: the Output background is dark`, lum < 0.2, `the luminance was ${lum.toFixed(3)}`);
  await page.close();
}

// 2. Only this run's lines; the level filter and the search narrow them; Copy and Download carry them.
{
  const page = await shoot({ runId: 'tr-training', permissions: ['clipboard-read', 'clipboard-write'] });
  await page.waitForSelector('.run-output-line');
  let count = await page.locator('.run-output-line').count();
  check('the dock shows this run\'s lines only', count === 9 && (await page.getByText('another attempt line').count()) === 0 && (await page.getByText('job level line').count()) === 0, `${count} lines showed`);
  await page.getByLabel('Lowest level shown').selectOption('error');
  count = await page.locator('.run-output-line').count();
  check('Errors only hides the INFO lines', count === 3, `${count} lines showed`);
  await page.getByLabel('Lowest level shown').selectOption('info');
  count = await page.locator('.run-output-line').count();
  check('Info and up brings them back', count === 9, `${count} lines showed`);
  await page.getByLabel('Search the output').fill('checkpoint');
  count = await page.locator('.run-output-line').count();
  check('the search narrows the lines', count === 3, `${count} lines showed`);
  await page.getByLabel('Search the output').fill('');
  await page.getByRole('button', { name: 'Copy the output' }).click();
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  const clipLines = clip.split('\n');
  check('Copy carries this run\'s shown lines', clipLines.length === 9 && clipLines.every((l) => /^\d{2}:\d{2}:\d{2} (DEBUG|INFO|WARN|ERROR) /.test(l)) && !clip.includes('another attempt line'), `${clipLines.length} lines, first "${clipLines[0]}"`);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download as .log' }).click()]);
  check('the download is named for the run', download.suggestedFilename() === 'run-tr-training.log', `the name was "${download.suggestedFilename()}"`);
  const file = path.join(os.tmpdir(), `run-output-download-${process.pid}.log`);
  await download.saveAs(file);
  const text = fs.readFileSync(file, 'utf8');
  check('the download holds only this run\'s shown lines', text.split('\n').length === 9 && !text.includes('another attempt line'), `${text.split('\n').length} lines`);
  fs.rmSync(file);
  await page.close();
}

// 3. The three sizes by the buttons, and the choice the browser remembers after a reload.
{
  const page = await shoot({ runId: 'tr-training' });
  await page.waitForSelector('.run-output-line');
  check('the dock opens at half', (await sizeOf(page)) === 'half' && Math.abs((await ratio(page)) - 0.42) < 0.03, `size ${await sizeOf(page)}, ratio ${(await ratio(page)).toFixed(2)}`);
  await page.getByRole('button', { name: 'Full height' }).click();
  check('Full height fills the main column', (await sizeOf(page)) === 'full' && (await ratio(page)) > 0.95, `size ${await sizeOf(page)}, ratio ${(await ratio(page)).toFixed(2)}`);
  await page.getByRole('button', { name: 'One line' }).click();
  const bar = await page.locator('.run-output').boundingBox();
  check('One line is a bar', (await sizeOf(page)) === 'line' && bar.height < 60, `size ${await sizeOf(page)}, height ${bar.height}`);
  await page.getByRole('button', { name: 'Open Output' }).click();
  check('the toggle returns to half', (await sizeOf(page)) === 'half' && Math.abs((await ratio(page)) - 0.42) < 0.03, `size ${await sizeOf(page)}, ratio ${(await ratio(page)).toFixed(2)}`);
  await page.reload();
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(400);
  check('the size survives a reload', (await sizeOf(page)) === 'half' && (await page.evaluate(() => localStorage.getItem('occiplab.run.outputSize'))) === 'half', `size ${await sizeOf(page)}`);
  await page.close();
}

// 4. A failed run opens a little taller with nothing stored, and takes a stored size when there is one.
{
  const page = await shoot({ runId: 'tr-failed-memory' });
  await page.waitForSelector('.run-output-line');
  check('a failed run opens at 66% with nothing stored', (await sizeOf(page)) === 'failed' && Math.abs((await ratio(page)) - 0.66) < 0.03, `size ${await sizeOf(page)}, ratio ${(await ratio(page)).toFixed(2)}`);
  await page.close();
}
{
  const page = await shoot({ runId: 'tr-failed-memory', storedSize: 'line' });
  await page.waitForSelector('.run-output');
  check('a stored size beats the failed opening', (await sizeOf(page)) === 'line', `size ${await sizeOf(page)}`);
  await page.close();
}

// 5. Following: a new line arrives through the live stream and is visible at the bottom; after scrolling up
// the place holds and "Jump to latest" returns.
{
  const live = [];
  // A short window, so the half dock overflows and the reader can scroll up out of the newest line.
  const page = await shoot({ runId: 'tr-training', live, height: 480 });
  await page.waitForSelector('.run-output-line');
  live.push([liveLine(0, 'live line one'), liveLine(1, 'live line two')]);
  await seen(page, 'live line one');
  check('a new line follows to the bottom', (await distanceFromBottom(page)) < 40, `${await distanceFromBottom(page)} px from the bottom`);
  await page.evaluate(() => { document.querySelector('.run-output-log').scrollTop = 0; });
  await page.waitForTimeout(300);
  live.push([liveLine(2, 'live line three')]);
  await seen(page, 'live line three');
  const top = await page.evaluate(() => document.querySelector('.run-output-log').scrollTop);
  check('scrolling up holds the place', top < 50, `the scroller sat at ${top}`);
  check('Jump to latest appears', (await page.getByRole('button', { name: 'Jump to latest' }).count()) === 1, 'the button is missing');
  await page.getByRole('button', { name: 'Jump to latest' }).click();
  await page.waitForTimeout(200);
  check('Jump to latest returns to the bottom', (await distanceFromBottom(page)) < 40 && (await page.getByRole('button', { name: 'Jump to latest' }).count()) === 0, `${await distanceFromBottom(page)} px from the bottom`);
  await page.close();
}

// 6. The deleted job: the logs history answers 404, so the dock is one sentence and no controls.
{
  const page = await shoot({ runId: 'tr-training', logs404: true, events404: true, quiet: true });
  check('the deleted job says so', (await page.getByText('The Output went with the deleted job').count()) === 1, 'the sentence is missing');
  const controls = await page.locator('.run-output button, .run-output input, .run-output select').count();
  check('the deleted job has no controls', controls === 0, `${controls} controls showed`);
  await page.close();
}

// The screenshots: the five states in light and dark at 1440x900, and half and failed in light at 1280x800
// and 390x844.
const STATES = [
  ['half', {}],
  ['full', { act: 'Full height' }],
  ['line', { act: 'One line' }],
  ['failed', { runId: 'tr-failed-memory' }],
  ['gone', { logs404: true, events404: true, quiet: true }],
];
for (const theme of ['light', 'dark']) {
  for (const [state, opts] of STATES) {
    const page = await shoot({ theme, runId: opts.runId ?? 'tr-training', ...opts });
    if (opts.act) await page.getByRole('button', { name: opts.act }).click();
    await page.waitForTimeout(200);
    await page.screenshot({ path: `e2e/out/run-output-${state}-${theme}-1440.png` });
    await page.close();
  }
}
for (const [state, opts] of STATES.filter(([state]) => state === 'half' || state === 'failed')) {
  for (const [width, height] of [
    [1280, 800],
    [390, 844],
  ]) {
    const page = await shoot({ runId: opts.runId ?? 'tr-training', width, height, ...opts });
    await page.waitForTimeout(200);
    await page.screenshot({ path: `e2e/out/run-output-${state}-light-${width}.png` });
    await page.close();
  }
}

console.log('problems:', problems.length ? problems.slice(0, 5) : 'none');
await browser.close();
process.exit(problems.length ? 1 : 0);
