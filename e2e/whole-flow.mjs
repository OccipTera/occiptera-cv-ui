// The whole product path in one browser script: a new video becomes a job, boxes are drawn on the canvas,
// tracking runs, a flagged frame is accepted, a version is published, a model is trained and the model is tried.
// One stateful mocked API (a `state` object, as in core-flow.mjs) that moves on as the person acts: the job starts
// without a video, choosing the video attaches it, a box is added, the tracking run advances on its own clock, the
// quality check flags frames, publishing creates a version, the training run finishes on its own clock, and trying the
// model answers with a mocked result. Steps are reached through the app's own buttons and links (page.goto only to
// start and to reload once); elements are found by role and name, never by CSS class, so a restyle breaks the script.
//
// The steps and the mocked endpoints each needs:
//   1. Home -> "New job": POST /api/v1/jobs (the job, with its labels), then the upload
//      (POST /video-uploads, PUT .../blocks/{n}, POST .../complete, GET .../video-uploads/{id}).
//      The upload is mocked the smallest way: the block route answers 204 and the status route answers ready,
//      as e2e/upload.mjs does, so the upload finishes at once.
//   2. Open the job (click its card): GET /api/v1/jobs/{id} (the workspace, no video until the upload lands).
//   3. Annotate: draw a box by dragging on the canvas; autosave PUTs /api/v1/jobs/{id}/annotations.
//   4. Track: POST /api/v1/jobs/{id}/tracking-runs; GET /api/v1/jobs/{id}/runs advances QUEUED -> COMPLETED.
//   5. Reload once: the job reopens on the same step (the last step is remembered).
//   6. Review: GET /api/v1/jobs/{id}/quality-issues lists the flagged frames; PATCH accepts one.
//   7. Publish: GET /publish-check, POST /api/v1/jobs/{id}/versions creates the version.
//   8. Train: Datasets -> the dataset -> Train -> POST .../training-runs; the started run opens /runs/<id> and finishes.
//   9. Try: Models -> the model -> "Try this model" -> an image -> POST .../predictions/image; the result shows its class counts.
// Plus the session endpoints every page reads: /auth/config, /me, /me/preferences, /health/ready, the catalogs
// (training-contract, training-models, tracking-models), /compute/targets and the logs/events stubs.
import { launch } from './browser.mjs';
import fs from 'node:fs';

const FIX = new URL('../src/test/fixtures/', import.meta.url);
const fx = (name) => JSON.parse(fs.readFileSync(new URL(name, FIX), 'utf8'));
const clip = fs.readFileSync(new URL('./media/clip.webm', import.meta.url));
const picture = fs.readFileSync(new URL('./media/frame.png', import.meta.url));
const contract = fx('training-contract.json');
const APP = process.env.APP ?? 'http://localhost:5173';

// The mock's state: what the server knows, moved on by the person's actions and by the runs' own clocks.
const state = {
  jobCreated: false,
  classes: [], // the labels the person added in the dialog, as the server would store them
  uploadDone: false, // the video is attached once the upload is committed
  objects: [], // the drawn boxes, as the server stores them (snake_case, with a track state)
  trackingStartedAt: null,
  trackingDone: false,
  issues: [], // the quality check's flagged frames
  versions: [], // the published versions
  trainingStartedAt: null,
  trainingDone: false,
  prediction: null, // the try prediction
};
const now = () => Date.now();
// The runs move on their own clock: a few seconds after they start they are over. The app reads them on a timer,
// so the clock only has to be shorter than the app's polling (5 s for the job's runs, 3 s for the outputs).
const TRACKING_DONE_MS = 3000;
const TRAINING_DONE_MS = 2000;
// The side effects of the clocks, fired once as each run passes its end: tracking flags two frames, training yields a model.
const advance = () => {
  if (state.trackingStartedAt != null && !state.trackingDone && now() - state.trackingStartedAt >= TRACKING_DONE_MS) {
    state.trackingDone = true;
    state.issues = [
      { frameId: '000010', fileName: '000010.jpg', errors: ['obj1: large center jump'], warnings: [], status: 'pending' },
      { frameId: '000020', fileName: '000020.jpg', errors: ['obj1: empty mask'], warnings: [], status: 'pending' },
    ];
  }
  if (state.trainingStartedAt != null && !state.trainingDone && now() - state.trainingStartedAt >= TRAINING_DONE_MS) {
    state.trainingDone = true;
  }
};

