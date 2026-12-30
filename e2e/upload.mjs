// The upload and playback path in a real browser against a mocked API (like the other e2e scripts: no backend, no sign-in).
// The app must be running (APP, default http://localhost:5173). Run with:   APP=http://localhost:5173 node e2e/upload.mjs
//
// The upload goes through the API: the app asks for an upload, sends each block to the API's block route, asks the API to
// complete it and waits for the check to finish; no storage address is involved. It checks that: a multi-block upload survives
// a dropped connection (three block requests are cut) and completes; the dialog closes when the server accepted the upload, the upload carries on in the background, and Annotate then opens on the new job once the person opens it (the dialog closes when the upload is accepted and nothing navigates); the video plays
// from a ticketed API link; the ticket is renewed while the page is open without losing the playback position; and the timeline
// shows a preview of the moment under the pointer. Screenshots: e2e/out/upload-*.png.
import fs from 'node:fs';
import { launch } from './browser.mjs';

const APP = process.env.APP ?? 'http://localhost:5173';
const API = 'http://api.test';
const clip = fs.readFileSync(new URL('./media/clip.webm', import.meta.url));
const sprite = fs.readFileSync(new URL('./media/frame.png', import.meta.url));
const workspaceFixture = JSON.parse(fs.readFileSync(new URL('../src/test/fixtures/job-workspace-annotated.json', import.meta.url), 'utf8'));

const fail = [];
const check = (ok, what) => { console.log(ok ? 'PASS' : 'FAIL', what); if (!ok) fail.push(what); };
const problems = [];
const json = (route, body, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });

const BLOCKS = 8;
const blockSize = Math.ceil(clip.length / BLOCKS);
const stored = new Set();
let blockPuts = 0;
let dropped = 0;
let completed = false;
let tickets = 0;
// The Try page's model (a completed one) and the body of the last POST /api/v1/jobs, for the try-dialog case at the end.
const RUN = 'train-3f2c9a71';
let lastJobPost = null;

const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
await page.addInitScript(() => localStorage.setItem('onboarding_done', '1'));
page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
await page.route('**/config.json', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ apiBaseUrl: API }) }));

const workspace = () => ({
  ...workspaceFixture,
  job: { ...workspaceFixture.job, job_id: '2001', video_file: 'clip.webm' },
  video: { fileName: 'clip.webm', width: 640, height: 360, fps: 30, frameCount: 90, scrub: { cols: 1, rows: 1, count: 1, tileWidth: 160, tileHeight: 90, intervalSeconds: 3 } },
  media: { videoUrl: '/api/v1/jobs/2001/video', scrubUrl: '/api/v1/jobs/2001/scrub', frameTableState: 'failed' },
  workflow: { steps: { annotate: 'available', track: 'available', fix: 'locked', review: 'locked', train: 'locked' }, unlockedUpTo: 'track', trackingOutOfDate: false },
});

