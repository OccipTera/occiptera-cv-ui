// Real-browser check of Try a model (#267): the ten states of the mocks in light and dark, the two narrow states at 390 px,
// one start POST with an Idempotency-Key, the image POST's raw bytes, the Confidence slider filtering at once and the
// download carrying it, polling that stops when the run is over, and a hostile class name drawn as text.
// The API is mocked with the app's fixtures and the mock's own data (names, counts, classes, 25%).
// Screenshots land in e2e/out/try-model-<state>[-dark|-narrow].png, for comparing with docs/design/267-try-a-model/mocks/.
import { launch } from './browser.mjs';
import fs from 'node:fs';

const FIX = new URL('../src/test/fixtures/', import.meta.url);
const contract = JSON.parse(fs.readFileSync(new URL('training-contract.json', FIX), 'utf8'));
const clip = fs.readFileSync(new URL('./media/clip.webm', import.meta.url));
const frame = fs.readFileSync(new URL('./media/frame.png', import.meta.url));
const APP = process.env.APP ?? 'http://localhost:5173';
const HOSTILE = '<img src=x onerror=alert(1)>';
const RUN = 'train-3f2c9a71';
const MODEL = 'yolo26n-warehouse-0412';
const SEG_MODEL = 'yolo26n-seg-warehouse-0414';
// The class colours the mock draws with, so the pictures compare directly; the app takes them from the person's palette.
const PALETTE = ['#ff6a00', '#3480f3', '#12a594'];

// The mock's drawing is 1600 x 900; its boxes and outlines normalise into the document's 0..1 space.
const n4 = (v) => Number(v.toFixed(4));
const norm = ([x1, y1, x2, y2]) => [n4(x1 / 1600), n4(y1 / 900), n4(x2 / 1600), n4(y2 / 900)];
// [class, confidence, x1, y1, x2, y2] in the drawing's 1600 x 900, as the mock's DETS.
const DETS = [
  ['person', 0.87, 470, 388, 582, 692],
  ['person', 0.64, 1040, 298, 1128, 532],
  ['forklift', 0.93, 606, 326, 954, 628],
  ['pallet', 0.81, 168, 560, 422, 752],
  ['pallet', 0.42, 1078, 600, 1362, 802],
];
const CLASSES = ['person', 'forklift', 'pallet'];
const detections = (over = DETS) => over.map(([name, confidence, x1, y1, x2, y2]) => ({ classId: CLASSES.indexOf(name), confidence, box: norm([x1, y1, x2, y2]) }));

// The mock's five outlines (a segmentation model's masks), normalised the same way.
const OUTLINES = [
  [[488, 412], [500, 390], [522, 390], [534, 412], [566, 448], [580, 568], [558, 570], [548, 520], [548, 600], [560, 690], [530, 690], [521, 620], [514, 690], [486, 690], [494, 590], [492, 520], [482, 570], [471, 566], [478, 470]],
  [[1056, 318], [1064, 300], [1080, 300], [1088, 318], [1114, 344], [1126, 436], [1108, 438], [1102, 398], [1102, 460], [1110, 530], [1088, 530], [1082, 478], [1076, 530], [1054, 530], [1060, 450], [1058, 398], [1050, 438], [1041, 434], [1046, 362]],
  [[706, 330], [856, 338], [856, 460], [916, 460], [952, 496], [952, 562], [938, 604], [906, 626], [874, 606], [786, 590], [752, 628], [710, 600], [660, 600], [610, 600], [610, 588], [660, 588], [660, 340], [692, 340], [696, 450], [706, 460]],
  [[186, 565], [405, 565], [405, 720], [420, 722], [420, 752], [170, 752], [170, 722], [188, 720]],
  [[1098, 605], [1340, 605], [1340, 768], [1360, 771], [1360, 801], [1080, 801], [1080, 771], [1100, 768]],
];