const summary = () => ({ totalFrames: 90, goodFrames: 90 - state.issues.filter((i) => i.status === 'pending').length, flaggedFrames: state.issues.filter((i) => i.status === 'pending').length });
const pendingIssues = () => state.issues.filter((i) => i.status === 'pending');

// The workflow the server derives from the job's real state: which steps are done, open or locked.
const workflow = () => {
  const hasObjects = state.objects.length > 0;
  const tracked = state.trackingDone;
  const pending = pendingIssues().length;
  const published = state.versions.length > 0;
  const steps = {
    annotate: hasObjects ? 'done' : 'available',
    track: tracked ? 'done' : hasObjects ? 'available' : 'locked',
    review: tracked ? (pending > 0 ? 'attention' : 'done') : 'locked',
    publish: published ? 'done' : tracked ? 'available' : 'locked',
    fix: tracked ? 'available' : 'locked',
    train: published ? 'available' : 'locked',
  };
  let unlockedUpTo = 'annotate';
  for (const step of ['annotate', 'track', 'review', 'publish']) if (steps[step] !== 'locked') unlockedUpTo = step;
  return {
    steps, unlockedUpTo, next: 'review', trackingOutOfDate: false,
    objectsTotal: state.objects.length, objectsTracked: tracked ? state.objects.length : 0, objectsToTrack: tracked ? 0 : state.objects.length,
    flaggedPending: pending, versions: state.versions.length, draftChangedSinceVersion: false, publishBlockers: [],
  };
};

const workspace = () => {
  const w = fx('job-workspace-annotated.json');
  w.annotationsEtag = 'W/"a-1"';
  w.job = { ...w.job, job_id: '2001', name: 'clip', status: 'COMPLETED', draft: false, video_file: state.uploadDone ? 'clip.webm' : null, objects_count: state.objects.length };
  w.video = state.uploadDone ? { fileName: 'clip.webm', width: 640, height: 360, fps: 30, frameCount: 90 } : null;
  w.media = state.uploadDone ? { videoUrl: '/api/v1/jobs/2001/video', thumbnailUrl: null } : null;
  w.objects = state.objects;
  w.classes = state.classes;
  w.workflow = workflow();
  w.quality = { summary: summary(), issues: state.issues };
  return w;
};

const jobCard = () => ({
  jobId: '2001', name: 'clip', status: 'COMPLETED', draft: false,
  objectsCount: state.objects.length, videoFile: state.uploadDone ? 'clip.webm' : null,
  createdAt: '2026-11-14T00:00:00+00:00', activity: [],
});

const version = (n, name) => ({
  versionId: `dsv_${n}`, jobId: '2001', datasetId: 'ds_1', datasetName: 'clip', number: n, name, notes: '',
  createdAt: '2026-11-18T10:00:00+00:00', source: 'draft', state: 'ready', error: null,
  frameCount: 90, classCounts: { '0': 40 }, split: { train: 72, val: 18 },
});

const dataset = () => ({
  datasetId: 'ds_1', name: 'clip', createdAt: '2026-11-18T10:00:00+00:00', updatedAt: '2026-11-18T10:00:00+00:00',
  sourceJobIds: ['2001'], sourceVideo: 'clip.webm', jobDeleted: false, versionCount: state.versions.length,
  newestVersion: state.versions[0] ?? null, frameCount: state.versions[0]?.frameCount ?? 0, classCounts: state.versions[0]?.classCounts ?? {}, outputsCount: 0,
});