await page.route(`${API}/**`, async (route) => {
  const url = new URL(route.request().url());
  const p = url.pathname;
  const method = route.request().method();
  if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
  if (p === '/api/v1/auth/config') return json(route, { mode: 'disabled' });
  if (p === '/api/v1/me') return json(route, { userId: 1, displayName: 'Test User', status: 'active' });
  if (p === '/api/v1/me/preferences') return json(route, {});
  if (p === '/health/ready') return json(route, { status: 'ready' });
  if (p === '/api/v1/jobs' && method === 'GET') return json(route, { items: [], total: 0, nextCursor: null });
  if (p === '/api/v1/jobs' && method === 'POST') {
    const body = route.request().postDataJSON();
    lastJobPost = body;
    return json(route, { jobId: '2001', status: 'QUEUED', draft: true, objectsCount: 0, name: body?.name }, 201);
  }
  if (p === `/api/v1/models/${RUN}`) return json(route, { runId: RUN, jobId: '1001', datasetId: 'ds_1', datasetName: 'Warehouse floor', versionId: 'dsv_2', versionName: 'v2', versionNumber: 2, modelId: 'yolo26n-warehouse-0412', status: 'COMPLETED', settings: { modelId: 'yolo26n', epochs: 50, batchSize: 16, imageSize: 640 }, startedAt: '2026-12-26T10:00:00+00:00', finishedAt: '2026-12-26T12:00:00+00:00', finalMetrics: { map50: 0.87 }, hasWeights: true });
  if (p === `/api/v1/training-runs/${RUN}/predictions`) return json(route, { runnable: true, reason: null, message: null, items: [] });
  if (p === '/api/v1/jobs/2001/video-uploads' && method === 'POST') {
    return json(route, { uploadId: 'u1', expiresAt: new Date(Date.now() + 3600e3).toISOString(), blockSizeBytes: blockSize, maxConcurrency: 2, sizeBytes: clip.length, resumed: false }, 201);
  }
  const block = /\/video-uploads\/u1\/blocks\/(\d+)$/.exec(p);
  if (block && method === 'PUT') {
    blockPuts += 1;
    // The network drop: the first three blocks go through, the next three requests fail as if the connection broke.
    if (blockPuts > 3 && dropped < 3) { dropped += 1; return route.abort('connectionreset'); }
    stored.add(Number(block[1]));
    if (blockPuts === 4 + 3) await new Promise((r) => setTimeout(r, 400)); // long enough to see the bar
    return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } });
  }
  if (p === '/api/v1/jobs/2001/video-uploads/u1' && method === 'GET') return json(route, { uploadId: 'u1', status: completed ? 'ready' : 'uploading', storedBlocks: [...stored] });
  if (p === '/api/v1/jobs/2001/video-uploads/u1/complete' && method === 'POST') {
    completed = true;
    return json(route, { uploadId: 'u1', status: 'probing' });
  }
  if (p === '/api/v1/jobs/2001' && method === 'GET') return json(route, workspace());
  if (p === '/api/v1/jobs/2001/video-ticket' && method === 'POST') {
    tickets += 1;
    // Short-lived, so the renewal happens within the run.
    return json(route, { ticket: `t${tickets}`, expiresIn: 12, rendition: 'source' });
  }
  if (p === '/api/v1/jobs/2001/scrub') return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'image/png' }, body: sprite });
  if (p === '/api/v1/jobs/2001/video') {
    const headers = { 'access-control-allow-origin': '*', 'accept-ranges': 'bytes', 'content-type': 'video/webm' };
    const range = route.request().headers()['range'];
    if (!range) return route.fulfill({ status: 200, headers, body: clip });
    const [a, b] = range.replace('bytes=', '').split('-');
    const start = Number(a);
    const end = b ? Number(b) : clip.length - 1;
    return route.fulfill({ status: 206, headers: { ...headers, 'content-range': `bytes ${start}-${end}/${clip.length}` }, body: clip.subarray(start, end + 1) });
  }
  if (p.endsWith('/logs')) return json(route, { items: [], hasOlder: false, source: 'live' });
  return json(route, { code: 'http.503' }, 503);
});

