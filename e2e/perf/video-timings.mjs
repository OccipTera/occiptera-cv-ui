// Times the Annotate player: first frame, seeks, single-frame steps, back steps and playback, the same
// way before and after every stage of design 74. Two modes:
//   --direct <video url>   a blob storage SAS URL, or a rangeserver like bench/rangeserver.py. A
//                          rangeserver is recognised by its /stats (a JSON body with numeric bytes and
//                          requests); for a storage URL the origin's own /page.html, /reset and /stats
//                          are never touched: the page is local and the bytes are counted with CDP.
//   --app <url> --job <id>  open the app's Annotate page and drive its video[aria-label="Video"].
// --mbps throttles the network (CDP, 20 ms latency; 0 = none). --first-runs <n> fresh browser contexts
// for the first-frame loop, --runs <n> fresh browser contexts for the seek/step/back/playback loop.
// --fps overrides the step size (default: the workspace fps in app mode, 60 in direct).
// Prints ONE JSON line to stdout; everything else goes to stderr. Every URL is printed without its
// query string, so a storage SAS token never reaches stdout, stderr or an error message.

import { parseArgs, failUsage, redact, p50, p95, throttlePage, launchBrowser, openAppPage, closePage, mockFacts } from './common.mjs';

const USAGE = 'video-timings --direct <video url> | --app <url> --job <id> [--mbps n] [--runs n] [--first-runs n] [--fps n] [--mock file] [--profile dir]';

const args = parseArgs(
  {
    direct: { type: 'string', help: 'video url: a rangeserver path (http://127.0.0.1:8765/v/clip.webm) or a storage SAS URL' },
    app: { type: 'string', help: 'the app address (e.g. http://localhost:5174)' },
    job: { type: 'string', help: 'job id (with --app)' },
    mbps: { type: 'number', default: 0, help: 'download throttle in Mbit/s; 0 = none' },
    runs: { type: 'number', default: 3, help: 'fresh browser contexts for the seek/step/back/playback loop' },
    'first-runs': { type: 'number', default: 30, help: 'fresh browser contexts for the first-frame loop' },
    fps: { type: 'number', help: 'override the step size (1/fps seconds)' },
    mock: { type: 'string', help: 'mock a video file instead of a real backend' },
    profile: { type: 'string', help: 'persistent headed Chrome profile dir (owner signs in once)' },
  },
  USAGE,
);

const useDirect = Boolean(args.direct);
if (useDirect && (args.app || args.job)) failUsage('video-timings: --direct cannot be combined with --app/--job', USAGE);
if (!useDirect && !(args.app && args.job)) failUsage('video-timings needs --direct <video url> or --app <url> --job <id>', USAGE);
if (!Number.isInteger(args.runs) || args.runs < 1) failUsage('--runs must be an integer >= 1', USAGE);
if (!Number.isInteger(args['first-runs']) || args['first-runs'] < 1) failUsage('--first-runs must be an integer >= 1', USAGE);
if (args.mock) mockFacts(args.mock, USAGE);

const runs = args.runs;
const firstRuns = args['first-runs'];
const mbps = args.mbps ?? 0;
const TIMEOUT_MS = 20000;

// The bare page a storage URL is played in: the same element the rangeserver serves, so the two modes
// measure the same thing.
const BARE_PAGE = "<!doctype html><meta charset=utf-8><body style='margin:0;background:#000'><video id=v muted playsinline preload=metadata style='width:960px'></video>";

// A --direct URL must be http(s); the raw argument is never echoed (it may carry a SAS token).
let direct = null;
if (useDirect) {
  try {
    direct = new URL(args.direct);
  } catch {
    failUsage('--direct is not a valid URL', USAGE);
  }
  if (direct.protocol !== 'http:' && direct.protocol !== 'https:') failUsage('--direct must be an http(s) URL', USAGE);
}

// A rangeserver serves /stats as JSON with numeric bytes and requests; anything else (a 404, an HTML
// error page, a connection refused) means the origin is not one, and its own routes are left alone.
async function isRangeServer(origin) {
  try {
    const response = await fetch(`${origin}/stats`);
    if (!response.ok) return false;
    const body = await response.json();
    return typeof body?.bytes === 'number' && typeof body?.requests === 'number';
  } catch {
    return false;
  }
}