// The trained model, once the run is over: the Try page and the Models page read it.
const RUN = 'run-2';
const modelDetail = () => ({
  runId: RUN, jobId: '2001', datasetId: 'ds_1', datasetName: 'clip', versionId: 'dsv_1', versionName: 'v1', versionNumber: 1,
  modelId: 'yolo26n', status: 'COMPLETED', settings: { modelId: 'yolo26n', epochs: 10, batchSize: 16, imageSize: 640 },
  startedAt: '2026-11-19T10:00:00+00:00', finishedAt: '2026-11-19T11:00:00+00:00', finalMetrics: { map50: 0.71 }, hasWeights: true,
});
const runDetail = () => ({ runId: RUN, status: state.trainingDone ? 'COMPLETED' : 'TRAINING', metrics: fx('training-run-running.json') });

// The try prediction: an image the model boxes, as e2e/try-model.mjs mocks it.
const predictionDoc = () => ({
  type: 'prediction', version: 1, predictionId: 'pr_wholeflow', task: 'detect', source: 'image',
  classes: ['person', 'forklift', 'pallet'], width: 1600, height: 900,
  frames: { total: 1, covered: 1, stride: 1 },
  settings: { minConfidence: 0.05, iou: 0.7, maxDetections: 100, imageSize: 640 },
  items: [{ frame: 0, detections: [
    { classId: 0, confidence: 0.87, box: [0.29, 0.43, 0.36, 0.77] },
    { classId: 1, confidence: 0.93, box: [0.38, 0.36, 0.6, 0.7] },
    { classId: 2, confidence: 0.81, box: [0.1, 0.62, 0.26, 0.84] },
  ] }],
});
const predictionState = () => ({
  predictionId: 'pr_wholeflow', modelRunId: RUN, state: 'COMPLETED', stage: null, percent: 100, error: null,
  task: 'detect', source: 'image', sourceJobId: null, sourceName: null,
  createdAt: '2026-12-28T10:12:00+00:00', finishedAt: '2026-12-28T10:19:00+00:00',
});

const json = (route, body, status = 200, headers = {}) =>
  route.fulfill({ status, contentType: status >= 400 ? 'application/problem+json' : 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });

const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
await page.addInitScript(() => localStorage.setItem('onboarding_done', '1'));
const problems = [];
page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));

