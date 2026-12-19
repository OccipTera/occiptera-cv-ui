// Background uploads (#259) in a real browser against a mocked API: "Create & start" closes the dialog once the server accepted the
// upload and stays on the page; the upload carries on while the person goes to another page; the "no video yet" panel on Annotate follows
// the same upload (uploading, checking, failed with the file held). Screenshots: e2e/out/bg-*.png, for comparing with
// docs/design/259-background-upload/mocks/ (uploads-after-create, continue-upload-*).
// The app must be running:   APP=http://localhost:5175 node e2e/background-upload.mjs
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
let createDown = false; // the create step fails like a lost connection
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
  if (p === '/api/v1/jobs' && method === 'POST') return json(route, { jobId: '2001', status: 'QUEUED', draft: true, objectsCount: 0 }, 201);
  if (/^\/api\/v1\/jobs\/\d+$/.test(p) && method === 'DELETE') { jobDeletes.push(p); return json(route, { orphanedArtifacts: [] }); }
  if (/^\/api\/v1\/jobs\/(\d+)$/.test(p) && method === 'GET') return json(route, noVideo(p.split('/').pop(), p.endsWith('3002') ? 'Harbour boats' : 'Street-cam north'));
  if (/\/video-uploads$/.test(p) && method === 'POST') {
    if (createDown && p.includes('/3002/')) return route.abort('connectionreset');
    return json(route, { uploadId: 'u1', expiresAt: new Date(Date.now() + 3600e3).toISOString(), blockSizeBytes: blockSize, maxConcurrency: 1, sizeBytes: clip.length, resumed: false }, 201);
  }
  if (/\/blocks\/\d+$/.test(p) && method === 'PUT') {
    putCount += 1;
    while (hold) await new Promise((r) => setTimeout(r, 100));
    return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } });
  }
  if (/\/video-uploads\/u1\/complete$/.test(p)) { completes += 1; return json(route, { uploadId: 'u1', status: 'probing' }); }
  if (/\/video-uploads\/u1$/.test(p) && method === 'GET') return json(route, { uploadId: 'u1', status: probing ? 'probing' : 'ready', storedBlocks: [] });
  if (p.endsWith('/logs')) return json(route, { items: [], hasOlder: false, source: 'live' });
  return json(route, { code: 'http.503' }, 503);
});

// 1. Create & start: the dialog closes on accept, the URL stays, the toast says where the progress is.
await page.goto(APP + '/jobs');
await page.getByRole('button', { name: /New job/ }).first().click();
await page.getByLabel('Job name').fill('Street-cam north');
await page.getByRole('button', { name: 'Add label' }).click();
await page.getByLabel('Class name 1').fill('car');
await page.locator('input[aria-label="Video file"]').setInputFiles(clipPath);
await page.getByRole('button', { name: 'Create & start' }).click();
await page.getByRole('dialog', { name: 'New job' }).waitFor({ state: 'detached', timeout: 10000 });
check(new URL(page.url()).pathname === '/jobs', `the dialog closed and the URL did not change (${page.url()})`);
const toast = page.getByText('Upload started. You can keep working; progress is in the top bar.');
check(await toast.waitFor({ timeout: 3000 }).then(() => true, () => false), 'the toast says the upload started');
await page.screenshot({ path: `e2e/out/bg-uploads-after-create${theme === 'dark' ? '-dark' : ''}.png` });

// 2. The upload carries on across pages.
await page.getByRole('link', { name: 'Datasets' }).first().click();
await page.waitForURL(/\/datasets/);
const before = putCount;
hold = false;
const deadline = Date.now() + 15000;
while (completes === 0 && Date.now() < deadline) await page.waitForTimeout(200);
check(putCount > before || putCount >= BLOCKS, `blocks kept going after leaving the page (${putCount} sent)`);
check(completes === 1, 'the upload was completed from another page');
check(jobDeletes.length === 0, 'no job was deleted');
probing = false;

// 3. The "no video yet" panel on Annotate: uploading, checking, failed.
hold = true; probing = true; completes = 0; putCount = 0;
await page.goto(APP + '/jobs/3001/annotate');
await page.getByText('This job has no video yet').waitFor({ timeout: 15000 });
await page.screenshot({ path: `e2e/out/bg-continue-upload-no-file${theme === 'dark' ? '-dark' : ''}.png` });
await page.locator('input[data-testid="continue-picker"]').setInputFiles(clipPath);
await page.getByRole('heading', { name: 'Uploading the video' }).waitFor({ timeout: 10000 });
check(await page.getByRole('button', { name: 'Cancel upload' }).isVisible(), 'uploading shows Cancel upload');
check(await page.getByText('You can leave this page; the upload carries on while this tab is open.').isVisible(), 'uploading shows the carries-on note');
await page.screenshot({ path: `e2e/out/bg-continue-upload-uploading${theme === 'dark' ? '-dark' : ''}.png` });
hold = false;
await page.getByRole('heading', { name: 'Checking the video…' }).waitFor({ timeout: 15000 });
await page.screenshot({ path: `e2e/out/bg-continue-upload-checking${theme === 'dark' ? '-dark' : ''}.png` });

createDown = true;
await page.goto(APP + '/jobs/3002/annotate');
await page.getByText('This job has no video yet').waitFor({ timeout: 15000 });
await page.locator('input[data-testid="continue-picker"]').setInputFiles(clipPath);
await page.getByRole('heading', { name: 'The upload stopped' }).waitFor({ timeout: 10000 });
check(await page.getByRole('button', { name: 'Try again' }).isVisible() && await page.getByRole('button', { name: 'Choose a different file' }).isVisible(), 'failed shows Try again and Choose a different file');
await page.screenshot({ path: `e2e/out/bg-continue-upload-failed-retryable${theme === 'dark' ? '-dark' : ''}.png` });

console.log('problems:', problems.length ? problems.slice(0, 5) : 'none');
await browser.close();
process.exit(fail.length || problems.length ? 1 : 0);
