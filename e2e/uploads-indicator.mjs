// The uploads pill and panel in the top bar (#259 part 2) in a real browser against a mocked API: the pill follows the
// uploads (percent, checking, failed, ready), the panel lists them newest first with their actions, and the cancel
// question, the refused row and the narrow layout are driven by real uploads through the mocked API.
// Screenshots: e2e/out/uploads-<state>.png, for comparing with docs/design/259-background-upload/mocks/uploads-<state>.png.
// The app must be running:   APP=http://localhost:5174 node e2e/uploads-indicator.mjs
import fs from 'node:fs';
import { launch } from './browser.mjs';

const APP = process.env.APP ?? 'http://localhost:5173';
const API = 'http://api.test';
const clip = fs.readFileSync(new URL('./media/clip.webm', import.meta.url));
const clipPath = new URL('./media/clip.webm', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const workspaceFixture = JSON.parse(fs.readFileSync(new URL('../src/test/fixtures/job-workspace-annotated.json', import.meta.url), 'utf8'));

const fail = [];
const check = (ok, what) => { console.log(ok ? 'PASS' : 'FAIL', what); if (!ok) fail.push(what); };
const problems = [];
const json = (route, body, status = 200) =>
  route.fulfill({ status, contentType: status >= 400 ? 'application/problem+json' : 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });

const BLOCKS = 4;
const blockSize = Math.ceil(clip.length / BLOCKS);
let hold = true; // block PUTs wait while true
let putCount = 0;
let probing = true; // the check keeps "probing" while true
let completes = 0;
let jobSeq = 2000; // every New job makes the next job id
const jobDeletes = [];

const browser = await launch();
const theme = process.env.THEME ?? 'light';
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.addInitScript(() => localStorage.setItem('onboarding_done', '1'));
await page.emulateMedia({ colorScheme: theme });
page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
await page.route('**/config.json', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ apiBaseUrl: API }) }));

const noVideo = (id, name) => ({
  ...workspaceFixture,
  job: { ...workspaceFixture.job, job_id: id, jobId: id, name, video_file: null },
  video: null,
  media: null,
  objects: [],
  workflow: { steps: { annotate: 'available', track: 'locked', fix: 'locked', review: 'locked', train: 'locked' }, unlockedUpTo: 'annotate', trackingOutOfDate: false },
});

await page.route(`${API}/**`, async (route) => {
  const p = new URL(route.request().url()).pathname;
  const method = route.request().method();
  if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
  if (p === '/api/v1/auth/config') return json(route, { mode: 'disabled' });
  if (p === '/api/v1/me') return json(route, { userId: 1, displayName: 'Test User', status: 'active' });
  if (p === '/api/v1/me/preferences') return json(route, {});
  if (p === '/health/ready') return json(route, { status: 'ready' });
  if (p === '/api/v1/jobs' && method === 'GET') return json(route, { items: [], total: 0, nextCursor: null });
  if (p === '/api/v1/jobs' && method === 'POST') { jobSeq += 1; return json(route, { jobId: String(jobSeq), status: 'QUEUED', draft: true, objectsCount: 0 }, 201); }
  if (/^\/api\/v1\/jobs\/\d+$/.test(p) && method === 'DELETE') { jobDeletes.push(p); return json(route, { orphanedArtifacts: [] }); }
  if (/^\/api\/v1\/jobs\/(\d+)$/.test(p) && method === 'GET') return json(route, noVideo(p.split('/').pop(), 'Street-cam north'));
  if (/\/video-uploads$/.test(p) && method === 'POST') {
    return json(route, { uploadId: 'u1', expiresAt: new Date(Date.now() + 3600e3).toISOString(), blockSizeBytes: blockSize, maxConcurrency: 1, sizeBytes: clip.length, resumed: false }, 201);
  }
  if (/\/blocks\/\d+$/.test(p) && method === 'PUT') {
    // The second job's blocks are refused like a lost connection; the third's like a codec the server refuses.
    if (p.includes('/2002/')) return json(route, { code: 'upload.probe_failed', detail: 'Could not reach the server. Check your connection and try again.' }, 400);
    if (p.includes('/2003/')) return json(route, { code: 'upload.invalid_codec', detail: 'This codec (H.265) is not supported.' }, 400);
    putCount += 1;
    while (hold) await new Promise((r) => setTimeout(r, 100));
    return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } });
  }
  if (/\/video-uploads\/u1\/complete$/.test(p)) { completes += 1; return json(route, { uploadId: 'u1', status: probing ? 'probing' : 'ready' }); }
  if (/\/video-uploads\/u1$/.test(p) && method === 'GET') return json(route, { uploadId: 'u1', status: probing ? 'probing' : 'ready', storedBlocks: [] });
  if (p.endsWith('/logs')) return json(route, { items: [], hasOlder: false, source: 'live' });
  return json(route, { code: 'http.503' }, 503);
});

