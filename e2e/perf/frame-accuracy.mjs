// Proves frame accuracy the way design 74 requires: for each sampled frame n, the app's own
// seek-to-frame (the "Video timeline" range) must show the frame whose barcode is n. The barcode is
// read from the <video> drawn to a canvas at its video size, with frame-barcode's decode(). The app's
// "Frame <m>" label is recorded when it differs from n. Before stage 1 this is EXPECTED to fail on
// variable-frame-rate fixtures (the app turns time into a frame with the average fps); the script
// does not work around that.
//
// When the app reads a frame table, the timeline value for frame n is a point inside frame n by that
// table's times (shifted by what the browser reports for frame 0), not n / fps.
//
//   frame-accuracy --app <url> --job <id> [--sample k] [--mock <video file>] [--copy <video file>] [--detail]
//
// --copy <file> (with --mock) makes the mocked job one with a smooth copy ready, played from that file (its frames are the
// original's; its first-frame time may differ). --detail then waits, for each frame, for the original's full-resolution picture
// to take the copy's place and reads the barcode from THAT element; the copy's own picture is checked too.
//
// --sample k (an integer >= 2) checks k evenly spread frames; the default is every frame
// 0..frameCount-1. A frame is a mismatch when the barcode the app shows is not n OR when the app's
// own "Frame <m>" label is not n (a missing label counts as a mismatch). Prints each mismatch (at
// most the first 50), then `checked <k> mismatches <m>`, then ONE JSON line. Exit 1 when there are
// mismatches, when nothing was checked, or when the video has fewer than 2 frames; 0 otherwise.

import { parseArgs, failUsage, redact, mockFacts, launchBrowser, openAppPage } from './common.mjs';
import { decode } from './frame-barcode.mjs';

const USAGE = 'frame-accuracy --app <url> --job <id> [--sample k] [--mock file] [--profile dir]';

const args = parseArgs(
  {
    app: { type: 'string', required: true, help: 'the app address (e.g. http://localhost:5174)' },
    job: { type: 'string', required: true, help: 'job id' },
    sample: { type: 'number', help: 'check k evenly spread frames, an integer >= 2 (default: every frame)' },
    mock: { type: 'string', help: 'mock a video file instead of a real backend' },
    copy: { type: 'string', help: 'with --mock: a smooth copy of it (same frames), played instead' },
    detail: { type: 'flag', help: 'with --copy: read the barcode from the full-resolution picture shown when paused' },
    'back-from': { type: 'number', help: 'also: go to this frame and press "Previous frame" eight times' },
    profile: { type: 'string', help: 'persistent headed Chrome profile dir (owner signs in once)' },
  },
  USAGE,
);

// --sample must be a whole number of at least 2 frames: 1 or fewer cannot show a mismatch.
if (args.sample !== undefined && (!Number.isInteger(args.sample) || args.sample < 2)) {
  failUsage(`--sample must be an integer >= 2`, USAGE);
}
if (args.mock) mockFacts(args.mock, USAGE);
if ((args.copy || args.detail) && !args.mock) failUsage('--copy and --detail need --mock', USAGE);
if (args.detail && !args.copy) failUsage('--detail needs --copy', USAGE);

const TIMEOUT_MS = 20000;

