// Times the Annotate player: first frame, seeks, single-frame steps, back steps and playback, the same
// way before and after every stage of design 74. Two modes:
//   --direct <video url>   open <origin>/page.html (a rangeserver like bench/rangeserver.py) and drive
//                          its <video> directly; reads /stats for bytes and requests.
//   --app <url> --job <id>  open the app's Annotate page and drive its video[aria-label="Video"].
// --mbps throttles the network (CDP, 20 ms latency; 0 = none). --runs fresh browser contexts (cold
// cache). --fps overrides the step size (default: the workspace fps in app mode, 60 in direct).
// Prints ONE JSON line to stdout; everything else goes to stderr.

import { parseArgs, p50, p95, throttlePage, launchBrowser, openAppPage, closePage } from './common.mjs';

const args = parseArgs(
  {
    direct: { type: 'string', help: 'video url served by a rangeserver (e.g. http://127.0.0.1:8765/v/clip.webm)' },
    app: { type: 'string', help: 'the app address (e.g. http://localhost:5174)' },
    job: { type: 'string', help: 'job id (with --app)' },
    mbps: { type: 'number', default: 0, help: 'download throttle in Mbit/s; 0 = none' },
    runs: { type: 'number', default: 3, help: 'fresh browser contexts per measurement' },
    fps: { type: 'number', help: 'override the step size (1/fps seconds)' },
    mock: { type: 'string', help: 'mock a video file instead of a real backend' },
    profile: { type: 'string', help: 'persistent headed Chrome profile dir (owner signs in once)' },
  },
  'video-timings --direct <video url> | --app <url> --job <id> [--mbps n] [--runs n] [--fps n] [--mock file] [--profile dir]',
);

const useDirect = Boolean(args.direct);
if (!useDirect && !(args.app && args.job)) {
  console.error('video-timings needs --direct <video url> or --app <url> --job <id>');
  console.error('usage:\n  video-timings --direct <video url> | --app <url> --job <id> [--mbps n] [--runs n] [--fps n] [--mock file] [--profile dir]');
  process.exit(2);
}
if (useDirect && (args.app || args.job)) {
  console.error('video-timings: --direct cannot be combined with --app/--job');
  process.exit(2);
}

const runs = Math.max(1, Math.round(args.runs));
const mbps = args.mbps ?? 0;
const TIMEOUT_MS = 20000;

// Seeks, steps, back steps and playback, driven on the page's video element. Returns raw samples and a
// timeout count; a timed-out operation is counted, never recorded as a normal sample.
async function measureOperations(page, selector, opts) {
  return page.evaluate(
    async ({ selector, fps, seekCount, stepCount, backCount, playbackMs, timeoutMs }) => {
      const v = document.querySelector(selector);
      if (!v) return { error: 'no video element' };
      const now = () => performance.now();
      const presented = () => new Promise((res) => v.requestVideoFrameCallback(() => res(true)));
      const once = (ev) => new Promise((res) => v.addEventListener(ev, res, { once: true }));
      const race = (promise) => Promise.race([promise, new Promise((res) => setTimeout(() => res(null), timeoutMs))]);
      const out = { timeouts: 0, seekMs: [], stepMs: [], backStepMs: [], playback: null };

      const duration = v.duration;
      // Seek targets stay inside the clip: 3 s from the end for longer clips, half the clip for short
      // ones. They spread pseudo-randomly across (0, hi] so none lands exactly on the start position
      // (seeking to the position the video already sits on is a no-op that never fires "seeked").
      const hi = duration > 3 ? duration - 3 : duration * 0.5;
      for (let i = 0; i < seekCount; i += 1) {
        const target = (((i * 7919) % 97) + 1) / 98 * hi;
        const s = now();
        const p = presented();
        v.currentTime = target;
        await race(once('seeked'));
        const got = await race(p);
        if (got === null) out.timeouts += 1;
        else out.seekMs.push(Math.round(now() - s));
      }

      const step = 1 / fps;
      for (let i = 0; i < stepCount; i += 1) {
        const s = now();
        const p = presented();
        v.currentTime = v.currentTime + step;
        await race(once('seeked'));
        const got = await race(p);
        if (got === null) out.timeouts += 1;
        else out.stepMs.push(Math.round(now() - s));
      }
      for (let i = 0; i < backCount; i += 1) {
        const s = now();
        const p = presented();
        v.currentTime = Math.max(0, v.currentTime - step);
        await race(once('seeked'));
        const got = await race(p);
        if (got === null) out.timeouts += 1;
        else out.backStepMs.push(Math.round(now() - s));
      }

      // Playback for up to playbackMs from a position that leaves that much.
      const playS = Math.min(playbackMs / 1000, duration);
      v.currentTime = Math.max(0, duration - playS);
      await race(once('seeked'));
      let stalls = 0;
      v.addEventListener('waiting', () => { stalls += 1; });
      const q0 = v.getVideoPlaybackQuality();
      const ps = now();
      await v.play();
      await new Promise((r) => setTimeout(r, playS * 1000));
      v.pause();
      const q1 = v.getVideoPlaybackQuality();
      out.playback = {
        wallMs: Math.round(now() - ps),
        framesShown: q1.totalVideoFrames - q0.totalVideoFrames - (q1.droppedVideoFrames - q0.droppedVideoFrames),
        dropped: q1.droppedVideoFrames - q0.droppedVideoFrames,
        stalls,
      };
      return out;
    },
    { selector, fps: opts.fps, seekCount: opts.seekCount, stepCount: opts.stepCount, backCount: opts.backCount, playbackMs: opts.playbackMs, timeoutMs: TIMEOUT_MS },
  );
}