await page.route('**/config.json', (r) => json(r, { apiBaseUrl: 'http://api.test' }));
await page.route('http://api.test/**', async (route) => {
  advance();
  const url = new URL(route.request().url());
  const p = url.pathname;
  const m = route.request().method();
  if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
  // The session every page reads.
  if (p === '/api/v1/auth/config') return json(route, { mode: 'disabled' });
  if (p === '/api/v1/me') return json(route, { userId: 1, displayName: 'Test User', status: 'active' });
  if (p === '/api/v1/me/preferences') return json(route, {});
  if (p === '/api/v1/me/notifications') return json(route, { items: [], unreadCount: 0, nextCursor: null });
  if (p === '/api/v1/me/activity') return json(route, { items: [], recent: [], activitySeenAt: null });
  if (p === '/health/ready') return json(route, { status: 'ready' });
  if (p === '/api/v1/compute/targets') return json(route, { default: 'cloud', targets: [] });
  if (p === '/api/v1/compute/machines') return json(route, { items: [] });
  if (p === '/api/v1/catalog/training-contract') return json(route, contract);
  if (p === '/api/v1/catalog/training-models') return json(route, fx('training-models.json'));
  if (p === '/api/v1/catalog/tracking-models') return json(route, fx('tracking-models.json'));
  if (p.endsWith('/logs')) return json(route, { items: [], hasOlder: false, source: 'live' });
  if (p.endsWith('/events') || p.endsWith('/job-updates')) return json(route, { code: 'http.503' }, 503);
  // The job and its workspace.
  if (p === '/api/v1/jobs' && m === 'GET') return json(route, { items: state.jobCreated ? [jobCard()] : [], total: state.jobCreated ? 1 : 0, nextCursor: null });
  if (p === '/api/v1/jobs' && m === 'POST') {
    const body = route.request().postDataJSON();
    state.jobCreated = true;
    state.classes = (body?.classes ?? []).map((c, i) => ({ id: String(i), name: c.name, color: c.color }));
    return json(route, { jobId: '2001', status: 'QUEUED', draft: true, objectsCount: 0, name: body?.name }, 201);
  }
  if (p === '/api/v1/jobs/2001' && m === 'GET') return json(route, workspace(), 200, { etag: '"a-1"' });
  if (p === '/api/v1/jobs/2001/annotations' && m === 'GET') return json(route, { objects: state.objects }, 200, { etag: '"a-1"' });
  if (p === '/api/v1/jobs/2001/annotations' && m === 'PUT') {
    const body = route.request().postDataJSON();
    // The server stores the drawn boxes and gives each a track state, so the Track step counts them.
    state.objects = (body?.objects ?? []).map((o) => ({ ...o, track_state: 'new' }));
    return json(route, fx('annotations-saved.json'), 200, { etag: '"a-2"' });
  }
  // The upload, mocked the smallest way (as e2e/upload.mjs does): the block route answers 204, the status route ready.
  if (p === '/api/v1/jobs/2001/video-uploads' && m === 'POST') {
    return json(route, { uploadId: 'u1', expiresAt: new Date(now() + 3600e3).toISOString(), blockSizeBytes: Math.ceil(clip.length / 4), maxConcurrency: 2, sizeBytes: clip.length, resumed: false }, 201);
  }
  if (/^\/api\/v1\/jobs\/2001\/video-uploads\/u1\/blocks\/\d+$/.test(p) && m === 'PUT') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } });
  if (p === '/api/v1/jobs/2001/video-uploads/u1' && m === 'GET') return json(route, { uploadId: 'u1', status: state.uploadDone ? 'ready' : 'uploading', storedBlocks: [] });
  if (p === '/api/v1/jobs/2001/video-uploads/u1/complete' && m === 'POST') {
    state.uploadDone = true;
    return json(route, { uploadId: 'u1', status: 'probing' });
  }
  if (p === '/api/v1/jobs/2001/video-ticket' && m === 'POST') return json(route, { ticket: 't', expiresIn: 1800, rendition: 'source' });
  if (p === '/api/v1/jobs/2001/video') {
    const headers = { 'access-control-allow-origin': '*', 'accept-ranges': 'bytes', 'content-type': 'video/webm' };
    const range = route.request().headers()['range'];
    if (!range) return route.fulfill({ status: 200, headers, body: clip });
    const [a, b] = range.replace('bytes=', '').split('-');
    const start = Number(a);
    const end = b ? Number(b) : clip.length - 1;
    return route.fulfill({ status: 206, headers: { ...headers, 'content-range': `bytes ${start}-${end}/${clip.length}` }, body: clip.subarray(start, end + 1) });
  }
  // The job's runs: the tracking run advances on its clock.
  if (p === '/api/v1/jobs/2001/runs') {
    const items = [];
    if (state.trackingStartedAt != null) {
      const elapsed = now() - state.trackingStartedAt;
      const trackingState = elapsed >= TRACKING_DONE_MS ? 'COMPLETED' : elapsed >= 1500 ? 'RUNNING' : 'QUEUED';
      items.push({ runId: 'trk_1', jobId: '2001', kind: 'tracking', state: trackingState, percent: trackingState === 'COMPLETED' ? 100 : elapsed >= 1500 ? 40 : 0, ended: trackingState === 'COMPLETED', cancellable: false });
    }
    return json(route, { items });
  }
  if (p === '/api/v1/jobs/2001/tracking-runs' && m === 'POST') {
    state.trackingStartedAt = now();
    state.trackingDone = false;
    state.issues = [];
    return json(route, { runId: 'trk_1', status: 'QUEUED', percent: 0, jobId: '2001' }, 202);
  }
  // The quality check's flagged frames.
  if (p === '/api/v1/jobs/2001/quality-issues' && m === 'GET') {
    const status = url.searchParams.get('status');
    const items = status && status !== 'all' ? state.issues.filter((i) => i.status === status) : state.issues;
    return json(route, { items, summary: summary(), total: items.length, nextCursor: null });
  }
  if (p === '/api/v1/jobs/2001/quality-issues' && m === 'PATCH') {
    const body = route.request().postDataJSON();
    const target = { 'mark-reannotated': 'reannotated', accept: 'accepted', ignore: 'ignored' }[body.action];
    for (const i of state.issues) if (body.frameIds?.includes(i.frameId) && target) i.status = target;
    return json(route, { action: body.action, applied: body.frameIds ?? [], skipped: [] });
  }
  // Publishing.
  if (p === '/api/v1/jobs/2001/publish-check') return json(route, { ready: true, blockers: [] });
  if (p === '/api/v1/jobs/2001/versions' && m === 'GET') return json(route, { items: state.versions, draftChangedSince: state.versions.length === 0 });
  if (p === '/api/v1/jobs/2001/versions' && m === 'POST') {
    const body = route.request().postDataJSON();
    state.versions = [version(state.versions.length + 1, body?.name ?? 'v1'), ...state.versions];
    return json(route, state.versions[0], 202);
  }
  // The dataset and its version, once published.
  if (p === '/api/v1/datasets' && m === 'GET') return json(route, { items: state.versions.length ? [dataset()] : [] });
  if (p === '/api/v1/datasets/ds_1') return json(route, dataset());
  if (p === '/api/v1/datasets/ds_1/versions') return json(route, { items: state.versions });
  if (p === '/api/v1/datasets/ds_1/versions/dsv_1') return json(route, state.versions[0] ?? version(1, 'v1'));
  if (p === '/api/v1/datasets/ds_1/versions/dsv_1/outputs') {
    const items = [];
    if (state.trainingStartedAt != null) {
      const elapsed = now() - state.trainingStartedAt;
      const done = elapsed >= TRAINING_DONE_MS;
      items.push({ outputId: RUN, tool: 'train', kind: 'training', jobId: '2001', versionId: 'dsv_1', settings: { modelId: 'yolo26n' }, state: done ? 'COMPLETED' : 'TRAINING', percent: done ? 100 : 40, createdAt: '2026-11-19T10:00:00+00:00', endedAt: done ? '2026-11-19T11:00:00+00:00' : null, error: null, result: done ? { modelRunId: RUN } : null });
    }
    return json(route, { items });
  }
  if (p === '/api/v1/datasets/ds_1/versions/dsv_1/training-runs' && m === 'POST') {
    state.trainingStartedAt = now();
    state.trainingDone = false;
    return json(route, { runId: RUN, status: 'TRAINING', percent: 0, jobId: '2001' }, 202);
  }
  // The run page's runs list: the fallback for the run's dataset and version names, which the version lookup may not carry.
  if (p === '/api/v1/runs' && m === 'GET') return json(route, { items: [], nextCursor: null });
  // The trained model and the try prediction.
  if (p === '/api/v1/models' && m === 'GET') return json(route, state.trainingDone ? [modelDetail()] : []);
  if (p === `/api/v1/models/${RUN}`) return json(route, modelDetail());
  if (p === `/api/v1/training-runs/${RUN}`) return json(route, runDetail());
  if (p === `/api/v1/training-runs/${RUN}/predictions` && m === 'GET') return json(route, { runnable: true, reason: null, message: null, items: [] });
  if (p === `/api/v1/training-runs/${RUN}/predictions/image` && m === 'POST') {
    state.prediction = predictionState();
    return json(route, state.prediction, 202);
  }
  if (p === `/api/v1/training-runs/${RUN}/predictions/pr_wholeflow`) return json(route, state.prediction ?? predictionState());
  if (p === `/api/v1/training-runs/${RUN}/predictions/pr_wholeflow/document`) return json(route, predictionDoc());
  if (p === `/api/v1/training-runs/${RUN}/predictions/pr_wholeflow/picture`) return json(route, { url: 'http://img.test/picture.jpg' });
  return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
});
await page.route('http://img.test/**', (r) => r.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: picture }));

