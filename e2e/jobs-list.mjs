// Real-browser check of the Jobs list (design 788): the filter strip's counts, the filters in the address and the request,
// the old address values, the next-step buttons, the search, the live update and the drop of a video; one screenshot per state
// in e2e/out/jobs-list-<state>.png, for comparing with docs/design/788-jobs-and-job-page/mocks/.
import { launch } from './browser.mjs';
import fs from 'node:fs';

const FIX = new URL('../src/test/fixtures/', import.meta.url);
const base = JSON.parse(fs.readFileSync(new URL('jobs-list.json', FIX), 'utf8'));
const APP = process.env.APP ?? 'http://localhost:5173';

// The fixture's three jobs plus one per step, a failed job and a changed-since job; the uploading one (2001) waits for an upload this tab starts.
const extra = [
  { jobId: '1004', name: 'no-video-yet', status: 'COMPLETED', draft: false, objectsCount: 0, videoFile: null, step: 'needs_video', createdAt: '2026-12-20T00:00:00+00:00', lastAccessedAt: null, thumbnailUrl: null, live: null, activity: [], flaggedPending: 0 },
  { jobId: '1005', name: 'ready-to-track', status: 'COMPLETED', draft: false, objectsCount: 4, videoFile: 'a.mp4', step: 'ready_to_track', createdAt: '2026-12-18T00:00:00+00:00', lastAccessedAt: null, thumbnailUrl: null, live: null, activity: [], flaggedPending: 0 },
  { jobId: '1006', name: 'tracking-job', status: 'TRACKING', draft: false, objectsCount: 4, videoFile: 'b.mp4', step: 'tracking', createdAt: '2026-12-15T00:00:00+00:00', lastAccessedAt: null, thumbnailUrl: null, live: { percent: 42, stage: 'tracking' }, activity: [], flaggedPending: 0 },
  { jobId: '1007', name: 'to-review', status: 'COMPLETED', draft: false, objectsCount: 12, videoFile: 'c.mp4', step: 'to_review', createdAt: '2026-12-10T00:00:00+00:00', lastAccessedAt: null, thumbnailUrl: null, live: null, activity: [], flaggedPending: 197 },
  { jobId: '1008', name: 'ready-to-publish', status: 'COMPLETED', draft: false, objectsCount: 3, videoFile: 'd.mp4', step: 'ready_to_publish', createdAt: '2026-12-08T00:00:00+00:00', lastAccessedAt: null, thumbnailUrl: null, live: null, activity: [], flaggedPending: 0 },
  { jobId: '1009', name: 'published-job', status: 'COMPLETED', draft: false, objectsCount: 5, videoFile: 'e.mp4', step: 'published', createdAt: '2026-12-01T00:00:00+00:00', lastAccessedAt: null, thumbnailUrl: null, live: null, activity: [], flaggedPending: 0, published: { datasetId: 'ds_9', datasetName: 'Street cars', versionId: 'dsv_9', versionNumber: 1, versionName: 'v1', changedSince: true } },
  { jobId: '1010', name: 'failed-job', status: 'FAILED', draft: false, objectsCount: 0, videoFile: 'f.mp4', step: 'tracking', createdAt: '2026-11-30T00:00:00+00:00', lastAccessedAt: null, thumbnailUrl: null, live: null, activity: [], flaggedPending: 0 },
  { jobId: '2001', name: 'uploading-job', status: 'DRAFT', draft: true, objectsCount: 0, videoFile: null, step: 'needs_video', createdAt: '2026-12-22T00:00:00+00:00', lastAccessedAt: null, thumbnailUrl: null, live: null, activity: [], flaggedPending: 0 },
];
const items = [...base.items, ...extra];
const stepCounts = {};
for (const step of ['needs_video', 'needs_boxes', 'ready_to_track', 'tracking', 'to_review', 'ready_to_publish', 'published']) stepCounts[step] = items.filter((j) => j.step === step).length;

let percent = 42;
let seq = 0;
const jobRequests = [];
let listFails = false;

const json = (route, body, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });

const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.addInitScript(() => {
  localStorage.setItem('onboarding_done', '1');
});
const problems = [];
page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));

