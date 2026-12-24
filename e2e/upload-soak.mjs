// Large-upload soak: uploads a big file from a real browser to the real stack and watches the
// browser's memory while it goes. Not part of `npm run e2e` (it moves gigabytes). Needs the same stack as upload.mjs.
//
//   VIDEO=e2e/out/soak.mp4 THROTTLE_MBIT=200 API=http://127.0.0.1:18000 node e2e/upload-soak.mjs
//
// The file does not have to be a playable video (the worker will reject it after the upload; that is expected and ignored).
import fs from 'node:fs';
import { launch } from './browser.mjs';

const API = process.env.API ?? 'http://127.0.0.1:18000';
const APP = process.env.APP ?? 'http://localhost:5173';
const VIDEO = process.env.VIDEO ?? 'e2e/out/soak.mp4';
const THROTTLE_MBIT = Number(process.env.THROTTLE_MBIT ?? 0);
const MAX_HEAP_MB = Number(process.env.MAX_HEAP_MB ?? 300);
const sizeMb = fs.statSync(VIDEO).size / 1e6;

const browser = await launch();
const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
const page = await context.newPage();
await page.addInitScript(() => localStorage.setItem('onboarding_done', '1'));
await page.route('**/config.json', (route) =>
  route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ apiBaseUrl: API }) }));

const cdp = await context.newCDPSession(page);
await cdp.send('Performance.enable');
if (THROTTLE_MBIT > 0) {
  const bytesPerSecond = (THROTTLE_MBIT * 1e6) / 8;
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 20, downloadThroughput: bytesPerSecond, uploadThroughput: bytesPerSecond });
}

let peakBlocksInFlight = 0;
let inFlight = 0;
let blocks = 0;
page.on('request', (r) => { if (/comp=block(&|$)/.test(r.url()) && r.method() === 'PUT') { inFlight += 1; blocks += 1; peakBlocksInFlight = Math.max(peakBlocksInFlight, inFlight); } });
const done = (r) => { if (/comp=block(&|$)/.test(r.url()) && r.method() === 'PUT') inFlight -= 1; };
page.on('requestfinished', done);
page.on('requestfailed', done);

await page.goto(APP + '/');
await page.getByRole('button', { name: /New job/ }).first().click();
await page.getByLabel('Job name').fill('Soak test');
await page.getByRole('button', { name: '+ Add label' }).click();
await page.getByLabel('Class name 1').fill('thing');
await page.locator('input[aria-label="Video file"]').setInputFiles(VIDEO);
const started = Date.now();
await page.getByRole('button', { name: 'Create & start' }).click();

const samples = [];
let committed = false;
page.on('request', (r) => { if (/comp=blocklist/.test(r.url()) && r.method() === 'PUT') committed = true; });
while (!committed && Date.now() - started < 30 * 60_000) {
  await page.waitForTimeout(2000);
  const metrics = await cdp.send('Performance.getMetrics');
  const heap = metrics.metrics.find((m) => m.name === 'JSHeapUsedSize')?.value ?? 0;
  samples.push(heap / 1e6);
}
const seconds = (Date.now() - started) / 1000;
const peak = Math.max(...samples);
const rate = (sizeMb * 8) / seconds;
console.log(JSON.stringify({
  fileMB: Math.round(sizeMb), seconds: Math.round(seconds), averageMbit: Math.round(rate), throttleMbit: THROTTLE_MBIT || null,
  blocksSent: blocks, peakBlocksInFlight, jsHeapPeakMB: Math.round(peak), jsHeapMedianMB: Math.round(samples.sort((a, b) => a - b)[Math.floor(samples.length / 2)]),
  committed,
}, null, 2));
const ok = committed && peak < MAX_HEAP_MB;
console.log(ok ? 'PASS' : 'FAIL', `upload committed and the page's JS heap stayed under ${MAX_HEAP_MB} MB (peak ${Math.round(peak)} MB)`);
await browser.close();
process.exit(ok ? 0 : 1);
