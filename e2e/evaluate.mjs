// Real-browser check of Evaluate a model (#264): the ten states of the mocks in light and dark, the result at 390 px, one start POST with an
// Idempotency-Key, polling that stops when the run is over, and a hostile class name drawn as text. The API is mocked with the app's fixtures.
// Screenshots land in e2e/out/evaluate-<state>[-dark|-narrow].png, for comparing with docs/design/264-evaluate-model/mocks/.
import { launch } from './browser.mjs';
import fs from 'node:fs';

const FIX = new URL('../src/test/fixtures/', import.meta.url);
const contract = JSON.parse(fs.readFileSync(new URL('training-contract.json', FIX), 'utf8'));
const FRAME = fs.readFileSync(new URL('./media/frame.png', import.meta.url));
const APP = process.env.APP ?? 'http://localhost:5173';
const HOSTILE = '<img src=x onerror=alert(1)>';

const version = { versionId: 'dsv_3', jobId: '1001', datasetId: 'ds_1', datasetName: 'Parking lot cams', number: 3, name: 'v3', notes: '', createdAt: '2026-12-01T10:00:00+00:00', source: 'draft', state: 'ready', error: null, frameCount: 3200, classCounts: { car: 2000, person: 900, truck: 200, bike: 100 }, split: { train: 2560, val: 640 } };
const dataset = { datasetId: 'ds_1', name: 'Parking lot cams', createdAt: '2026-12-01T10:00:00+00:00', updatedAt: '2026-12-01T10:00:00+00:00', sourceJobIds: ['1001'], sourceVideo: 'lot.mp4', jobDeleted: false, versionCount: 3, newestVersion: version, frameCount: 3200, classCounts: version.classCounts, outputsCount: 2, sizeBytes: 1572864 };
const SPLITS = [{ id: 'val', label: 'Validation', help: '', frames: 640 }, { id: 'train', label: 'Training', help: '', frames: 2560 }, { id: 'all', label: 'All frames', help: '', frames: 3200 }];
const cand = (runId, over = {}) => ({ runId, baseModel: 'yolo26s', family: 'ultralytics.detect', task: 'detect', evaluable: true, placement: 'machine', sameVersion: false, sameVideo: false, finishedAt: '2026-12-18T12:00:00+00:00', finalMetrics: { map5095: 0.61 }, trainedOn: { datasetId: 'ds_1', datasetName: 'Parking lot cams', versionId: 'dsv_3', versionName: 'v3', versionNumber: 3 }, classes: { model: 4, shared: 4, modelOnly: [], versionOnly: [] }, ...over });
const CANDIDATES = {
  models: [
    cand('train-a', { placement: 'cloud' }),
    cand('train-b', { baseModel: 'yolo26n', finishedAt: '2026-12-09T12:00:00+00:00', finalMetrics: { map5095: 0.57 }, classes: { model: 4, shared: 2, modelOnly: ['bus'], versionOnly: ['truck', 'bike'] } }),
    cand('train-c', { baseModel: 'yolo26n-seg', task: 'segment', placement: 'cloud', evaluable: false, disabledReason: 'family', disabledMessage: 'Evaluating segmentation models comes later.', finalMetrics: { map5095: 0.49 } }),
    cand('train-d', { baseModel: 'rfdetr-base', placement: 'cloud', evaluable: false, disabledReason: 'family', disabledMessage: 'This kind of model cannot be evaluated yet.', finalMetrics: { map5095: 0.66 } }),
    cand('train-e', { baseModel: 'yolo26m', placement: 'cloud', evaluable: false, disabledReason: 'not-yet', disabledMessage: 'The weights no longer match the checksum recorded at the end of training.', finalMetrics: { map5095: 0.63 } }),
  ],
  splits: SPLITS,
};