const doc = ({ width = 1920, height = 1080, frames = { total: 9000, covered: 1800, stride: 3 }, items, classes = CLASSES } = {}) => ({
  type: 'prediction',
  version: 1,
  predictionId: 'pr_1123456789abcdef',
  task: 'detect',
  source: 'video',
  classes,
  width,
  height,
  frames,
  settings: { minConfidence: 0.05, iou: 0.7, maxDetections: 100, imageSize: 640 },
  items,
});
const VIDEO_DOC = doc({ items: [{ frame: 0, detections: detections() }] });
const IMAGE_DOC = doc({
  source: 'image',
  frames: { total: 1, covered: 1, stride: 1 },
  items: [{ frame: 0, detections: detections().map((d, i) => ({ ...d, polygon: OUTLINES[i].map(([x, y]) => [n4(x / 1600), n4(y / 900)]) })) }],
});
const NONE_DOC = doc({
  source: 'image',
  frames: { total: 1, covered: 1, stride: 1 },
  items: [{ frame: 0, detections: [{ classId: 0, confidence: 0.24, box: [0.3, 0.43, 0.36, 0.77] }, { classId: 1, confidence: 0.1, box: [0.38, 0.36, 0.6, 0.7] }, { classId: 2, confidence: 0.05, box: [0.1, 0.62, 0.26, 0.84] }] }],
});

const prediction = (over = {}) => ({
  predictionId: 'pr_1123456789abcdef',
  modelRunId: RUN,
  state: 'COMPLETED',
  stage: null,
  percent: 100,
  error: null,
  task: 'detect',
  source: 'video',
  sourceJobId: '1001',
  sourceName: 'Forklift aisle.mp4',
  createdAt: '2026-12-28T10:12:00+00:00',
  finishedAt: '2026-12-28T10:19:00+00:00',
  ...over,
});
const ONE = {
  running: prediction({ predictionId: 'pr_3123456789abcdef', state: 'RUNNING', stage: 'predicting', percent: 60, finishedAt: null }),
  failed: prediction({ predictionId: 'pr_2123456789abcdef', state: 'FAILED', percent: 40, error: 'The video is no longer available.', sourceName: 'Night shift.mp4', sourceJobId: '1002' }),
  'result-video': prediction(),
  'result-image': prediction({ predictionId: 'pr_0123456789abcdef', source: 'image', sourceJobId: null, sourceName: null }),
  'result-none': prediction({ predictionId: 'pr_4123456789abcdef', source: 'image', sourceJobId: null, sourceName: null }),
};
const DOC = { 'result-video': VIDEO_DOC, 'result-image': IMAGE_DOC, 'result-none': NONE_DOC };

// The mock's earlier results: an image, a video, a failed video; the dates the mock's table shows.
const EARLIER = [
  prediction({ predictionId: 'pr_0123456789abcdef', source: 'image', sourceJobId: null, sourceName: null, createdAt: '2026-12-27T16:30:00+00:00', finishedAt: '2026-12-27T16:32:00+00:00' }),
  prediction({ predictionId: 'pr_1123456789abcdef', createdAt: '2026-12-27T15:02:00+00:00', finishedAt: '2026-12-27T15:09:00+00:00' }),
  prediction({ predictionId: 'pr_2123456789abcdef', state: 'FAILED', percent: 40, error: 'The video is no longer available.', sourceName: 'Night shift.mp4', sourceJobId: '1002', createdAt: '2026-12-26T09:41:00+00:00', finishedAt: '2026-12-26T09:44:00+00:00' }),
];
const LIST = {
  'model-page': { runnable: true, reason: null, message: null, items: [] },
  'model-page-blocked': { runnable: false, reason: 'not-yet', message: 'This model was trained in the cloud. Only models trained on your own machine can be tried for now.', items: [] },
  start: { runnable: true, reason: null, message: null, items: EARLIER },
  'start-image': { runnable: true, reason: null, message: null, items: EARLIER },
  'start-empty': { runnable: true, reason: null, message: null, items: [] },
  running: { runnable: true, reason: null, message: null, items: [] },
  failed: { runnable: true, reason: null, message: null, items: [] },
  'result-video': { runnable: true, reason: null, message: null, items: [] },
  'result-image': { runnable: true, reason: null, message: null, items: [] },
  'result-none': { runnable: true, reason: null, message: null, items: [] },
};