await page.route('**/config.json', (r) => json(r, { apiBaseUrl: 'http://api.test' }));
await page.route('http://api.test/**', async (route) => {
  const url = new URL(route.request().url());
  const p = url.pathname;
  if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
  if (p === '/api/v1/auth/config') return json(route, { mode: 'disabled' });
  if (p === '/api/v1/me') return json(route, { userId: 1, displayName: 'Test User', status: 'active' });
  if (p === '/api/v1/me/preferences') return json(route, {});
  if (p === '/health/ready') return json(route, { status: 'ready' });
  if (p === '/api/v1/me/notifications') return json(route, { items: [], unreadCount: 0, nextCursor: null });
  if (p === '/api/v1/me/activity') return json(route, { items: [] });
  if (p === '/api/v1/jobs') {
    jobRequests.push(url.searchParams);
    if (listFails) return json(route, { code: 'storage.unavailable', detail: 'Storage is temporarily unavailable.' }, 503);
    const step = url.searchParams.get('step');
    const search = (url.searchParams.get('search') ?? '').toLowerCase();
    const found = items.filter((j) => (!step || j.step === step) && (!search || j.name.includes(search) || j.jobId.includes(search)));
    return json(route, { items: found, total: found.length, nextCursor: null, stepCounts });
  }
  if (p === '/api/v1/me/job-updates') {
    // Each connection delivers one update and closes; the client reconnects on its own with the last id.
    percent = Math.min(95, percent + 10);
    seq += 1;
    const data = JSON.stringify({ data: { jobId: '1006', status: 'TRACKING', stage: 'tracking', percent } });
    return route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream', 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: `id: 17000000000${seq}-0\ndata: ${data}\n\n` });
  }
  return json(route, { code: 'http.404' }, 404);
});

const fail = [];
const check = (ok, what) => { console.log(ok ? 'PASS' : 'FAIL', what); if (!ok) fail.push(what); };
// The request log lives here, not in the page: wait for it from Node.
const waitForRequest = async (pred, what) => {
  for (let i = 0; i < 100 && !pred(); i += 1) await page.waitForTimeout(100);
  check(pred(), what);
};
const strip = () => page.locator('.jobs-steps .jobs-step');
const countOf = async (label) => parseFloat((await strip().filter({ hasText: label }).first().locator('.jobs-step-count').innerText()).trim());
const rows = () => page.locator('.dt.jl tbody tr');
const shot = async (name, width = 1440, height = 900) => {
  await page.setViewportSize({ width, height });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `e2e/out/jobs-list-${name}.png` });
};

// The strip: a count per step, All jobs the sum; the chosen filter pressed.
await page.goto(`${APP}/jobs`);
await page.waitForSelector('.jobs-steps .jobs-step', { timeout: 15000 });
await page.waitForTimeout(400);
const all = await countOf('All jobs');
let sum = 0;
for (const label of ['Needs a video', 'Needs boxes', 'Ready to track', 'Tracking', 'To review', 'Ready to publish', 'Published']) sum += await countOf(label);
check(all === sum && all === items.length, `the counts add up to All jobs (${all} = ${sum})`);
check((await strip().filter({ hasText: 'All jobs' }).first().getAttribute('aria-pressed')) === 'true', 'All jobs starts pressed');
await shot('table-light');
await page.emulateMedia({ colorScheme: 'dark' });
await shot('table-dark');
await page.emulateMedia({ colorScheme: 'light' });

// A filter click changes the address and the request; pressing it again returns to All jobs.
await strip().filter({ hasText: 'Tracking' }).first().click();
await page.waitForFunction(() => new URLSearchParams(location.search).get('status') === 'tracking', null, { timeout: 8000 });
await waitForRequest(() => jobRequests.at(-1)?.get('step') === 'tracking', 'the Tracking filter sends step=tracking');
check(await rows().count() === 2, `the Tracking filter shows the two tracking jobs (${await rows().count()})`);
await strip().filter({ hasText: 'Tracking' }).first().click();
await page.waitForFunction(() => new URLSearchParams(location.search).get('status') === 'all', null, { timeout: 8000 });
// The list comes back from the query cache (staleTime), so the address and the pressed state are what change here.
check((await strip().filter({ hasText: 'All jobs' }).first().getAttribute('aria-pressed')) === 'true', 'pressing the chosen filter again returns to All jobs');
await page.waitForTimeout(300);
check(await rows().count() === items.length, `All jobs again shows every job (${await rows().count()})`);

// An old address value opens the nearest new filter.
await page.goto(`${APP}/jobs?status=progress`);
await page.waitForFunction(() => new URLSearchParams(location.search).get('status') === 'tracking', null, { timeout: 8000 });
check(await rows().count() === 2, 'the old progress address opens Tracking');
await page.goto(`${APP}/jobs`);
await page.waitForSelector('.dt.jl tbody tr', { timeout: 15000 });