await page.goto(APP + '/');
await page.getByRole('button', { name: /New job/ }).first().click();
await page.getByLabel('Job name').fill('Test job');
await page.getByRole('button', { name: 'Add label' }).click();
await page.getByLabel('Class name 1').fill('thing');
await page.locator('input[aria-label="Video file"]').setInputFiles(new URL('./media/clip.webm', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
await page.screenshot({ path: 'e2e/out/upload-dialog.png' });
await page.getByRole('button', { name: 'Create & start' }).click();
await page.getByRole('progressbar').first().waitFor({ timeout: 10000 }).catch(() => undefined);
await page.screenshot({ path: 'e2e/out/upload-progress.png' });

// The dialog closes once the server accepted the upload and the person stays where they were; the upload carries on in the background.
await page.getByRole('dialog', { name: 'New job' }).waitFor({ state: 'detached', timeout: 10000 });
check(!/annotate/.test(page.url()), `the page did not change when the dialog closed (${page.url()})`);
const upDeadline = Date.now() + 60000;
while (!completed && Date.now() < upDeadline) await page.waitForTimeout(200);
await page.goto(APP + '/jobs/2001/annotate');
check(dropped === 3, `the connection was dropped three times during the upload (${dropped})`);
check(completed, `the upload completed after the drop and the API was asked to commit it (${blockPuts} block requests for ${BLOCKS} blocks)`);
check(stored.size === BLOCKS, `every block reached the API (${stored.size} of ${BLOCKS})`);

await page.waitForSelector('video[aria-label="Video"]', { timeout: 30000 });
await page.waitForFunction(() => document.querySelector('video[aria-label="Video"]')?.readyState >= 2, null, { timeout: 30000 });
const first = await page.evaluate(() => document.querySelector('video[aria-label="Video"]').currentSrc);
check(/^http:\/\/api\.test\/api\/v1\/jobs\/2001\/video\?ticket=t\d+$/.test(first), `the video plays from a ticketed API link (${first})`);
await page.screenshot({ path: 'e2e/out/upload-annotate.png' });

// Timeline previews: hovering the slider shows the picture of that moment, cut from the sprite.
const timelineBox = await page.getByLabel('Video timeline').boundingBox();
await page.mouse.move(timelineBox.x + timelineBox.width * 0.5, timelineBox.y + timelineBox.height / 2);
const preview = page.getByTestId('timeline-preview');
await preview.waitFor({ timeout: 10000 }).catch(() => undefined);
check((await preview.count()) === 1, 'hovering the timeline shows a preview of that moment');
await page.mouse.move(5, 5);
check(await preview.waitFor({ state: 'detached', timeout: 5000 }).then(() => true, () => false), 'the preview goes away when the pointer leaves the timeline');

// Hold the place, then wait for the ticket to be renewed.
await page.evaluate(() => { const v = document.querySelector('video[aria-label="Video"]'); v.muted = true; v.currentTime = 1.0; });
await page.waitForFunction(() => { const v = document.querySelector('video[aria-label="Video"]'); return !v.seeking && v.readyState >= 2 && Math.abs(v.currentTime - 1.0) < 0.05; }, null, { timeout: 10000 });
const before = await page.evaluate(() => document.querySelector('video[aria-label="Video"]').currentTime);
let renewed = null;
const deadline = Date.now() + 30000;
while (Date.now() < deadline && !renewed) {
  await page.waitForTimeout(500);
  const now = await page.evaluate(() => document.querySelector('video[aria-label="Video"]').currentSrc);
  if (now !== first) renewed = now;
}
check(Boolean(renewed), 'the link was renewed before it expired, while the page stayed open');
if (renewed) {
  await page.waitForFunction(() => document.querySelector('video[aria-label="Video"]').readyState >= 2, null, { timeout: 20000 });
  const after = await page.evaluate(() => document.querySelector('video[aria-label="Video"]').currentTime);
  check(Math.abs(after - before) < 0.6, `the playback position survived the renewal (${before.toFixed(2)} s then ${after.toFixed(2)} s)`);
  check(!(await page.evaluate(() => Boolean(document.querySelector('video[aria-label="Video"]').error))), 'the video element reports no error after the renewal');
}

// The Try page's light upload dialog (#730): the name comes from the file, labels are optional.
await page.goto(`${APP}/models/${RUN}/try`);
await page.getByRole('button', { name: 'Upload a new video' }).first().waitFor({ timeout: 15000 });
await page.getByRole('button', { name: 'Upload a new video' }).first().click();
const tryDialog = page.getByRole('dialog', { name: 'Upload a video to try a model' });
await tryDialog.waitFor({ state: 'visible', timeout: 8000 }).catch(() => undefined);
check((await tryDialog.count()) === 1, 'the try dialog opens with the title "Upload a video to try a model"');
await page.locator('input[aria-label="Video file"]').setInputFiles(new URL('./media/clip.webm', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const prefilled = await page.getByLabel('Job name').inputValue();
check(prefilled === 'clip', `the name field is prefilled from the file (${prefilled})`);
await page.screenshot({ path: 'e2e/out/upload-try-dialog.png' });
lastJobPost = null;
await page.getByRole('button', { name: 'Upload', exact: true }).click();
await tryDialog.waitFor({ state: 'detached', timeout: 15000 }).catch(() => undefined);
check((await page.getByRole('dialog').count()) === 0, 'the dialog closes once the upload is accepted');
check(lastJobPost?.name === 'clip' && Array.isArray(lastJobPost?.classes) && lastJobPost.classes.length === 0, `the job is created with the file name and classes: [] (${JSON.stringify(lastJobPost)})`);

console.log('problems:', problems.length ? problems.slice(0, 5) : 'none');
await browser.close();
process.exit(fail.length || problems.length ? 1 : 0);
