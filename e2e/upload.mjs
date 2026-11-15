// Real-stack check of the upload and playback path (plan 07 deploy-time checks), in a real browser against a real API,
// Azurite storage, Redis and the media worker. Nothing is mocked except the browser's network drop.
//
// Start the stack first (see e2e/README.md), then:   API=http://127.0.0.1:18000 node e2e/upload.mjs
//
// It checks that: a multi-block upload survives a dropped connection and completes; the worker accepts the video; the
// video plays from a signed link; the link is renewed while the video plays (needs BLOB_SIGNED_URL_TTL_SECONDS=150 or
// less on the API) without losing the playback position; and the thumbnail loads from a signed link.
import fs from 'node:fs';
import { launch } from './browser.mjs';

const API = process.env.API ?? 'http://127.0.0.1:18000';
const APP = process.env.APP ?? 'http://localhost:5173';
const VIDEO = process.env.VIDEO ?? new URL('./out/big.webm', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
if (!fs.existsSync(VIDEO)) throw new Error(`No test video at ${VIDEO}. Set VIDEO to a webm or mp4 of at least 20 MB.`);

const fail = [];
const check = (ok, what) => { console.log(ok ? 'PASS' : 'FAIL', what); if (!ok) fail.push(what); };
const problems = [];

const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
await page.addInitScript(() => localStorage.setItem('onboarding_done', '1'));
page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
await page.route('**/config.json', (route) =>
  route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ apiBaseUrl: API }) }));

// The network drop: the first three block uploads go through, the next three fail as if the connection broke.
let blockPuts = 0;
let dropped = 0;
let committed = false;
await page.route(/127\.0\.0\.1:20000\/.*comp=block(?!list)/, (route) => {
  if (route.request().method() !== 'PUT') return route.continue();
  blockPuts += 1;
  if (blockPuts > 3 && dropped < 3) { dropped += 1; return route.abort('connectionreset'); }
  return route.continue();
});
page.on('request', (r) => { if (/comp=blocklist/.test(r.url()) && r.method() === 'PUT') committed = true; });

await page.goto(APP + '/');
await page.getByRole('button', { name: /New job/ }).first().click();
await page.getByRole('button', { name: '+ Add label' }).click();
await page.getByLabel('Class name 1').fill('thing');
await page.locator('input[aria-label="Video file"]').setInputFiles(VIDEO);
const sizeMb = fs.statSync(VIDEO).size / 1e6;
await page.getByRole('button', { name: 'Create & start' }).click();

await page.waitForURL(/\/jobs\/\d+\/annotate/, { timeout: 180000 });
const jobId = page.url().match(/\/jobs\/(\d+)/)[1];
check(dropped === 3, `the connection was dropped three times during the upload (${dropped})`);
check(committed, `the upload completed after the drop and the blocks were committed (${blockPuts} block requests for a ${sizeMb.toFixed(1)} MB file)`);

// The worker has accepted it: the workspace has the video and it plays from a signed link.
await page.waitForSelector('video[aria-label="Video"]', { timeout: 120000 });
await page.waitForFunction(() => document.querySelector('video')?.readyState >= 2, null, { timeout: 120000 });
const first = await page.evaluate(() => document.querySelector('video').currentSrc);
check(/sig=/.test(first) && /127\.0\.0\.1:20000/.test(first), 'the video plays from a signed storage link');
const expiry = (url) => Date.parse(decodeURIComponent(/[?&]se=([^&]+)/.exec(url)?.[1] ?? ''));
const firstExpiry = expiry(first);
check(Number.isFinite(firstExpiry) && firstExpiry - Date.now() < 170000, `the link is short-lived (${Math.round((firstExpiry - Date.now()) / 1000)} s left)`);

// Timeline previews: hovering the slider shows the picture of that moment, cut from a real sprite the media worker made.
const timeline = page.getByLabel('Video timeline');
const timelineBox = await timeline.boundingBox();
await page.mouse.move(timelineBox.x + timelineBox.width * 0.5, timelineBox.y + timelineBox.height / 2);
const preview = page.getByTestId('timeline-preview');
await preview.waitFor({ timeout: 10000 }).catch(() => undefined);
check((await preview.count()) === 1, 'hovering the timeline shows a preview of that moment');
if (await preview.count()) {
  const css = await preview.locator('.video-timeline-preview-picture').evaluate((el) => ({ image: el.style.backgroundImage, size: el.style.backgroundSize, pos: el.style.backgroundPosition }));
  const spriteUrl = /url\("(.+)"\)/.exec(css.image)?.[1];
  check(Boolean(spriteUrl) && /sprite\.jpg/.test(spriteUrl) && /sig=/.test(spriteUrl), `the preview comes from the signed sprite link (${css.size}, at ${css.pos})`);
  const dims = await page.evaluate((url) => new Promise((resolve) => { const img = new Image(); img.onload = () => resolve([img.naturalWidth, img.naturalHeight]); img.onerror = () => resolve(null); img.src = url; }), spriteUrl);
  const [bw, bh] = css.size.split(' ').map((v) => parseInt(v, 10));
  check(Array.isArray(dims) && dims[0] === bw && dims[1] === bh, `the sprite picture is the size the layout says (${JSON.stringify(dims)} against ${bw}x${bh})`);
  await page.screenshot({ path: 'e2e/out/timeline-preview.png' });
}
await page.mouse.move(5, 5);
check((await preview.count()) === 0, 'the preview goes away when the pointer leaves the timeline');

// Play, then wait for the link to be renewed while the video keeps its place.
await page.evaluate(() => { const v = document.querySelector('video'); v.muted = true; v.currentTime = 1.0; });
await page.waitForTimeout(800);
const before = await page.evaluate(() => document.querySelector('video').currentTime);
let renewed = null;
const deadline = Date.now() + 150000;
while (Date.now() < deadline && !renewed) {
  await page.waitForTimeout(3000);
  const now = await page.evaluate(() => document.querySelector('video').currentSrc);
  if (now !== first) renewed = now;
}
check(Boolean(renewed), 'the link was renewed before it expired, while the page stayed open');
if (renewed) {
  check(expiry(renewed) > firstExpiry, 'the renewed link expires later than the first one');
  await page.waitForFunction(() => document.querySelector('video').readyState >= 2, null, { timeout: 20000 });
  const after = await page.evaluate(() => document.querySelector('video').currentTime);
  check(Math.abs(after - before) < 0.6, `the playback position survived the renewal (${before.toFixed(2)} s then ${after.toFixed(2)} s)`);
  const errored = await page.evaluate(() => Boolean(document.querySelector('video').error));
  check(!errored, 'the video element reports no error after the renewal');
}

// The job card's thumbnail loads from a signed link.
await page.goto(APP + '/');
await page.waitForSelector('.job-card', { timeout: 30000 });
const thumb = page.locator('.job-card-thumb').first();
if ((await thumb.count()) && (await thumb.evaluate((el) => el.tagName)) === 'IMG') {
  await page.waitForTimeout(1500);
  const ok = await thumb.evaluate((img) => img.complete && img.naturalWidth > 0);
  const src = await thumb.getAttribute('src');
  check(ok && /sig=/.test(src ?? ''), 'the job card thumbnail loads from a signed link');
} else {
  check(false, 'the job card shows a thumbnail');
}

console.log('job', jobId, '| problems:', problems.length ? problems.slice(0, 5) : 'none');
await browser.close();
process.exit(fail.length ? 1 : 0);