// The mock's video list: three jobs with a video, named as the mock's rows.
const JOBS = [
  { jobId: '1001', name: 'Forklift aisle.mp4', status: 'COMPLETED', videoFile: 'clip-1001.mp4', createdAt: '2026-12-27T09:00:00+00:00', objectsCount: 0, activity: [] },
  { jobId: '1002', name: 'Loading bay, morning.mp4', status: 'COMPLETED', videoFile: 'clip-1002.mp4', createdAt: '2026-12-22T09:00:00+00:00', objectsCount: 0, activity: [] },
  { jobId: '1003', name: 'Dock door 3.mov', status: 'COMPLETED', videoFile: 'clip-1003.mp4', createdAt: '2026-12-18T09:00:00+00:00', objectsCount: 0, activity: [] },
];

// The clip's frames: 90 at 30 fps, in WebM's millisecond ticks, as e2e/player-states.mjs mocks them.
const TABLE = { v: 1, timescale: 1000, firstPts: 0, count: 90, runs: Array.from({ length: 90 }, (_, n) => [1, Math.round(((n + 1) * 1000) / 30) - Math.round((n * 1000) / 30)]), keyframes: [0], rotation: 0 };
const WORKSPACE = {
  job: { jobId: '1001', name: 'Forklift aisle.mp4', status: 'COMPLETED', video_file: 'clip.webm' },
  video: { fileName: 'clip.webm', width: 640, height: 360, fps: 30, frameCount: 90 },
  media: { videoUrl: '/api/v1/jobs/1001/video', frameTableState: 'ready', frameTableUrl: '/api/v1/jobs/1001/video/frames' },
  objects: [],
  workflow: { steps: { annotate: 'available', track: 'available', fix: 'locked', review: 'locked', train: 'locked' }, unlockedUpTo: 'track', trackingOutOfDate: false },
};

const modelDetail = (modelId = MODEL) => ({
  runId: RUN, jobId: '1001', datasetId: 'ds_1', datasetName: 'Warehouse floor', versionId: 'dsv_2', versionName: 'v2', versionNumber: 2,
  modelId, status: 'COMPLETED', settings: { modelId: 'yolo26n', epochs: 50, batchSize: 16, imageSize: 640 },
  startedAt: '2026-12-26T10:00:00+00:00', finishedAt: '2026-12-26T12:00:00+00:00', finalMetrics: { map50: 0.87 }, hasWeights: true,
});
const runDetail = { runId: RUN, status: 'COMPLETED', modelPath: null, family: 'ultralytics.detect', bestEpoch: 50, metrics: { epochs: [{ epoch: 50, map50: 0.87, map5095: 0.64 }], finalMetrics: {} } };

let current = 'start';
const posts = [];
const imagePosts = [];
const downloads = [];
let oneReads = 0;
const problems = [];
const json = (route, body, status = 200) => route.fulfill({ status, contentType: status >= 400 ? 'application/problem+json' : 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });

const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.addInitScript(() => localStorage.setItem('onboarding_done', '1'));
page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
page.on('dialog', (d) => { problems.push('dialog: ' + d.message()); void d.dismiss(); });
await page.route('**/config.json', (r) => json(r, { apiBaseUrl: 'http://api.test' }));
await page.route('http://img.test/**', (r) => r.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: frame }));
await page.route('http://api.test/**', async (route) => {
  const p = new URL(route.request().url()).pathname;
  const m = route.request().method();
  if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
  if (p === '/api/v1/auth/config') return json(route, { mode: 'disabled' });
  if (p === '/api/v1/me') return json(route, { userId: 1, displayName: 'Dulanjan M.', status: 'active' });
  if (p === '/api/v1/me/preferences') return json(route, { classPalette: PALETTE });
  if (p === '/api/v1/me/notifications') return json(route, { items: [], unreadCount: 0, nextCursor: null });
  if (p === '/api/v1/me/activity') return json(route, { items: [], recent: [], activitySeenAt: null });
  if (p === '/health/ready') return json(route, { status: 'ready' });
  if (p === '/api/v1/catalog/training-contract') return json(route, contract);
  if (p === `/api/v1/models/${RUN}`) return json(route, current === 'result-image' ? modelDetail(SEG_MODEL) : modelDetail());
  if (p === `/api/v1/training-runs/${RUN}`) return json(route, runDetail);
  if (p === `/api/v1/training-runs/${RUN}/package` || p === `/api/v1/training-runs/${RUN}/exports`) return json(route, { code: 'http.404' }, 404);
  const preds = `/api/v1/training-runs/${RUN}/predictions`;
  if (p === preds && m === 'GET') return current === 'model-page-404' ? json(route, { code: 'http.404' }, 404) : json(route, LIST[current] ?? LIST.start);
  if (p === preds && m === 'POST') {
    posts.push({ key: route.request().headers()['idempotency-key'], body: route.request().postDataJSON() });
    return json(route, ONE.running, 202);
  }
  if (p === `${preds}/image` && m === 'POST') {
    imagePosts.push({ type: route.request().headers()['content-type'], bytes: route.request().postDataBuffer()?.length ?? 0 });
    return json(route, ONE['result-image'], 202);
  }
  if (p.startsWith(`${preds}/pr_`) && m === 'GET') {
    const id = p.slice(preds.length + 1);
    if (id.endsWith('/document')) return json(route, DOC[current] ?? VIDEO_DOC);
    if (id.endsWith('/picture')) return json(route, { url: 'http://img.test/picture.jpg' });
    if (id.endsWith('/download')) {
      downloads.push(Object.fromEntries(new URL(route.request().url()).searchParams));
      return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{}' });
    }
    oneReads += 1;
    return json(route, ONE[current] ?? ONE['result-video']);
  }
  if (p === '/api/v1/jobs') return json(route, current === 'start-empty' ? { items: [], total: 0, nextCursor: null } : { items: JOBS, total: JOBS.length, nextCursor: null });
  if (p === '/api/v1/jobs/1001') return json(route, WORKSPACE);
  if (p === '/api/v1/jobs/1001/video-ticket') return json(route, { ticket: 't', expiresIn: 1800, rendition: route.request().postDataJSON()?.rendition ?? 'source' });
  if (p === '/api/v1/jobs/1001/video/frames') return json(route, TABLE);
  if (p === '/api/v1/jobs/1001/video') {
    const headers = { 'access-control-allow-origin': '*', 'accept-ranges': 'bytes', 'content-type': 'video/webm' };
    const range = route.request().headers()['range'];
    if (!range) return route.fulfill({ status: 200, headers, body: clip });
    const [a, b] = range.replace('bytes=', '').split('-');
    const start = Number(a);
    const end = b ? Number(b) : clip.length - 1;
    return route.fulfill({ status: 206, headers: { ...headers, 'content-range': `bytes ${start}-${end}/${clip.length}` }, body: clip.subarray(start, end + 1) });
  }
  if (p.endsWith('/events') || p.endsWith('/job-updates')) return json(route, { code: 'http.503' }, 503);
  return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
});

const fail = [];
const check = (ok, what) => { console.log(ok ? 'PASS' : 'FAIL', what); if (!ok) fail.push(what); };
fs.mkdirSync('e2e/out', { recursive: true });
const theme = async (t) => { await page.evaluate((x) => { document.documentElement.dataset.theme = x; }, t); await page.waitForTimeout(250); };
const url = (state) => {
  if (state === 'model-page' || state === 'model-page-blocked') return `${APP}/models/${RUN}`;
  const query = { running: 'pr_3123456789abcdef', failed: 'pr_2123456789abcdef', 'result-video': 'pr_1123456789abcdef', 'result-image': 'pr_0123456789abcdef', 'result-none': 'pr_4123456789abcdef' }[state];
  return query ? `${APP}/models/${RUN}/try?prediction=${query}` : `${APP}/models/${RUN}/try`;
};