// The next-step buttons open where the step lives.
const button = (label) => page.getByRole('button', { name: new RegExp(`^${label}, `) }).first();
await button('Annotate').click();
await page.waitForFunction(() => /\/jobs\/\d+\/annotate$/.test(location.pathname), null, { timeout: 8000 });
await page.goto(`${APP}/jobs`);
await page.waitForSelector('.dt.jl tbody tr', { timeout: 15000 });
await button('Publish').click();
await page.waitForFunction(() => location.pathname.endsWith('/review') && new URLSearchParams(location.search).get('publish') === 'true', null, { timeout: 8000 });
await page.goto(`${APP}/jobs`);
await page.waitForSelector('.dt.jl tbody tr', { timeout: 15000 });
await button('Open dataset').click();
await page.waitForFunction(() => location.pathname === '/datasets/ds_9', null, { timeout: 8000 });
await page.goto(`${APP}/jobs`);
await page.waitForSelector('.dt.jl tbody tr', { timeout: 15000 });
check(true, 'the next-step buttons open Annotate, Review with the publish dialog and the dataset');

// The search reaches the request and narrows the list.
await page.getByRole('searchbox', { name: 'Search jobs' }).fill('failed-job');
await waitForRequest(() => (jobRequests.at(-1)?.get('search') ?? '') === 'failed-job', 'the search reaches the request');
await page.waitForTimeout(400);
check(await rows().count() === 1, 'the search narrows the list to one job');
await page.getByRole('searchbox', { name: 'Search jobs' }).fill('');
await page.waitForTimeout(400);

// The live update moves the running job's line without a refresh.
await page.waitForFunction(() => {
  const row = [...document.querySelectorAll('.dt.jl tbody tr')].find((r) => r.textContent.includes('tracking-job'));
  return /Tracking, (5[0-9]|[6-9][0-9])%/.test(row?.textContent ?? '');
}, null, { timeout: 15000 }).catch(() => undefined);
const moved = await page.locator('.dt.jl tbody tr', { hasText: 'tracking-job' }).locator('.jobs-status').innerText();
check(/Tracking, (5[0-9]|[6-9][0-9])%/.test(moved), `the live update moved the running job (${moved.trim()})`);

// The cards view, the narrow layouts, the empty and the error states.
await page.evaluate(() => localStorage.setItem('cvf.jobsView', 'grid'));
await page.reload();
await page.waitForSelector('.job-grid-cards .jc', { timeout: 15000 });
await shot('cards-light');
await page.evaluate(() => localStorage.setItem('cvf.jobsView', 'list'));
await page.reload();
await page.waitForSelector('.dt.jl tbody tr', { timeout: 15000 });
await shot('1280-light', 1280, 800);
// The mock's 390 picture shows the cards view.
await page.evaluate(() => localStorage.setItem('cvf.jobsView', 'grid'));
await page.reload();
await page.waitForSelector('.job-grid-cards .jc', { timeout: 15000 });
await shot('390-light', 390, 844);
await page.evaluate(() => localStorage.setItem('cvf.jobsView', 'list'));
await page.setViewportSize({ width: 1440, height: 900 });
await page.getByRole('searchbox', { name: 'Search jobs' }).fill('nothing-matches-this');
await page.waitForTimeout(600);
check(await page.getByRole('heading', { name: 'No job matches' }).count() === 1, 'the empty state says so');
await shot('empty');
await page.getByRole('searchbox', { name: 'Search jobs' }).fill('');
await page.waitForTimeout(400);
listFails = true;
await page.reload();
// The 503 is retried twice before the error state shows.
await page.waitForTimeout(4000);
check(await page.getByRole('alert').filter({ hasText: 'Jobs could not be loaded.' }).count() >= 1, 'the error state offers a retry');
await shot('error');
listFails = false;

// Dropping a video anywhere on the page opens the New job dialog.
await page.reload();
await page.waitForSelector('.jobs-steps .jobs-step', { timeout: 15000 });
await page.evaluate(() => {
  const data = new DataTransfer();
  data.items.add(new File([new Uint8Array(16)], 'clip.webm', { type: 'video/webm' }));
  document.querySelector('.jobs-view').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data }));
});
check(await page.getByRole('dialog', { name: 'New job' }).count() === 1, 'dropping a video opens the New job dialog');

console.log('problems:', problems.length ? problems.slice(0, 5) : 'none');
await browser.close();
process.exit(fail.length ? 1 : 0);