// App mode: the app only calls requestVideoFrameCallback during playback, so catch the first presented
// frame with an init-script hook that runs before the app's scripts. performance.now() there is measured
// from the navigation start, which is the brief's definition of the app-mode first frame. This is the
// script function itself (openAppPage hands it to page.addInitScript), not a wrapper around it.
const firstFrameHook = () => {
  window.__firstFrameAt = null;
  const attach = (video) => {
    if (video.__ffAttached) return;
    video.__ffAttached = true;
    video.requestVideoFrameCallback(() => {
      if (window.__firstFrameAt === null) window.__firstFrameAt = performance.now();
    });
  };
  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      for (const node of m.addedNodes) {
        if (node instanceof HTMLVideoElement) attach(node);
        if (node instanceof HTMLElement && node.querySelectorAll) node.querySelectorAll('video').forEach(attach);
      }
    }
  });
  // document.documentElement can be null when an init script runs (before the document is parsed),
  // so fall back to the Document node, which always exists and catches every mutation via subtree.
  observer.observe(document.documentElement || document, { childList: true, subtree: true });
};

async function main() {
  const launcher = await launchBrowser({ profile: args.profile, headed: Boolean(args.profile) });
  const allFirst = [];
  const allSeek = [];
  const allStep = [];
  const allBack = [];
  let timeouts = 0;
  let playback = null;
  let bytes = 0;
  let requests = 0;

  for (let run = 0; run < runs; run += 1) {
    let page;
    let firstFrameMs = null;
    let fps;
    let selector;
    if (useDirect) {
      const origin = new URL(args.direct).origin;
      page = await launcher.newPage();
      await throttlePage(page, mbps);
      await page.goto(`${origin}/page.html`, { waitUntil: 'domcontentloaded' });
      await fetch(`${origin}/reset`).catch(() => undefined);
      selector = '#v';
      fps = args.fps ?? 60;
      // Request the first-frame callback BEFORE attaching the source, like bench.mjs, so frame 0 is caught.
      // The metadata wait is raced against a timeout and watches for "error": a dead URL must show up as
      // a timeout, never hang the run (design decision 5).
      firstFrameMs = await page.evaluate(async ({ src, timeoutMs }) => {
        const v = document.getElementById('v');
        const t0 = performance.now();
        const first = new Promise((res) => v.requestVideoFrameCallback(() => res(true)));
        const meta = new Promise((res) => {
          v.addEventListener('loadedmetadata', () => res(true), { once: true });
          v.addEventListener('error', () => res(false), { once: true });
        });
        v.src = src;
        const metaOk = await Promise.race([meta, new Promise((res) => setTimeout(() => res(null), timeoutMs))]);
        if (metaOk !== true) return null;
        const got = await Promise.race([first, new Promise((res) => setTimeout(() => res(null), timeoutMs))]);
        return got === null ? null : Math.round(performance.now() - t0);
      }, { src: args.direct, timeoutMs: TIMEOUT_MS });
    } else {
      const opened = await openAppPage({ launcher, app: args.app, job: args.job, mock: args.mock, step: 'annotate', initScript: firstFrameHook, mbps });
      page = opened.page;
      await page.waitForSelector('video[aria-label="Video"]', { timeout: args.profile ? 300000 : 30000 });
      await page.waitForFunction(() => document.querySelector('video')?.readyState >= 2, null, { timeout: args.profile ? 300000 : 30000 });
      selector = 'video[aria-label="Video"]';
      fps = args.fps ?? opened.getFacts()?.fps ?? 60;
      firstFrameMs = await page.waitForFunction(() => window.__firstFrameAt !== null, null, { timeout: TIMEOUT_MS }).then(() => page.evaluate(() => Math.round(window.__firstFrameAt))).catch(() => null);
    }
    if (firstFrameMs !== null) allFirst.push(firstFrameMs);
    else timeouts += 1;

    const result = await measureOperations(page, selector, { fps, seekCount: 12, stepCount: 15, backCount: 10, playbackMs: 10000 });
    if (result.error) {
      console.error(`run ${run}: ${result.error}`);
      timeouts += 1;
    } else {
      allSeek.push(...result.seekMs);
      allStep.push(...result.stepMs);
      allBack.push(...result.backStepMs);
      timeouts += result.timeouts;
      if (result.playback) playback = result.playback;
    }
    await closePage(launcher, page);
    if (useDirect) {
      // The server's counters are reset before each run, so add each run's; give it a moment to finish counting.
      await new Promise((res) => setTimeout(res, 500));
      const stats = await fetch(`${new URL(args.direct).origin}/stats`).then((r) => r.json());
      bytes += stats.bytes;
      requests += stats.requests;
    }
  }

  const line = {
    mode: useDirect ? 'direct' : 'app',
    mbps,
    runs,
    firstFrameMs: p50(allFirst),
    firstFrameMsAll: allFirst,
    firstFrameP50Ms: p50(allFirst),
    firstFrameP95Ms: p95(allFirst),
    seekMs: allSeek,
    seekP50Ms: p50(allSeek),
    seekP95Ms: p95(allSeek),
    stepMs: allStep,
    stepP50Ms: p50(allStep),
    stepP95Ms: p95(allStep),
    backStepMs: allBack,
    backStepP50Ms: p50(allBack),
    backStepP95Ms: p95(allBack),
    playback: playback ?? { framesShown: 0, dropped: 0, stalls: 0, wallMs: 0 },
    timeouts,
  };
  if (useDirect) {
    line.bytes = bytes;
    line.requests = requests;
  }
  console.log(JSON.stringify(line));
  await launcher.close();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});