const STATES = ['model-page', 'model-page-blocked', 'start', 'start-image', 'start-empty', 'running', 'failed', 'result-video', 'result-image', 'result-none'];
for (const state of STATES) {
  current = state;
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(url(state));
  await page.getByRole('heading', { level: 1 }).waitFor({ timeout: 15000 });
  if (state === 'start') await page.getByRole('radiogroup', { name: 'A video you have' }).waitFor({ timeout: 15000 });
  if (state === 'start-empty') await page.getByText('You have no video yet.').waitFor({ timeout: 15000 });
  if (state === 'start-image') {
    await page.getByRole('radio', { name: 'An image' }).click();
    await page.setInputFiles('input[aria-label="Picture file"]', { name: 'aisle-4-camera.png', mimeType: 'image/png', buffer: frame });
    await page.getByText('aisle-4-camera.png').waitFor({ timeout: 8000 });
  }
  if (state === 'result-video') await page.waitForFunction(() => document.querySelector('video')?.readyState >= 2, null, { timeout: 15000 });
  if (state === 'result-image') await page.waitForFunction(() => document.querySelector('img.try-picture')?.complete, null, { timeout: 15000 });
  if (state === 'result-none') await page.locator('.try-none').waitFor({ timeout: 15000 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `e2e/out/try-model-${state}.png` });
  await theme('dark');
  await page.screenshot({ path: `e2e/out/try-model-${state}-dark.png` });
  await theme('light');
}

// The model page: the Try button waits for the list, is disabled with its reason when the model cannot be tried,
// and is absent altogether when the list route answers 404.
current = 'model-page-blocked';
await page.goto(url('model-page-blocked'));
const tryButton = page.getByRole('button', { name: 'Try this model' });
await tryButton.waitFor({ timeout: 15000 });
check(await tryButton.isDisabled(), 'model-page-blocked: the Try button is disabled');
check((await page.locator('#try-why').innerText()) === 'This model was trained in the cloud. Only models trained on your own machine can be tried for now.', 'model-page-blocked: the reason sits under the button');
current = 'model-page';
await page.goto(url('model-page'));
await page.getByRole('button', { name: 'Try this model' }).waitFor({ timeout: 15000 });
check(await page.getByRole('button', { name: 'Try this model' }).isEnabled(), 'model-page: the Try button is enabled when the model can be tried');
current = 'model-page-404';
await page.goto(url('model-page'));
await page.getByRole('heading', { level: 1 }).waitFor({ timeout: 15000 });
await page.waitForTimeout(600);
check((await page.getByRole('button', { name: 'Try this model' }).count()) === 0, 'model-page: the Try button is absent when the list route answers 404');

// One start POST with an Idempotency-Key and the chosen job; the image start posts the raw bytes.
// The start answers with the running prediction, so the page lands on the running view: the list reads as that state's.
current = 'running';
posts.length = 0;
await page.goto(url('start'));
await page.getByRole('radiogroup', { name: 'A video you have' }).waitFor({ timeout: 15000 });
await page.getByRole('button', { name: 'Run the model' }).click();
await page.getByText(/Predicting/).first().waitFor({ timeout: 8000 });
check(posts.length === 1 && /^[0-9a-f-]{36}$/.test(posts[0].key ?? '') && posts[0].body.jobId === '1001', 'start: one POST with the job and an Idempotency-Key');

current = 'result-image';
imagePosts.length = 0;
await page.goto(url('start-image'));
await page.getByRole('radio', { name: 'An image' }).click();
await page.setInputFiles('input[aria-label="Picture file"]', { name: 'aisle-4-camera.png', mimeType: 'image/png', buffer: frame });
await page.getByRole('button', { name: 'Run the model' }).click();
await page.waitForTimeout(800);
check(imagePosts.length === 1 && imagePosts[0].type === 'image/png' && imagePosts[0].bytes === frame.length, `image start: the raw bytes go with Content-Type: image/png (${imagePosts.length} posts, ${imagePosts[0]?.type}, ${imagePosts[0]?.bytes} bytes)`);

// The result's words: the stride note under a video's stage, the nothing-found line, the class counts.
current = 'result-video';
await page.goto(url('result-video'));
await page.waitForFunction(() => document.querySelector('video')?.readyState >= 2, null, { timeout: 15000 });
check(await page.getByText('Predicted on every 3rd frame. Boxes stay until the next predicted frame.').isVisible(), 'result-video: the stride note shows');
check((await page.locator('.try-stage .res-box').count()) === 5, 'result-video: five boxes at 25%');