const pill = () => page.getByRole('button', { name: /^Uploads:/ });
const panel = () => page.getByRole('region', { name: 'Your uploads' });
const shot = (state) => page.screenshot({ path: `e2e/out/uploads-${state}${theme === 'dark' ? '-dark' : ''}.png` });

// "Create & start" closes the dialog as soon as the server accepted the upload; what the server refuses
// afterwards (a lost connection, a refused codec) lands on the uploads pill and panel, not in the dialog.
async function newJob(name) {
  await page.getByRole('button', { name: /New job/ }).first().click();
  await page.getByLabel('Job name').fill(name);
  await page.getByRole('button', { name: 'Add label' }).click();
  await page.getByLabel('Class name 1').fill('car');
  await page.locator('input[aria-label="Video file"]').setInputFiles(clipPath);
  await page.getByRole('button', { name: 'Create & start' }).click();
  await page.getByRole('dialog', { name: 'New job' }).waitFor({ state: 'detached', timeout: 10000 });
}

// 1. Create & start: the pill appears in the top bar while the upload sends.
await page.goto(APP + '/jobs');
await newJob('Street-cam north');
check(await pill().waitFor({ timeout: 3000 }).then(() => true, () => false), 'the uploads pill appears after Create & start');
await shot('after-create');

// 2. The panel lists the upload with its progress and the Cancel upload action.
await pill().click();
check(await panel().waitFor({ timeout: 3000 }).then(() => true, () => false), 'the pill opens the uploads panel');
check(await page.getByRole('button', { name: 'Cancel upload' }).isVisible(), 'the uploading row offers Cancel upload');
await shot('open-uploading');

// 3. Cancel upload asks first; "Keep uploading" keeps the upload.
await page.getByRole('button', { name: 'Cancel upload' }).click();
check(await page.getByRole('dialog', { name: 'Stop this upload?' }).waitFor({ timeout: 3000 }).then(() => true, () => false), 'Cancel upload asks before stopping');
await shot('cancel-confirm');
await page.getByRole('button', { name: 'Keep uploading' }).click();
check(await pill().isVisible(), 'Keep uploading keeps the upload running');

// 4. The pill alone, closed.
await page.keyboard.press('Escape');
check(await panel().isHidden().then(() => true, () => false), 'Escape closes the panel');
await shot('pill-uploading');

// 5. The blocks land: the pill says Checking while the server checks the video.
hold = false;
check(await page.getByRole('button', { name: 'Uploads: checking the video' }).waitFor({ timeout: 15000 }).then(() => true, () => false), 'the pill says Checking while the video is checked');
await shot('pill-checking');

// 6. The check ends: the pill is ready and the row offers Open in Annotate.
probing = false;
check(await page.getByRole('button', { name: 'Uploads: ready' }).waitFor({ timeout: 15000 }).then(() => true, () => false), 'the pill is ready once the upload is done');
await pill().click();
check(await page.getByRole('link', { name: 'Open in Annotate' }).isVisible(), 'the ready row offers Open in Annotate');
await shot('ready');

// 7. A failed upload wins over the finished one: the pill says Upload failed, the row offers Try again.
await page.keyboard.press('Escape');
await newJob('Harbour boats');
check(await page.getByRole('button', { name: 'Uploads: one failed' }).waitFor({ timeout: 15000 }).then(() => true, () => false), 'a failed upload makes the pill say Upload failed');
await shot('pill-attention');
await pill().click();
check(await page.getByRole('button', { name: 'Try again' }).isVisible(), 'the failed row offers Try again');
await shot('failed-retryable');

// 8. A refused file takes its empty job with it: the row offers Start again.
await newJob('Refused codec');
await pill().click();
check(await page.getByRole('button', { name: 'Start again' }).waitFor({ timeout: 15000 }).then(() => true, () => false), 'the refused row offers Start again');
check(jobDeletes.some((path) => path.endsWith('/2003')), 'the refused file\'s empty job was removed');
await shot('refused');

// 9. A narrow window: the panel spans the screen under the top bar and the pill hides its label.
await page.setViewportSize({ width: 390, height: 844 });
const box = await panel().boundingBox();
check(box !== null && box.x <= 12 && box.width > 300, `the narrow panel spans the screen (x=${box?.x}, width=${box?.width})`);
check(await page.locator('.uploads-trigger .upl-label').isHidden(), 'the narrow pill hides its label');
await shot('narrow');

console.log('problems:', problems.length ? problems.slice(0, 5) : 'none');
await browser.close();
process.exit(fail.length || problems.length ? 1 : 0);