const NAMES = ['car', 'person', 'truck', 'bike'];
const OUTS = ['missed missed false-alarm', 'false-alarm false-alarm false-alarm missed', 'missed wrong-class', 'missed missed found', 'false-alarm wrong-class', 'missed false-alarm', 'wrong-class wrong-class', 'missed missed missed', 'false-alarm found found', 'missed false-alarm found', 'wrong-class missed', 'false-alarm false-alarm'];
function frameFor(i, hostile) {
  const outs = OUTS[i % OUTS.length].split(' ');
  const truths = [];
  const predictions = [];
  outs.forEach((o, k) => {
    const x = 0.06 + ((k * 0.27 + i * 0.031) % 0.62);
    const y = 0.1 + ((k * 0.19 + i * 0.047) % 0.45);
    const box = [x, y, x + 0.16, y + 0.28];
    const cls = (i + k) % 4;
    if (o === 'missed') truths.push({ classId: cls, box, outcome: 'missed' });
    if (o === 'false-alarm') predictions.push({ classId: cls, box, outcome: 'false-alarm', confidence: 0.31 + 0.05 * k });
    if (o === 'wrong-class') { truths.push({ classId: cls, box, outcome: 'wrong-class' }); predictions.push({ classId: (cls + 1) % 4, box: box.map((v) => v + 0.004), outcome: 'wrong-class', confidence: 0.55 }); }
    if (o === 'found') { truths.push({ classId: cls, box, outcome: 'found' }); predictions.push({ classId: cls, box, outcome: 'found', confidence: 0.72 }); }
  });
  if (hostile && i === 0) truths.push({ classId: 0, box: [0.7, 0.6, 0.85, 0.9], outcome: 'missed' });
  return { index: i + 1, frame: [1204, 87, 2210, 645, 2873, 1530, 391, 1977, 2402, 58, 3011, 1122][i % 12] + Math.floor(i / 12) * 5, width: 1920, height: 1080, misses: 1, falseAlarms: 1, truths, predictions };
}
function doc({ names = NAMES, mismatch = false, hostile = false, weak = false } = {}) {
  const ns = hostile ? [HOSTILE, ...names.slice(1)] : names;
  const shared = mismatch ? ['car', 'person'] : ns;
  const classes = mismatch
    ? [{ name: 'car', inModel: true, inVersion: true }, { name: 'person', inModel: true, inVersion: true }, { name: 'bus', inModel: true, inVersion: false }, { name: 'truck', inModel: false, inVersion: true }, { name: 'bike', inModel: false, inVersion: true }]
    : ns.map((name) => ({ name, inModel: true, inVersion: true }));
  const matrix = mismatch ? [[3921, 118, 773], [96, 1240, 594], [212, 181, 0]] : [[4421, 63, 54, 6, 268], [41, 1468, 5, 74, 342], [88, 3, 502, 2, 17], [4, 91, 1, 256, 36], [209, 164, 42, 38, 0]];
  const scores = mismatch
    ? [[0, 4812, 598, 0.87, 0.8, 0.88, 0.57], [1, 1930, 402, 0.76, 0.64, 0.71, 0.46]]
    : [[0, 4812, 598, 0.93, 0.92, 0.96, 0.72], [1, 1930, 402, 0.84, 0.76, 0.8, 0.55], [2, 612, 187, 0.89, 0.82, 0.86, 0.62], [3, 388, 121, 0.78, 0.66, 0.7, 0.43]];
  return {
    type: 'evaluation', version: 1, scorerVersion: 1, evaluationId: 'ev_0123456789abcdef', split: 'val', classes,
    frames: { evaluated: 640, inSplit: 640, sampled: false },
    settings: { confidence: mismatch ? 0.38 : 0.42, iou: 0.7, collectConfidence: 0.001, maxDetections: 100, imageSize: 640 },
    metrics: weak ? { precision: 0.12, recall: 0.09, map50: 0.08, map5095: 0.04 } : mismatch ? { precision: 0.81, recall: 0.72, map50: 0.76, map5095: 0.51 } : { precision: 0.86, recall: 0.79, map50: 0.83, map5095: 0.58 },
    perClass: scores.map(([classId, objects, frames, precision, recall, map50, map5095]) => ({ classId, objects, frames, precision, recall, map50, map5095 })),
    unmatched: mismatch ? { modelOnly: [{ classId: 2, predicted: 37 }], versionOnly: [{ classId: 3, objects: 388 }, { classId: 4, objects: 120 }] } : { modelOnly: [], versionOnly: [] },
    confusion: { confidence: mismatch ? 0.38 : 0.42, iou: 0.5, classes: [...shared, 'background'], matrix },
    worst: Array.from({ length: 24 }, (_, i) => frameFor(i, hostile)),
    errorFrames: Array.from({ length: mismatch ? 198 : 312 }, (_, i) => [i, 1, 0]),
  };
}
const ev = (over = {}) => ({
  evaluationId: 'ev_0123456789abcdef', datasetId: 'ds_1', versionId: 'dsv_3', state: 'COMPLETED', stage: null, percent: 100, error: null, placement: 'cloud', split: 'val',
  createdAt: '2026-12-22T14:08:00+00:00', finishedAt: '2026-12-22T14:12:00+00:00', classes: NAMES,
  model: { baseModel: 'yolo26s', deleted: false, family: 'ultralytics.detect', runId: 'train-a', task: 'detect', trainedOnDataset: 'Parking lot cams', trainedOnVersion: 'v3', weightsSha256: 'a'.repeat(64) },
  document: doc(), ...over,
});
const EARLIER = [ev(), ev({ evaluationId: 'ev_aaaaaaaaaaaaaaaa', state: 'FAILED', split: 'all', createdAt: '2026-12-19T09:41:00+00:00', document: null, model: { ...ev().model, baseModel: 'yolo26n' } })];