const fail = [];
const check = (ok, what) => { console.log(ok ? 'PASS' : 'FAIL', what); if (!ok) fail.push(what); };

// 1. Home: a new job starts without a video; choosing one attaches it.
await page.goto(`${APP}/`);
await page.getByRole('button', { name: 'New job' }).first().waitFor({ timeout: 15000 });
check(page.url().endsWith('/'), 'the address is Home');
await page.getByRole('button', { name: 'New job' }).first().click();
const dialog = page.getByRole('dialog', { name: 'New job' });
await dialog.waitFor({ timeout: 8000 });
await dialog.getByLabel('Job name').fill('clip');
await page.getByRole('button', { name: 'Add label' }).click();
await page.getByLabel('Class name 1').fill('car');
await page.locator('input[aria-label="Video file"]').setInputFiles(new URL('./media/clip.webm', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
check((await page.getByText('clip.webm').count()) >= 1, 'the chosen video is attached to the new job');
await page.getByRole('button', { name: 'Create & start' }).click();
await dialog.waitFor({ state: 'detached', timeout: 15000 });
check(state.jobCreated, 'the job was made');

// 2. The job card opens the job on its first step.
await page.getByRole('article', { name: 'clip' }).first().waitFor({ timeout: 15000 });
check((await page.getByRole('article', { name: 'clip' }).count()) === 1, 'Home lists the new job');
await page.getByRole('article', { name: 'clip' }).first().click();
await page.waitForURL('**/jobs/2001/annotate', { timeout: 15000 });
check(page.url().endsWith('/jobs/2001/annotate'), 'the job opens on the Annotate step');

// 3. A box is drawn on the canvas and saved by itself.
await page.waitForFunction(() => document.querySelector('video')?.readyState >= 2, null, { timeout: 30000 });
await page.getByRole('button', { name: 'Draw box' }).click();
const stage = page.getByRole('group', { name: 'Boxes on the current frame' });
const stageBox = await stage.boundingBox();
await page.mouse.move(stageBox.x + stageBox.width * 0.3, stageBox.y + stageBox.height * 0.3);
await page.mouse.down();
await page.mouse.move(stageBox.x + stageBox.width * 0.6, stageBox.y + stageBox.height * 0.6, { steps: 8 });
await page.mouse.up();
await page.getByRole('button', { name: 'car box' }).first().waitFor({ timeout: 8000 });
check((await page.getByRole('button', { name: 'car box' }).count()) === 1, 'the drawn box shows on the frame');
// The box saves itself a moment after the last edit; then the next step opens.
await page.getByRole('button', { name: 'Continue to Tracking' }).waitFor({ timeout: 15000 });
await page.waitForFunction(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent?.trim() === 'Continue to Tracking'); return b && !b.disabled; }, null, { timeout: 15000 });
check(true, 'the box is saved and the way to Track opens');