// The in-page measurement, injected once. It draws the <video> to a canvas at its video size and
// decodes the top-left barcode; the decode function and the barcode geometry are frame-barcode's,
// injected as strings (the page has no module scope, so every name the script uses must be injected).
const IN_PAGE = `
window.__fa = (() => {
  const DECODE = ${decode.toString()};
  const video = document.querySelector('video[aria-label="Video"]');
  if (!video) throw new Error('no video[aria-label="Video"]');

  // The frame the app labels (the "Frame <m>" text), or null.
  const appLabel = () => {
    const el = document.querySelector('.video-controls .video-time[aria-live]');
    const m = el ? /Frame (\\d+)/.exec(el.textContent) : null;
    return m ? Number(m[1]) : null;
  };

  // Seek the app to frame n through its own timeline range, wait for the seek, then draw the video
  // and decode the barcode. Returns the decoded number, or null on timeout.
  //
  // A same-value range input fires no change event, so the app's seek would be a no-op (no "seeked",
  // no new frame): when the target equals the current value, move to a value that maps to a different
  // frame first and let that seek settle before aiming at the target. The frame is read after the
  // TARGET's "seeked" event, so the move-away can never be mistaken for the target frame.
  // Where frame n sits on the timeline: n / fps without a frame table, else a 0.01 s step inside the frame.
  let starts = null;
  const valueFor = (n, fps) => {
    if (!starts) return Math.round((n / fps) * 100) / 100;
    const start = starts[n];
    const end = n + 1 < starts.length ? starts[n + 1] : start + (start - starts[n - 1]);
    const onStep = Math.ceil((start + 0.0001) * 100) / 100;
    return onStep < end ? onStep : (start + end) / 2;
  };

  // Line the table up with the browser: the media time it reports for the picture at the start.
  const useTable = async (table) => {
    // Seeking to where the video already is presents nothing, so go away first.
    const present = (to) =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('no frame was presented')), 20000);
        video.requestVideoFrameCallback((_, meta) => { clearTimeout(timer); resolve(meta.mediaTime); });
        video.currentTime = to;
      });
    await present(video.duration / 2);
    const origin = await present(0);
    const times = [];
    let tick = 0;
    for (const [length, delta] of table.runs) for (let i = 0; i < length; i += 1) { times.push(tick / table.timescale + origin); tick += delta; }
    starts = times;
  };

  // The app may need more than one seek to show a frame (it plays up to one it cannot seek to) and says so with
  // data-settling on the video: wait for the seek, then for the app to be done, then give the frame two paints.
  const settle = async (act, timeoutMs) => {
    const end = performance.now() + timeoutMs;
    let seeked = false;
    const onSeeked = () => (seeked = true);
    video.addEventListener('seeked', onSeeked);
    act();
    while (!(seeked && !video.seeking && video.paused && video.dataset.settling === undefined)) {
      if (performance.now() > end) { video.removeEventListener('seeked', onSeeked); return false; }
      await new Promise((res) => setTimeout(res, 20));
    }
    video.removeEventListener('seeked', onSeeked);
    await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
    return true;
  };

  const read = (element = video) => {
    // An unloaded picture is never frame 0: a canvas of zeros would decode as one.
    if (element.readyState < 2 || !element.videoWidth) return null;
    const canvas = document.createElement('canvas');
    canvas.width = element.videoWidth;
    canvas.height = element.videoHeight;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(element, 0, 0);
    // The WHOLE picture, not just the barcode row: decode() also checks that the area below the
    // row carries some variation, which a blank or flat picture does not.
    return DECODE(ctx.getImageData(0, 0, canvas.width, canvas.height));
  };

  // The original's picture that takes the copy's place when a frame is paused: wait for it to be shown, then read it.
  const readDetail = async (timeoutMs) => {
    const detail = document.querySelector('video[preload="none"]');
    const end = performance.now() + timeoutMs;
    while (detail?.dataset.shown !== 'true') {
      if (!detail || performance.now() > end) return null;
      await new Promise((res) => setTimeout(res, 20));
    }
    return read(detail);
  };

  const seekAndDecode = async (n, fps, timeoutMs, detail = false) => {
    const input = document.querySelector('input[aria-label="Video timeline"]');
    if (!input) return null;
    const target = valueFor(n, fps);
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    const setValue = (v) => {
      setter.call(input, String(v));
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    // Move away first: a value one frame past the target maps to a different frame, so the app really seeks.
    if (Number(input.value) === target && !(await settle(() => setValue(valueFor(n > 0 ? n - 1 : n + 1, fps)), timeoutMs))) return null;
    if (!(await settle(() => setValue(target), timeoutMs))) return null;
    const copyPicture = read();
    if (!detail) return copyPicture;
    // Both pictures must be frame n. A copy that is not is reported as the copy's number; the detail's number otherwise.
    const detailPicture = await readDetail(timeoutMs);
    return copyPicture !== n ? copyPicture : detailPicture;
  };

  // One press of "Previous frame", and the frame then shown.
  const stepBack = async (timeoutMs, detail = false) => {
    if (!(await settle(() => document.querySelector('button[aria-label="Previous frame"]').click(), timeoutMs))) return null;
    const copyPicture = read();
    return detail ? ((await readDetail(timeoutMs)) ?? null) ?? copyPicture : copyPicture;
  };

  return { seekAndDecode, stepBack, appLabel, useTable };
})();
`;

// The app's <video> plays from the API origin (a different origin than the app), so drawing it to a
// canvas would taint the canvas and getImageData would throw. Setting crossOrigin="anonymous" on the
// element before its src loads makes the media fetch CORS-mode; with the mock's Access-Control-Allow-Origin
// header the canvas stays readable. The app code is not owned, so this is done from an init script:
// the video element is added to the DOM before its src is set (the src waits for an async ticket), so
// the observer below sets crossOrigin in time.
const CROSS_ORIGIN_INIT = () => {
  const set = (video) => {
    if (video && video.tagName === 'VIDEO' && !video.crossOrigin) video.crossOrigin = 'anonymous';
  };
  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      for (const node of m.addedNodes) {
        if (node instanceof HTMLVideoElement) set(node);
        if (node instanceof HTMLElement && node.querySelectorAll) node.querySelectorAll('video').forEach(set);
      }
    }
  });
  observer.observe(document.documentElement || document, { childList: true, subtree: true });
};