const RESULT = {
  'result-queued': ev({ state: 'QUEUED', percent: 0, document: null }),
  'result-running': ev({ state: 'RUNNING', stage: 'predicting', percent: 46, document: null }),
  'result-failed': ev({ state: 'FAILED', error: 'The model could not be evaluated.', document: null }),
  'result-cancelled': ev({ state: 'CANCELLED', document: null }),
  'result-complete': ev(),
  'result-weak': ev({ document: doc({ weak: true }) }),
  'result-mismatch': ev({ placement: 'machine', model: { ...ev().model, baseModel: 'yolo26n', runId: 'train-b' }, classes: ['car', 'person', 'bus', 'truck', 'bike'], document: doc({ mismatch: true }) }),
};
const WANT = {
  // The start part now lives at /tools/evaluate; its h1 is the app header's, outside the frame the text is read from, so the hint is the marker.
  'start-loading': ['You can leave this page. The run shows in Runs.'],
  'start-empty': ['You have no trained model yet.', 'Train a model on this version'],
  'start-list': ['4 of 4 classes match', '2 of 4 classes match. Not in this version: bus. Only in this version: truck, bike.', 'Evaluating segmentation models comes later.', 'Recent evaluations'],
  'start-limit': ['An evaluation is already running.'],
  'result-queued': ['Waiting for a GPU worker', 'Cancel'],
  'result-running': ['Predicting · 46%', 'Cancel'],
  'result-failed': ['The model could not be evaluated.', 'Evaluate again'],
  'result-cancelled': ['This evaluation was cancelled.', 'Evaluate again'],
  'result-complete': ['Precision', 'mAP50-95', 'Precision and recall are measured at 42% confidence, where this model scores best.', 'Scores by class', 'Frames with the most errors', '1–12 of 24', 'Open in Review'],
  'result-mismatch': ['Scored on 2 shared classes (car, person).', 'Not scored: bus', 'Evaluated on your machine'],
};

let current = 'start-list';
let evalReads = 0;
const posts = [];
const problems = [];
const json = (route, body, status = 200) => route.fulfill({ status, contentType: status >= 400 ? 'application/problem+json' : 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });

const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.addInitScript(() => localStorage.setItem('onboarding_done', '1'));
page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
page.on('dialog', (d) => { problems.push('dialog: ' + d.message()); void d.dismiss(); });
await page.route('**/config.json', (r) => json(r, { apiBaseUrl: 'http://api.test' }));
await page.route('http://img.test/**', (r) => r.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: FRAME }));
await page.route('http://api.test/**', async (route) => {
  const p = new URL(route.request().url()).pathname;
  const m = route.request().method();
  if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
  if (p === '/api/v1/auth/config') return json(route, { mode: 'disabled' });
  if (p === '/api/v1/me') return json(route, { userId: 1, displayName: 'Dulanjan M.', status: 'active' });
  if (p === '/api/v1/me/preferences') return json(route, {});
  if (p === '/api/v1/me/notifications') return json(route, { items: [], unreadCount: 0, nextCursor: null });
  if (p === '/api/v1/me/activity') return json(route, { items: [], recent: [], activitySeenAt: null });
  if (p === '/health/ready') return json(route, { status: 'ready' });
  if (p === '/api/v1/catalog/training-contract') return json(route, contract);
  if (p === '/api/v1/datasets') return json(route, { items: [dataset] });
  if (p === '/api/v1/datasets/ds_1') return json(route, dataset);
  if (p === '/api/v1/datasets/ds_1/versions') return json(route, { items: [version] });
  if (p === '/api/v1/datasets/ds_1/versions/dsv_3') return json(route, version);
  if (p === '/api/v1/runs' && m === 'GET') return json(route, { items: [], nextCursor: null });
  if (p === '/api/v1/jobs/1001') return json(route, { code: 'http.404' }, 404);
  const base = '/api/v1/datasets/ds_1/versions/dsv_3/evaluations';
  if (p === `${base}/candidates`) {
    if (current === 'start-loading') await new Promise((r) => setTimeout(r, 4000));
    return json(route, current === 'start-empty' ? { models: [], splits: SPLITS } : CANDIDATES);
  }
  if (p === base && m === 'GET') return json(route, { items: current === 'start-list' || current === 'start-limit' ? EARLIER : [] });
  if (p === base && m === 'POST') {
    posts.push({ key: route.request().headers()['idempotency-key'], body: route.request().postDataJSON() });
    if (current === 'start-limit') return json(route, { code: 'http.409', title: 'Conflict', status: 409, detail: 'An evaluation is already running.' }, 409);
    current = 'result-queued';
    return json(route, RESULT['result-queued'], 202);
  }
  if (p === `${base}/ev_0123456789abcdef` && m === 'GET') { evalReads += 1; return json(route, RESULT[current] ?? RESULT['result-complete']); }
  if (p === `${base}/ev_0123456789abcdef/frames`) return json(route, { frames: Array.from({ length: 24 }, (_, i) => ({ index: i + 1, frame: frameFor(i).frame, url: `http://img.test/f${i + 1}.png` })) });
  if (p.endsWith('/review-opened')) return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } });
  if (p.endsWith('/events') || p.endsWith('/job-updates')) return json(route, { code: 'http.503' }, 503);
  return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
});

const fail = [];
const check = (ok, what) => { console.log(ok ? 'PASS' : 'FAIL', what); if (!ok) fail.push(what); };
fs.mkdirSync('e2e/out', { recursive: true });
const theme = async (t) => { await page.evaluate((x) => { document.documentElement.dataset.theme = x; }, t); await page.waitForTimeout(250); };
// The start states live at the Evaluate tool now (#837); one evaluation's states stay at the old address.
const url = (state) => (state.startsWith('result-') ? `${APP}/datasets/ds_1/dsv_3/evaluate-model?evaluation=ev_0123456789abcdef` : `${APP}/tools/evaluate?dataset=ds_1&version=dsv_3`);

for (const state of Object.keys(WANT)) {
  current = state;
  // The app scrolls inside its frame, so the page is made tall enough to show the whole result, as the mocks are.
  await page.setViewportSize({ width: 1440, height: state === 'result-complete' || state === 'result-mismatch' ? 1750 : 900 });
  await page.goto(url(state));
  if (state === 'start-loading') {
    await page.getByRole('status', { name: 'Loading your models' }).waitFor({ timeout: 8000 });
  } else if (state === 'start-limit') {
    await page.getByRole('radiogroup', { name: 'Model to evaluate' }).waitFor({ timeout: 15000 });
    await page.getByRole('button', { name: 'Start evaluation', exact: true }).click();
    await page.getByRole('alert').first().waitFor({ timeout: 8000 });
  } else if (state.startsWith('start-')) {
    await page.getByRole('heading', { level: 1 }).waitFor({ timeout: 15000 });
    if (state !== 'start-empty') await page.getByRole('radiogroup', { name: 'Model to evaluate' }).waitFor({ timeout: 15000 });
    else await page.getByText('You have no trained model yet.').waitFor({ timeout: 15000 });
  } else {
    await page.getByRole('heading', { level: 1 }).waitFor({ timeout: 15000 });
    if (state === 'result-complete' || state === 'result-mismatch') {
      await page.getByRole('region', { name: 'Frames with the most errors' }).waitFor({ timeout: 15000 });
      await page.waitForFunction(() => document.querySelectorAll('.ev-picture img').length >= 12 && [...document.querySelectorAll('.ev-picture img')].every((i) => i.complete), null, { timeout: 8000 });
      await page.getByRole('figure').first().waitFor({ timeout: 8000 });
    }
  }
  if (state === 'start-list') {
    // The models that cannot be evaluated are collapsed (#640): the row text is only there once the disclosure is open.
    check(await page.getByRole('radiogroup', { name: 'Model to evaluate' }).getByRole('radio').count() === 2, 'start-list: only the evaluable models are radios');
    check(!(await page.getByText('Evaluating segmentation models comes later.').isVisible()), 'start-list: blocked rows are collapsed');
    await page.getByRole('button', { name: /^Show 3 models that cannot be evaluated$/ }).click();
  }
  const text = await page.locator('main, .view-slot').first().innerText();
  for (const w of WANT[state]) check(text.includes(w), `${state}: shows "${w}"`);
  if (state === 'start-list') {
    const primaries = await page.locator('.btn-primary:visible').count();
    check(primaries === 1, 'start-list: one primary button');
    await page.getByRole('radio', { name: /Training/ }).click();
    check((await page.locator('.ev-note').count()) === 0, 'start-list: no overlap note for another version');
    await page.getByRole('radio', { name: /Validation/ }).click();
  }
  await page.waitForTimeout(400);
  await page.screenshot({ path: `e2e/out/evaluate-${state}.png` });
  await theme('dark');
  await page.screenshot({ path: `e2e/out/evaluate-${state}-dark.png` });
  await theme('light');
}