// 4. Tracking runs: the mocked API reports the job's tracking state advancing to done.
await page.getByRole('button', { name: 'Continue to Tracking' }).click();
await page.waitForURL('**/jobs/2001/track', { timeout: 15000 });
check(page.url().endsWith('/jobs/2001/track'), 'the address is the Track step');
const trackButton = page.getByRole('button', { name: 'Track 1 object' });
await trackButton.waitFor({ timeout: 15000 });
check(await trackButton.isEnabled(), 'the Track step offers to track the one object');
await trackButton.click();
// The run moves on its own clock; the app reads the job's runs on a timer until it is over.
await page.waitForFunction(() => { const nav = document.querySelector('nav[aria-label="Workflow steps"]'); return nav?.textContent?.includes('Review'); }, null, { timeout: 30000 });
await page.waitForFunction(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent?.trim() === 'Continue to Review'); return b && !b.disabled; }, null, { timeout: 30000 });
check(true, 'the tracking run finishes and the way to Review opens');

// 5. A reload in the middle: the job reopens on the same step.
await page.reload();
await page.waitForURL('**/jobs/2001/track', { timeout: 15000 });
check(page.url().endsWith('/jobs/2001/track'), 'after a reload the job opens on the same step (Track)');

// 6. Review shows the flagged frames; one is accepted.
await page.getByRole('button', { name: 'Continue to Review' }).click();
await page.waitForURL('**/jobs/2001/review**', { timeout: 15000 });
check(page.url().includes('/jobs/2001/review'), 'the address is the Review step');
const acceptButton = page.getByRole('button', { name: 'Accept frame' });
await acceptButton.waitFor({ timeout: 15000 });
check((await page.getByRole('button', { name: 'Accept frame' }).count()) >= 1, 'Review shows the flagged frames');
await acceptButton.first().click();
await page.waitForFunction(() => document.body.textContent?.includes('✓ Accepted'), null, { timeout: 15000 });
check(true, 'the accepted frame is marked');

