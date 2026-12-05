// Proves frame accuracy the way design 74 requires: for each sampled frame n, the app's own
// seek-to-frame (the "Video timeline" range) must show the frame whose barcode is n. The barcode is
// read from the <video> drawn to a canvas at its video size, with frame-barcode's decode(). The app's
// "Frame <m>" label is recorded when it differs from n. Before stage 1 this is EXPECTED to fail on
// variable-frame-rate fixtures (the app turns time into a frame with the average fps); the script
// does not work around that.
//
//   frame-accuracy --app <url> --job <id> [--sample k] [--mock <video file>]
//
// --sample k checks k evenly spread frames (default: every frame 0..frameCount-1). Prints each
// mismatch (at most the first 50), then `checked <k> mismatches <m>`, then ONE JSON line. Exit 1
// when there are mismatches, 0 otherwise.

import { parseArgs, launchBrowser, openAppPage } from './common.mjs';
import { decode, WIDTH, HEIGHT } from './frame-barcode.mjs';

const args = parseArgs(
  {
    app: { type: 'string', required: true, help: 'the app address (e.g. http://localhost:5174)' },
    job: { type: 'string', required: true, help: 'job id' },
    sample: { type: 'number', help: 'check k evenly spread frames (default: every frame)' },
    mock: { type: 'string', help: 'mock a video file instead of a real backend' },
    profile: { type: 'string', help: 'persistent headed Chrome profile dir (owner signs in once)' },
  },
  'frame-accuracy --app <url> --job <id> [--sample k] [--mock file] [--profile dir]',
);

const TIMEOUT_MS = 20000;

// The in-page measurement, injected once. It draws the <video> to a canvas at its video size and
// decodes the top-left barcode; the decode function and the barcode geometry are frame-barcode's,
// injected as strings (the page has no module scope, so every name the script uses must be injected).
const IN_PAGE = `
window.__fa = (() => {
  const DECODE = ${decode.toString()};
  const WIDTH = ${WIDTH};
  const HEIGHT = ${HEIGHT};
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
  const seekAndDecode = (n, fps, timeoutMs) =>
    new Promise((resolve) => {
      const input = document.querySelector('input[aria-label="Video timeline"]');
      if (!input) { resolve(null); return; }
      let settled = false;
      const finish = (value) => {
        if (settled) return;
        settled = true;
        video.removeEventListener('seeked', onSeeked);
        clearTimeout(timer);
        resolve(value);
      };
      const onSeeked = async () => {
        // The seek to the target completed; give the frame two paints to be presented before reading it.
        video.removeEventListener('seeked', onSeeked);
        await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(video, 0, 0);
        const data = ctx.getImageData(0, 0, WIDTH, HEIGHT);
        finish(DECODE(data));
      };
      const timer = setTimeout(() => finish(null), timeoutMs);
      const target = Math.round((n / fps) * 100) / 100;
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      const setValue = (v) => {
        setter.call(input, String(v));
        input.dispatchEvent(new Event('input', { bubbles: true }));
      };
      if (Number(input.value) === target) {
        // Move away first: a value one frame past the target maps to a different frame, so the app
        // really seeks; once that seek has settled, aim at the target and read its frame.
        const away = Math.round((target + 1 / fps) * 100) / 100;
        const onAwaySeeked = () => {
          video.removeEventListener('seeked', onAwaySeeked);
          video.addEventListener('seeked', onSeeked, { once: true });
          setValue(target);
        };
        video.addEventListener('seeked', onAwaySeeked, { once: true });
        setValue(away);
      } else {
        video.addEventListener('seeked', onSeeked, { once: true });
        setValue(target);
      }
    });

  return { seekAndDecode, appLabel };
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
  const launcher = await launchBrowser({ profile: args.profile, headed: Boolean(args.profile) });
  const opened = await openAppPage({ launcher, app: args.app, job: args.job, mock: args.mock, step: 'annotate', initScript: CROSS_ORIGIN_INIT });
  const page = opened.page;
  await page.waitForSelector('video[aria-label="Video"]', { timeout: args.profile ? 300000 : 30000 });
  await page.waitForFunction(() => document.querySelector('video')?.readyState >= 2, null, { timeout: args.profile ? 300000 : 30000 });
  const facts = opened.getFacts();
  const fps = facts?.fps ?? 0;
  const frameCount = facts?.frameCount ?? 0;
  if (!fps || !frameCount) {
    console.error(`frame-accuracy: the workspace gives no video facts (fps=${fps}, frameCount=${frameCount})`);
    await launcher.close();
    process.exit(1);
  }
  await page.evaluate(IN_PAGE);

  // The frames to check: --sample k spreads k evenly over 0..frameCount-1; the default is every frame.
  const k = args.sample && args.sample > 0 ? Math.min(Math.round(args.sample), frameCount) : frameCount;
  const targets = [];
  for (let i = 0; i < k; i += 1) targets.push(k === 1 ? 0 : Math.round((i * (frameCount - 1)) / (k - 1)));

  const mismatches = [];
  const labelDiffs = [];
  let checked = 0;
  for (const n of targets) {
    const got = await page.evaluate(({ n, fps, timeoutMs }) => window.__fa.seekAndDecode(n, fps, timeoutMs), { n, fps, timeoutMs: TIMEOUT_MS });
    const label = await page.evaluate(() => window.__fa.appLabel());
    checked += 1;
    if (got !== n) {
      mismatches.push({ want: n, got, label });
      if (mismatches.length <= 50) console.error(`mismatch: want ${n}, decoded ${got}, app label ${label}`);
    } else if (label !== null && label !== n) {
      labelDiffs.push({ frame: n, label });
    }
  }

  await launcher.close();

  const line = {
    mode: 'frame-accuracy',
    mock: args.mock ?? null,
    fps,
    frameCount,
    sample: k,
    checked,
    mismatches: mismatches.length,
    firstMismatches: mismatches.slice(0, 50),
    labelDiffs: labelDiffs.length,
    firstLabelDiffs: labelDiffs.slice(0, 50),
  };
  console.log(JSON.stringify(line));
  if (mismatches.length > 50) console.error(`... and ${mismatches.length - 50} more mismatches`);
  console.error(`checked ${checked} mismatches ${mismatches.length}`);
  process.exit(mismatches.length ? 1 : 0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});