// The note for a model that trained on the frames being scored.
current = 'start-list';
CANDIDATES.models[0].sameVersion = true;
await page.goto(url('start-list'));
await page.getByRole('radio', { name: /Training/ }).click();
check(await page.getByText('The model trained on these frames, so the scores will look better than they are.').isVisible(), 'start-list&split=training: the overlap note shows');
await page.screenshot({ path: 'e2e/out/evaluate-start-list-training.png' });
CANDIDATES.models[0].sameVersion = false;

// Start once, with a key, and land on the Runs page with the new run on top.
current = 'start-list';
posts.length = 0;
await page.goto(url('start-list'));
await page.getByRole('radiogroup', { name: 'Model to evaluate' }).waitFor({ timeout: 15000 });
await page.getByRole('button', { name: 'Start evaluation', exact: true }).click();
await page.waitForFunction(() => location.pathname === '/runs', undefined, { timeout: 10000 });
check(posts.length === 1 && /^[0-9a-f-]{36}$/.test(posts[0].key ?? '') && posts[0].body.modelRunId === 'train-a' && posts[0].body.split === 'val', 'start: one POST with the model, the split and an Idempotency-Key');
{
  const search = new URL(page.url()).searchParams;
  check(search.get('kind') === 'evaluation' && search.get('dataset') === 'ds_1', `start: lands on Runs filtered to the evaluations (${page.url()})`);
}

// Polling: while the run is active the page reads it again; once it is complete it stops.
current = 'result-running';
await page.goto(url('result-running'));
await page.getByText(/Predicting/).first().waitFor({ timeout: 8000 });
evalReads = 0;
await page.waitForTimeout(5500);
check(evalReads >= 2, `polling: reads again while running (${evalReads} reads)`);
current = 'result-complete';
await page.waitForTimeout(2600);
await page.getByRole('region', { name: 'Frames with the most errors' }).waitFor({ timeout: 8000 });
evalReads = 0;
await page.waitForTimeout(5000);
check(evalReads === 0, `polling: stops once it is complete (${evalReads} reads)`);

// The result at 390 px: no sideways scroll on the page, the class table scrolls inside its card.
current = 'result-complete';
await page.setViewportSize({ width: 390, height: 4200 });
await page.goto(url('result-complete'));
await page.getByRole('region', { name: 'Frames with the most errors' }).waitFor({ timeout: 15000 });
await page.waitForTimeout(800);
// The app scrolls inside .view-slot, so that is what is measured (the page itself never scrolls), in both themes (#642).
const slotOverflow = () => page.evaluate(() => { const slot = document.querySelector('.view-slot'); return slot ? slot.scrollWidth - slot.clientWidth : -1; });
check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'narrow: no horizontal scroll');
check((await slotOverflow()) === 0, `narrow result (light): .view-slot does not scroll sideways (${await slotOverflow()} px)`);
await page.screenshot({ path: 'e2e/out/evaluate-result-complete-narrow.png' });
await theme('dark');
check((await slotOverflow()) === 0, `narrow result (dark): .view-slot does not scroll sideways (${await slotOverflow()} px)`);
await page.screenshot({ path: 'e2e/out/evaluate-result-complete-narrow-dark.png' });
await theme('light');