async function main() {
  const launcher = await launchBrowser({ profile: args.profile, headed: Boolean(args.profile), usage: USAGE });
  let table = null;
  const opened = await openAppPage({ onFrameTable: (body) => (table = body), launcher, app: args.app, job: args.job, mock: args.mock, copy: args.copy, step: 'annotate', initScript: CROSS_ORIGIN_INIT, usage: USAGE });
  const page = opened.page;
  await page.waitForSelector('video[aria-label="Video"]', { timeout: args.profile ? 300000 : 30000 });
  await page.waitForFunction(() => document.querySelector('video')?.readyState >= 2, null, { timeout: args.profile ? 300000 : 30000 });
  const facts = opened.getFacts();
  const fps = facts?.fps ?? 0;
  const frameCount = facts?.frameCount ?? 0;
  if (!fps || frameCount < 2) {
    console.error(redact(`frame-accuracy: the workspace gives no usable video facts (fps=${fps}, frameCount=${frameCount}); a video needs at least 2 frames to check`));
    await launcher.close();
    process.exit(1);
  }
  await page.evaluate(IN_PAGE);
  if (table) {
    // The app is lined up once it can draw.
    await page.waitForSelector('button[aria-label="Draw box"]:not([disabled])', { timeout: 30000 });
    await page.evaluate((body) => window.__fa.useTable(body), table);
  }
  if (args.mock) console.error('note: --mock routes the API in the page, so these are not performance numbers');

  // The frames to check: --sample k spreads k evenly over 0..frameCount-1; the default is every frame.
  const k = args.sample === undefined ? frameCount : Math.min(args.sample, frameCount);
  const targets = [];
  for (let i = 0; i < k; i += 1) targets.push(Math.round((i * (frameCount - 1)) / (k - 1)));

  const mismatches = [];
  let checked = 0;
  for (const n of targets) {
    const got = await page.evaluate(({ n, fps, timeoutMs, detail }) => window.__fa.seekAndDecode(n, fps, timeoutMs, detail), { n, fps, timeoutMs: TIMEOUT_MS, detail: Boolean(args.detail) });
    const label = await page.evaluate(() => window.__fa.appLabel());
    checked += 1;
    // A mismatch is the barcode that is not the frame asked for, or an app label that is not it (or none).
    if (got !== n || label !== n) {
      mismatches.push({ want: n, got, label });
      if (mismatches.length <= 50) console.error(redact(`mismatch: want ${n}, decoded ${got}, app label ${label}`));
    }
  }

  // Stepping back: from the frame given, every press must show the frame before.
  const backFrom = args['back-from'];
  if (backFrom !== undefined) {
    await page.evaluate(({ n, fps, timeoutMs, detail }) => window.__fa.seekAndDecode(n, fps, timeoutMs, detail), { n: backFrom, fps, timeoutMs: TIMEOUT_MS, detail: Boolean(args.detail) });
    for (let n = backFrom - 1; n >= Math.max(0, backFrom - 8); n -= 1) {
      const started = Date.now();
      const got = await page.evaluate(({ timeoutMs, detail }) => window.__fa.stepBack(timeoutMs, detail), { timeoutMs: TIMEOUT_MS, detail: Boolean(args.detail) });
      const label = await page.evaluate(() => window.__fa.appLabel());
      checked += 1;
      console.error(`back step to ${n}: decoded ${got}, app label ${label}, ${Date.now() - started} ms`);
      if (got !== n || label !== n) mismatches.push({ want: n, got, label, back: true });
    }
  }

  await launcher.close();

  const line = {
    mode: 'frame-accuracy',
    mock: Boolean(args.mock),
    copy: Boolean(args.copy),
    detail: Boolean(args.detail),
    frameTable: Boolean(table),
    fps,
    frameCount,
    sample: k,
    checked,
    mismatches: mismatches.length,
    firstMismatches: mismatches.slice(0, 50),
  };
  console.log(JSON.stringify(line));
  if (mismatches.length > 50) console.error(`... and ${mismatches.length - 50} more mismatches`);
  console.error(`checked ${checked} mismatches ${mismatches.length}`);
  process.exit(mismatches.length || checked === 0 ? 1 : 0);
}

main().catch((error) => {
  console.error(redact(error?.stack ?? error));
  process.exit(1);
});