// 7. Publishing creates a version.
await page.getByRole('button', { name: 'Publish', exact: true }).first().click();
const publishDialog = page.getByRole('dialog', { name: 'Publish a version' });
await publishDialog.waitFor({ timeout: 8000 });
await publishDialog.getByLabel('Dataset name').fill('clip');
await publishDialog.getByLabel('Name', { exact: true }).fill('v1');
await publishDialog.getByRole('button', { name: 'Publish', exact: true }).click();
await page.getByText(/in the background/).first().waitFor({ timeout: 15000 });
check(state.versions.length === 1, 'publishing created the version');
await publishDialog.waitFor({ state: 'detached', timeout: 15000 }).catch(() => undefined);

// 8. Training: the Datasets page leads to the Train tool, the started run opens its run page, and the run finishes.
await page.getByRole('link', { name: 'Datasets', exact: true }).first().click();
await page.waitForURL('**/datasets', { timeout: 15000 });
await page.getByRole('main').getByRole('link', { name: 'clip', exact: true }).first().click();
await page.waitForURL('**/datasets/ds_1**', { timeout: 15000 });
await page.getByRole('tab', { name: /Overview/ }).click();
await page.getByRole('main').getByRole('link', { name: 'Train', exact: true }).first().click();
await page.waitForURL('**/tools/train**', { timeout: 15000 });
check(page.url().includes('/tools/train'), 'the address is the Train tool');
const startButton = page.getByRole('button', { name: 'Start training' });
await startButton.waitFor({ timeout: 15000 });
// The button waits while the page reads where a run may go; then it is offered.
await page.waitForFunction(() => [...document.querySelectorAll('button')].some((x) => x.textContent?.includes('Start training') && !x.disabled), null, { timeout: 15000 });
check(true, 'the Train tool offers to start a run');
await startButton.click();
// The started run opens its run page; the run finishes on its own clock and the page says so.
await page.waitForURL(`**/runs/${RUN}`, { timeout: 15000 });
check(page.url().includes(`/runs/${RUN}`), 'the started run opens its run page');
await page.getByRole('heading', { name: /epochs finished/ }).waitFor({ timeout: 30000 });
check(true, 'the training run finishes');

// 9. Trying the model: an image is run through it and the result shows its class counts.
await page.getByRole('link', { name: 'Open model' }).click();
await page.waitForURL(`**/models/${RUN}`, { timeout: 15000 });
await page.getByRole('button', { name: 'Try this model' }).click();
await page.waitForURL(`**/models/${RUN}/try**`, { timeout: 15000 });
await page.getByRole('radio', { name: 'An image' }).click();
await page.setInputFiles('input[aria-label="Picture file"]', { name: 'aisle.png', mimeType: 'image/png', buffer: picture });
await page.getByRole('button', { name: 'Run the model' }).click();
await page.getByText('In this picture').waitFor({ timeout: 15000 });
check((await page.getByText('In this picture').count()) === 1, 'the result shows the classes it found');

console.log('problems:', problems.length ? problems.slice(0, 5) : 'none');
await browser.close();
const bad = fail.concat(problems);
process.exit(bad.length ? 1 : 0);