// Every score in the longest band word, 'Needs work' (#648): at 390 px and at 1366 px no tile child may reach past its tile, in both themes.
const tileOverflow = () => page.evaluate(() => [...document.querySelectorAll('.res-tile')].flatMap((t) => { const r = t.getBoundingClientRect(); return [...t.querySelectorAll('*')].filter((c) => { const b = c.getBoundingClientRect(); return b.width > 0 && (b.right > r.right + 0.5 || b.left < r.left - 0.5); }).map((c) => c.className || c.tagName); }));
current = 'result-weak';
for (const [w, h] of [[390, 4200], [1366, 2200]]) {
  await page.setViewportSize({ width: w, height: h });
  await page.goto(url('result-complete'));
  await page.getByRole('region', { name: 'Frames with the most errors' }).waitFor({ timeout: 15000 });
  for (const t of ['dark', 'light']) {
    await theme(t);
    const words = await page.locator('.res-tile .res-word.bad').count();
    const over = await tileOverflow();
    check(words === 4 && over.length === 0, `weak scores at ${w} px (${t}): four 'Needs work' pills, nothing reaches past its tile (${words} pills, ${JSON.stringify(over)})`);
    await page.screenshot({ path: `e2e/out/evaluate-result-weak-${w}-${t}.png` });
  }
}
await theme('light');

// The model list at 390 px (#636): the cards fit the width and the page does not scroll sideways. The app scrolls inside .view-slot,
// so the page itself never shows it; the cards, the frame choice and that container are measured.
current = 'start-list';
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(url('start-list'));
await page.getByRole('radiogroup', { name: 'Model to evaluate' }).waitFor({ timeout: 15000 });
await page.waitForTimeout(500);
for (const t of ['light', 'dark']) {
  await theme(t);
  const over = await page.evaluate(() => {
    const slot = document.querySelector('.view-slot');
    const edge = window.innerWidth;
    const wide = [...document.querySelectorAll('.ev-tool-cards, .ev-tool-card, .ev-tool-card-sub, .ev-tool-note')].filter((e) => e.getBoundingClientRect().right > edge + 1).map((e) => e.className);
    return { slotScroll: slot ? slot.scrollWidth - slot.clientWidth : 0, wide };
  });
  check(over.slotScroll <= 1 && over.wide.length === 0, `narrow start-list (${t}): the cards fit 390 px, no sideways scroll (${JSON.stringify(over)})`);
  await page.screenshot({ path: `e2e/out/evaluate-start-list-narrow${t === 'dark' ? '-dark' : ''}.png` });
}
await theme('light');
await page.setViewportSize({ width: 1440, height: 900 });

// A larger view, the switches, and the pager.
await page.goto(url('result-complete'));
const card = page.getByRole('region', { name: 'Frames with the most errors' });
await card.waitFor({ timeout: 15000 });
await card.getByRole('button', { name: 'Next' }).click();
check(await card.getByText('13–24 of 24').isVisible(), 'pager: the second page shows 13–24');
await card.getByRole('button', { name: 'Previous' }).click();
await card.getByRole('button', { name: 'Labels' }).click();
check((await card.locator('.ev-scope').getAttribute('data-truths')) === 'off', 'switch: Labels off');
await card.getByRole('button', { name: 'Labels' }).click();
await card.locator('.ev-pic').first().click();
await page.getByRole('dialog').waitFor({ timeout: 5000 });
await page.waitForTimeout(400);
await page.screenshot({ path: 'e2e/out/evaluate-larger-view.png' });
await page.keyboard.press('Escape');

// A class name that holds markup is drawn as text, in the table, the labels and the matrix, and nothing runs.
RESULT['result-complete'] = ev({ document: doc({ hostile: true }) });
await page.goto(url('result-complete'));
await page.getByRole('region', { name: 'Scores by class' }).waitFor({ timeout: 15000 });
await page.waitForTimeout(800);
const bodyText = await page.locator('body').innerText();
check(bodyText.includes(HOSTILE), 'xss: the name is on the page as text');
check((await page.locator('img[onerror], img[src="x"]').count()) === 0, 'xss: no image was made from it');
await page.setViewportSize({ width: 1440, height: 1750 });
await page.screenshot({ path: 'e2e/out/evaluate-hostile-name.png' });

check(problems.length === 0, 'no page errors or dialogs ' + problems.join('; '));
await browser.close();
if (fail.length) { console.log('FAILED:', fail.length); process.exit(1); }
console.log('evaluate: all passed');
