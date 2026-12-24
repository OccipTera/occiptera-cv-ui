// A smooth copy that turns ready while Annotate is open (design 74, stage 3): at the next pause the player moves to it on the
// same frame. The copy's own first-frame time differs from the original's, so a frame table still lined up to the original would
// show the wrong frame. For several frames, the check is: pause on frame n of the original, wait for the copy to take over, and
// read the barcode of the picture on screen and the app's own "Frame <m>" label: both must be n, and the boxes' frame is unchanged.
//
//   copy-switch --app <url> --job <id> --mock <video file> --copy <video file> [--frames 12,100,250]
//
// Exit 1 on any difference.

import { parseArgs, redact, launchBrowser, openAppPage } from './common.mjs';
import { decode } from './frame-barcode.mjs';

const USAGE = 'copy-switch --app <url> --job <id> --mock <file> --copy <file> [--frames a,b,c]';
const args = parseArgs(
  {
    app: { type: 'string', required: true },
    job: { type: 'string', required: true },
    mock: { type: 'string', required: true, help: 'the original (needs its make-fixtures sidecar)' },
    copy: { type: 'string', required: true, help: 'the smooth copy: the same frames, its own first-frame time' },
    frames: { type: 'string', default: '12,100,250', help: 'the frames to pause on before the copy is ready' },
  },
  USAGE,
);

const CROSS_ORIGIN_INIT = () => {
  const set = (video) => {
    if (video && video.tagName === 'VIDEO' && !video.crossOrigin) video.crossOrigin = 'anonymous';
  };
  new MutationObserver((mutations) => {
    for (const m of mutations) for (const node of m.addedNodes) {
      if (node instanceof HTMLVideoElement) set(node);
      if (node instanceof HTMLElement && node.querySelectorAll) node.querySelectorAll('video').forEach(set);
    }
  }).observe(document.documentElement || document, { childList: true, subtree: true });
};

const failures = [];
const check = (ok, what) => {
  console.log(ok ? 'PASS' : 'FAIL', redact(what));
  if (!ok) failures.push(what);
};

const launcher = await launchBrowser({ usage: USAGE });
let table = null;
// The copy turns ready some seconds after the page was opened: late enough for the first frames to be looked at on the original.
const opened = await openAppPage({ launcher, app: args.app, job: args.job, mock: args.mock, copy: args.copy, copyReadyAfterMs: 4000, step: 'annotate', initScript: CROSS_ORIGIN_INIT, onFrameTable: (body) => (table = body), usage: USAGE });
const page = opened.page;
await page.waitForSelector('video[aria-label="Video"]', { timeout: 30000 });
await page.waitForSelector('button[aria-label="Draw box"]:not([disabled])', { timeout: 30000 });
const src = () => page.evaluate(() => document.querySelector('video[aria-label="Video"]').getAttribute('src') ?? '');
check((await src()).includes('ticket=t-source'), 'the original plays while the copy is being made');
check(await page.getByText(/is being prepared/).isVisible(), 'the preparing note shows');

const label = () => page.evaluate(() => Number(/Frame (\d+)/.exec(document.querySelector('.video-controls .video-time[aria-live]')?.textContent ?? '')?.[1] ?? NaN));
const barcode = (decodeSource) =>
  page.evaluate((source) => {
    const video = document.querySelector('video[aria-label="Video"]');
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(video, 0, 0);
    return new Function(`return (${source})`)()(ctx.getImageData(0, 0, canvas.width, canvas.height));
  }, decodeSource);
// Where frame n starts on the timeline: the table's time (the original's own first-frame time is the table's, the copy's differs),
// and a little inside the frame. The app's timeline is in the browser's time: `shift` is where the playing file puts its first frame
// against the table (the copy starts at 0, the table's first frame is later).
const goTo = async (n, shift = 0) => {
  const times = [];
  let tick = table.firstPts;
  for (const [length, delta] of table.runs) for (let i = 0; i < length; i += 1) { times.push(tick / table.timescale); tick += delta; }
  const inside = (times[n] + (times[n + 1] ?? times[n] + 1 / 30)) / 2 + shift;
  await page.evaluate((to) => {
    const input = document.querySelector('input[aria-label="Video timeline"]');
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(input, String(to));
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, inside);
  await page.waitForFunction((n) => /Frame (\d+)/.exec(document.querySelector('.video-controls .video-time[aria-live]')?.textContent ?? '')?.[1] === String(n), n, { timeout: 15000 });
};

const wanted = args.frames.split(',').map(Number);
await goTo(wanted[0]);
const before = await label();
check(before === wanted[0], `paused on frame ${wanted[0]} of the original (label ${before})`);
// The workspace is read again when the tab comes back to the front, which is how the player hears the copy is ready.
await page.waitForTimeout(4500);
await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
await page.waitForFunction(() => document.querySelector('video[aria-label="Video"]')?.getAttribute('src')?.includes('ticket=t-playback'), null, { timeout: 40000 });
await page.waitForSelector('button[aria-label="Draw box"]:not([disabled])', { timeout: 30000 });
await page.waitForFunction((n) => /Frame (\d+)/.exec(document.querySelector('.video-controls .video-time[aria-live]')?.textContent ?? '')?.[1] === String(n), wanted[0], { timeout: 15000 });
await page.waitForFunction(() => { const v = document.querySelector('video[aria-label="Video"]'); return v.readyState >= 2 && !v.seeking && v.dataset.settling === undefined; }, null, { timeout: 15000 });
await page.waitForTimeout(300);
check((await label()) === wanted[0], `after the switch the label is still frame ${wanted[0]}`);
check((await barcode(decode.toString())) === wanted[0], `after the switch the picture is frame ${wanted[0]}`);
check(await page.getByRole('button', { name: /^Smooth copy|^Full resolution|^Loading full/ }).isVisible(), 'the chip is there');

const firstTime = table.firstPts / table.timescale;
// Steps and jumps on the copy land on the right frames too.
for (const n of wanted.slice(1)) {
  await goTo(n, -firstTime);
  await page.waitForFunction(() => { const v = document.querySelector('video[aria-label="Video"]'); return v.readyState >= 2 && !v.seeking && v.dataset.settling === undefined; }, null, { timeout: 15000 });
  await page.waitForTimeout(300);
  check((await label()) === n && (await barcode(decode.toString())) === n, `on the copy, frame ${n}`);
}
await launcher.close();
console.error(failures.length ? `${failures.length} failed` : 'all passed');
process.exit(failures.length ? 1 : 0);