// Seeks, steps, back steps and playback, driven on the page's video element. Returns the raw samples and
// a timeout count per series; a timed-out operation is counted, never recorded as a normal sample.
async function measureOperations(page, selector, opts) {
  return page.evaluate(
    async ({ selector, fps, seekCount, stepCount, backCount, playbackMs, timeoutMs }) => {
      const v = document.querySelector(selector);
      if (!v) return { error: 'no video element' };
      const now = () => performance.now();
      const presented = () => new Promise((res) => v.requestVideoFrameCallback(() => res(true)));
      const once = (ev) => new Promise((res) => v.addEventListener(ev, res, { once: true }));
      const race = (promise) => Promise.race([promise, new Promise((res) => setTimeout(() => res(null), timeoutMs))]);
      const out = { seekTimeouts: 0, stepTimeouts: 0, backTimeouts: 0, playbackTimeouts: 0, seekMs: [], stepMs: [], backStepMs: [], playbackRuns: [] };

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
        if (got === null) out.seekTimeouts += 1;
        else out.seekMs.push(Math.round(now() - s));
      }

      const step = 1 / fps;
      for (let i = 0; i < stepCount; i += 1) {
        const s = now();
        const p = presented();
        v.currentTime = v.currentTime + step;
        await race(once('seeked'));
        const got = await race(p);
        if (got === null) out.stepTimeouts += 1;
        else out.stepMs.push(Math.round(now() - s));
      }
      for (let i = 0; i < backCount; i += 1) {
        const s = now();
        const p = presented();
        v.currentTime = Math.max(0, v.currentTime - step);
        await race(once('seeked'));
        const got = await race(p);
        if (got === null) out.backTimeouts += 1;
        else out.backStepMs.push(Math.round(now() - s));
      }

      // Playback for up to playbackMs, starting a third of the way in (or at the start when the clip is
      // too short for that). Waiting for a "seeked" that never comes — the video already sits on the
      // start position — would burn the whole timeout, so it is only waited for when it can happen.
      const playS = Math.min(playbackMs / 1000, duration);
      const start = Math.max(0, Math.min(duration / 3, duration - playS));
      if (Math.abs(v.currentTime - start) > 1e-6) {
        const moved = once('seeked');
        v.currentTime = start;
        if ((await race(moved)) === null) out.playbackTimeouts += 1;
      }
      let stalls = 0;
      const q0 = v.getVideoPlaybackQuality();
      const ps = now();
      // A "waiting" during the first second is the start-up stall every player has, not a mid-run one.
      const onWaiting = () => { if (now() - ps >= 1000) stalls += 1; };
      v.addEventListener('waiting', onWaiting);
      let played = false;
      try {
        await v.play();
        played = true;
      } catch {
        out.playbackTimeouts += 1; // a rejected play() is a timeout, not a crash
      }
      if (played) {
        await new Promise((r) => setTimeout(r, playS * 1000));
        v.pause();
        const q1 = v.getVideoPlaybackQuality();
        out.playbackRuns.push({
          wallMs: Math.round(now() - ps),
          framesShown: q1.totalVideoFrames - q0.totalVideoFrames - (q1.droppedVideoFrames - q0.droppedVideoFrames),
          dropped: q1.droppedVideoFrames - q0.droppedVideoFrames,
          stalls,
        });
      }
      v.removeEventListener('waiting', onWaiting);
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

// Waits for a video's metadata, watching for "error": a dead URL shows up as a failure, never as a hang.
const waitForMetadata = (page, src) =>
  page.evaluate(async ({ src, timeoutMs }) => {
    const v = document.getElementById('v');
    const meta = new Promise((res) => {
      v.addEventListener('loadedmetadata', () => res(true), { once: true });
      v.addEventListener('error', () => res(false), { once: true });
    });
    v.src = src;
    const ok = await Promise.race([meta, new Promise((res) => setTimeout(() => res(null), timeoutMs))]);
    if (ok !== true) throw new Error('the video did not load');
    return v.duration;
  }, { src, timeoutMs: TIMEOUT_MS });

// The first frame of a direct-mode page: request the frame callback BEFORE attaching the source, like
// bench.mjs, so frame 0 is caught.
const firstFrameDirect = async (page, src) =>
  page.evaluate(async ({ src, timeoutMs }) => {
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
  }, { src, timeoutMs: TIMEOUT_MS });

// Counts the bytes and requests of one video URL through a CDP session, for the mode where the origin is
// not a rangeserver and has no /stats to read. Redirects reuse the requestId, so following them by id
// neither double-counts a hop nor loses the bytes; requests still in flight when the run ends are
// counted as their data arrives. Attach it BEFORE the page loads the video, or the first request is
// missed. The sum is dataLength: for a media request Chrome reports encodedDataLength separately (often
// in a later event of its own), so adding both counts the same bytes twice. A video is not compressed
// in transfer, so dataLength is the number of body bytes (headers are not counted).
async function countThroughCdp(page, videoUrl) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  const ids = new Set();
  let bytes = 0;
  const onRequest = (event) => {
    if (event.request?.url === videoUrl) ids.add(event.requestId);
  };
  const onData = (event) => {
    if (ids.has(event.requestId)) bytes += event.dataLength;
  };
  cdp.on('Network.requestWillBeSent', onRequest);
  cdp.on('Network.dataReceived', onData);
  return { bytes: () => bytes, requests: () => ids.size };
}

// A persistent profile keeps one context for the whole run, so a run cannot be fresh: clear Chrome's
// cache instead, which is the closest equivalent (the README says so).
async function clearBrowserCache(page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.clearBrowserCache');
  await cdp.detach();
}

async function main() {
  const launcher = await launchBrowser({ profile: args.profile, headed: Boolean(args.profile), usage: USAGE });
  if (args.mock) console.error('note: --mock routes the API in the page, so these are not performance numbers');

  // Which kind of origin --direct points at: a rangeserver (it has /stats) or anything else.
  let byteMode = null;
  if (useDirect) byteMode = (await isRangeServer(direct.origin)) ? 'stats' : 'cdp';

  // The page of one run: the rangeserver's own page, a bare local page, or the app's Annotate step.
  const openPage = async () => {
    if (!useDirect) {
      const opened = await openAppPage({ launcher, app: args.app, job: args.job, mock: args.mock, step: 'annotate', initScript: firstFrameHook, mbps, usage: USAGE });
      await opened.page.waitForSelector('video[aria-label="Video"]', { timeout: args.profile ? 300000 : 30000 });
      await opened.page.waitForFunction(() => document.querySelector('video')?.readyState >= 2, null, { timeout: args.profile ? 300000 : 30000 });
      return opened;
    }
    const page = await launcher.newPage();
    await throttlePage(page, mbps);
    if (byteMode === 'stats') await page.goto(`${direct.origin}/page.html`, { waitUntil: 'domcontentloaded' });
    else await page.setContent(BARE_PAGE);
    return { page, getFacts: () => null };
  };

  const allFirst = [];
  const allSeek = [];
  const allStep = [];
  const allBack = [];
  const playbackRuns = [];
  const timeouts = { first: 0, seek: 0, step: 0, back: 0, playback: 0 };
  let bytes = 0;
  let requests = 0;
  let failure = null;

  // -- first frame: its own loop, every run in a fresh context ------------------------------------------
  for (let i = 0; i < firstRuns; i += 1) {
    let page;
    let firstFrameMs = null;
    try {
      const opened = await openPage();
      page = opened.page;
      if (args.profile) await clearBrowserCache(page);
      if (useDirect) firstFrameMs = await firstFrameDirect(page, args.direct);
      else {
        firstFrameMs = await page
          .waitForFunction(() => window.__firstFrameAt !== null, null, { timeout: TIMEOUT_MS })
          .then(() => page.evaluate(() => Math.round(window.__firstFrameAt)))
          .catch(() => null);
      }
    } catch (error) {
      failure = redact(error?.message ?? String(error));
    }
    if (page) await closePage(launcher, page).catch(() => undefined);
    if (firstFrameMs === null) {
      timeouts.first += 1;
      // A dead or unloadable URL fails every run: stop after the first one instead of timing out 30 times.
      failure = failure ?? (useDirect ? `the video did not load or present a frame: ${redact(args.direct ?? '')}` : 'the video did not present a first frame');
      break;
    }
    allFirst.push(firstFrameMs);
  }

  // -- seeks, steps, back steps and playback: --runs fresh contexts ---------------------------------------
  for (let run = 0; run < runs && !failure; run += 1) {
    let page;
    let counter = null;
    try {
      const opened = await openPage();
      page = opened.page;
      const selector = useDirect ? '#v' : 'video[aria-label="Video"]';
      const fps = useDirect ? (args.fps ?? 60) : (args.fps ?? opened.getFacts()?.fps ?? 60);
      // The operation loop has its own page, so its video has to be loaded here too — after the byte
      // counter is listening, or the first request is never seen.
      if (useDirect && byteMode === 'cdp') counter = await countThroughCdp(page, args.direct);
      if (useDirect && byteMode === 'stats') await fetch(`${direct.origin}/reset`).catch(() => undefined);
      if (useDirect) await waitForMetadata(page, args.direct);
      const result = await measureOperations(page, selector, { fps, seekCount: 12, stepCount: 15, backCount: 10, playbackMs: 10000 });
      if (result.error) {
        failure = redact(`run ${run}: ${result.error}`);
      } else {
        allSeek.push(...result.seekMs);
        allStep.push(...result.stepMs);
        allBack.push(...result.backStepMs);
        playbackRuns.push(...result.playbackRuns);
        timeouts.seek += result.seekTimeouts;
        timeouts.step += result.stepTimeouts;
        timeouts.back += result.backTimeouts;
        timeouts.playback += result.playbackTimeouts;
      }
      if (counter) {
        // Let the requests that were still in flight finish counting before reading the totals.
        await new Promise((res) => setTimeout(res, 500));
        bytes += counter.bytes();
        requests += counter.requests();
      }
    } catch (error) {
      failure = redact(error?.message ?? String(error));
    } finally {
      if (page) await closePage(launcher, page).catch(() => undefined);
      if (useDirect && byteMode === 'stats') {
        // The server's counters are reset before each run, so add each run's; give it a moment to finish.
        await new Promise((res) => setTimeout(res, 500));
        const stats = await fetch(`${direct.origin}/stats`).then((r) => r.json()).catch(() => null);
        if (stats) {
          bytes += stats.bytes;
          requests += stats.requests;
        }
      }
    }
  }

  await launcher.close();

  const totalTimeouts = timeouts.first + timeouts.seek + timeouts.step + timeouts.back + timeouts.playback;
  // A series that had a timeout gets null percentiles: a dropped slow sample must not lower them.
  const median = (values, timedOut) => (timedOut ? null : p50(values));
  const line = {
    mode: useDirect ? 'direct' : 'app',
    mock: Boolean(args.mock),
    mbps,
    runs,
    firstRuns,
    firstFrameMs: median(allFirst, timeouts.first > 0),
    firstFrameMsAll: allFirst,
    firstFrameP50Ms: median(allFirst, timeouts.first > 0),
    firstFrameP95Ms: timeouts.first > 0 ? null : p95(allFirst),
    seekMs: allSeek,
    seekP50Ms: median(allSeek, timeouts.seek > 0),
    seekP95Ms: timeouts.seek > 0 ? null : p95(allSeek),
    stepMs: allStep,
    stepP50Ms: median(allStep, timeouts.step > 0),
    stepP95Ms: timeouts.step > 0 ? null : p95(allStep),
    backStepMs: allBack,
    backStepP50Ms: median(allBack, timeouts.back > 0),
    backStepP95Ms: timeouts.back > 0 ? null : p95(allBack),
    playbackRuns,
    playback: playbackRuns.length
      ? playbackRuns.reduce((sum, run) => ({
        framesShown: sum.framesShown + run.framesShown,
        dropped: sum.dropped + run.dropped,
        stalls: sum.stalls + run.stalls,
        wallMs: sum.wallMs + run.wallMs,
      }), { framesShown: 0, dropped: 0, stalls: 0, wallMs: 0 })
      : null,
    timeouts: totalTimeouts,
  };
  if (useDirect) {
    line.byteSource = byteMode;
    line.bytes = bytes;
    line.requests = requests;
    // No request seen means the counting failed, not that the video cost nothing.
    if (requests === 0) failure ??= 'direct mode counted 0 requests, so these results cannot be trusted';
  }
  if (failure) line.error = failure;
  console.log(JSON.stringify(line));
  const bad = Boolean(failure) || totalTimeouts > 0 || allFirst.length === 0 || allSeek.length === 0 || allStep.length === 0 || allBack.length === 0 || line.playback === null;
  process.exit(bad ? 1 : 0);
}

main().catch((error) => {
  console.log(JSON.stringify({ mode: useDirect ? 'direct' : 'app', mock: Boolean(args.mock), error: redact(error?.message ?? String(error)) }));
  process.exit(1);
});