// The Confidence slider filters at once, and the download carries the same threshold.
const thumb = page.getByRole('slider', { name: 'Confidence' });
const track = page.locator('.try-conf .slider-track');
const box = await track.boundingBox();
const handle = await thumb.boundingBox();
await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
await page.mouse.down();
await page.mouse.move(box.x + box.width * ((60 - 5) / (95 - 5)), handle.y + handle.height / 2, { steps: 12 });
await page.mouse.up();
await page.waitForTimeout(300);
check((await thumb.getAttribute('aria-valuenow')) === '60', `slider: dragging to 60% (${await thumb.getAttribute('aria-valuenow')})`);
check((await page.locator('.try-stage .res-box').count()) === 4, 'slider: the 42% box is gone at once');
check((await page.locator('.try-classes li').filter({ hasText: 'pallet' }).locator('b').innerText()) === '1', 'slider: the pallet count drops to 1');
downloads.length = 0;
await page.getByRole('button', { name: 'COCO JSON' }).click();
await page.waitForTimeout(600);
check(downloads.length === 1 && downloads[0].confidence === '0.6' && downloads[0].format === 'coco', `download: the COCO request carries confidence=0.6 (${JSON.stringify(downloads[0])})`);

// Polling: while the run is active the page reads it again; once it is over it stops.
current = 'running';
await page.goto(url('running'));
await page.getByText(/Predicting/).first().waitFor({ timeout: 8000 });
oneReads = 0;
await page.waitForTimeout(5500);
check(oneReads >= 2, `polling: reads again while running (${oneReads} reads)`);
current = 'result-video';
await page.waitForTimeout(2600);
oneReads = 0;
await page.waitForTimeout(5000);
check(oneReads === 0, `polling: stops once it is complete (${oneReads} reads)`);

// The narrow states: no sideways scroll at 390 px, on the page and in the view slot.
const noSideways = () => page.evaluate(() => { const slot = document.querySelector('.view-slot'); return document.documentElement.scrollWidth <= window.innerWidth && (!slot || slot.scrollWidth - slot.clientWidth <= 1); });
current = 'start';
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(url('start'));
await page.getByRole('radiogroup', { name: 'A video you have' }).waitFor({ timeout: 15000 });
await page.waitForTimeout(500);
check(await noSideways(), 'narrow start: no sideways scroll');
await page.screenshot({ path: 'e2e/out/try-model-start-narrow.png' });
current = 'result-video';
await page.goto(url('result-video'));
await page.waitForFunction(() => document.querySelector('video')?.readyState >= 2, null, { timeout: 15000 });
await page.waitForTimeout(500);
check(await noSideways(), 'narrow result-video: no sideways scroll');
await page.screenshot({ path: 'e2e/out/try-model-result-video-narrow.png' });
await page.setViewportSize({ width: 1440, height: 900 });

// A class name that holds markup is drawn as text, and nothing runs.
DOC['result-video'] = doc({ items: [{ frame: 0, detections: [{ classId: 0, confidence: 0.87, box: norm([470, 388, 582, 692]) }, ...detections(DETS.slice(1))] }], classes: [HOSTILE, ...CLASSES.slice(1)] });
current = 'result-video';
await page.goto(url('result-video'));
await page.waitForFunction(() => document.querySelector('video')?.readyState >= 2, null, { timeout: 15000 });
await page.waitForTimeout(500);
const bodyText = await page.locator('body').innerText();
check(bodyText.includes(HOSTILE), 'xss: the name is on the page as text');
check((await page.locator('img[onerror], img[src="x"]').count()) === 0, 'xss: no image was made from it');
await page.screenshot({ path: 'e2e/out/try-model-hostile-name.png' });

check(problems.length === 0, 'no page errors or dialogs ' + problems.join('; '));
await browser.close();
const bad = fail.concat(problems);
console.log('problems:', bad.length ? bad.slice(0, 5).join('; ') : 'none');
if (bad.length) process.exit(1);