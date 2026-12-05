// Times the Review step the way design 74 measures it, before and after every stage: the All frames
// view's next / previous / cold-jump operations and the Flagged view's next / previous operations.
// An operation is timed from the click or input until the new frame is SHOWN: its picture has loaded
// (a real picture, not the blank placeholder) and the view's counter or label shows the new frame
// (All frames: no "Loading boxes" skeleton). Everything is measured inside the page with
// performance.now(), a MutationObserver and capture-phase load listeners — never with Playwright
// polling. --mock routes the API (pictures are all the same file; they still count). Prints ONE JSON
// line to stdout; everything else goes to stderr.
//
//   review-timings --app <url> --job <id> [--mbps n] [--mock <video file>]
//
// Every series holds at least 30 samples: when one pass over a page cannot give that many (a short
// video or a short flagged list), further fresh pages are opened until it can, and a pass that yields
// nothing ends the search. The arrays hold numbers only; the percentiles of a series that had a
// timeout are null. Exit 1 when any timeout happened or any series holds fewer than 30 samples.
//
// The --mock run proves the scripts work; it is not a performance number (route-served requests are
// not throttled).

import { parseArgs, failUsage, redact, p50, p95, mockFacts, launchBrowser, openAppPage, closePage } from './common.mjs';

const USAGE = 'review-timings --app <url> --job <id> [--mbps n] [--mock file] [--profile dir]';

const args = parseArgs(
  {
    app: { type: 'string', required: true, help: 'the app address (e.g. http://localhost:5174)' },
    job: { type: 'string', required: true, help: 'job id' },
    mbps: { type: 'number', default: 0, help: 'download throttle in Mbit/s; 0 = none' },
    mock: { type: 'string', help: 'mock a video file instead of a real backend' },
    profile: { type: 'string', help: 'persistent headed Chrome profile dir (owner signs in once)' },
  },
  USAGE,
);
if (args.mock) mockFacts(args.mock, USAGE);

const TIMEOUT_MS = 15000;
const MIN_SAMPLES = 30; // the samples every series must hold: all next, all prev, all jump, flagged next and prev
const JUMPS = 30; // cold jumps in the All frames view

// The in-page measurement, injected once per page. It is a function expression evaluated in the page,
// so it must not close over anything from Node except its arguments.
const IN_PAGE = `
window.__rt = (() => {
  const BLANK_PREFIX = 'data:';
  const now = () => performance.now();

  // The frame number a picture's data-source carries (previews/NNNNNN.jpg), or null.
  const frameOf = (img) => {
    const m = /previews\\/(\\d{6})/.exec(decodeURIComponent(img?.dataset?.source ?? ''));
    return m ? Number(m[1]) : null;
  };
  // A real, loaded picture: not the blank placeholder, complete, and decoded.
  const ready = (img) => Boolean(img && img.complete && img.naturalWidth > 0 && !img.src.startsWith(BLANK_PREFIX));

  // The conditions, per view. All frames: the picture of the new frame, the counter shows it, and the
  // box list is that frame's (no "Loading boxes" skeleton). Flagged: the picture of the new frame and
  // the active thumbnail labelled with it.
  const conditions = {
    all: (n) => {
      const img = document.querySelector('img.review-preview');
      if (!ready(img) || frameOf(img) !== n) return false;
      const counter = document.querySelector('.review-frame-counter');
      if (!counter || parseInt(counter.textContent, 10) !== n + 1) return false;
      return !document.querySelector('[aria-label="Loading boxes"]');
    },
    flagged: (n) => {
      const img = document.querySelector('img.issue-preview');
      if (!ready(img) || frameOf(img) !== n) return false;
      const active = document.querySelector('.issue-thumb.active');
      const label = active?.getAttribute('aria-label') ?? '';
      return label === 'Frame ' + n || label.startsWith('Frame ' + n + ',');
    },
  };

  // One operation: watch until the condition holds, then trigger, then time until it does. The
  // condition takes the expected frame number (0-based). A timeout resolves null (counted by the
  // caller), never a normal sample.
  const measure = (trigger, condition, timeoutMs, n) =>
    new Promise((resolve) => {
      let settled = false;
      const t0 = now();
      const finish = (ms) => {
        if (settled) return;
        settled = true;
        mo.disconnect();
        document.removeEventListener('load', onLoad, true);
        clearTimeout(timer);
        resolve(ms);
      };
      const check = () => {
        if (!settled && condition(n)) finish(Math.round(now() - t0));
      };
      const mo = new MutationObserver(check);
      mo.observe(document.body, { childList: true, subtree: true, attributes: true });
      const onLoad = () => check();
      document.addEventListener('load', onLoad, true);
      const timer = setTimeout(() => finish(null), timeoutMs);
      trigger();
    });

  const button = (name) => document.querySelector('button[aria-label="' + name + '"]');
  const click = (el) => () => el.click();

  // The All frames view: the frame the counter shows (0-based), or null.
  const currentFrame = () => {
    const counter = document.querySelector('.review-frame-counter');
    const n = counter ? parseInt(counter.textContent, 10) : NaN;
    return Number.isFinite(n) ? n - 1 : null;
  };
  // The Flagged view: the frame numbers of the strip, in list order.
  const stripFrames = () =>
    Array.from(document.querySelectorAll('.issue-thumb')).map((t) => {
      const m = /^Frame (\\d+)/.exec(t.getAttribute('aria-label') ?? '');
      return m ? Number(m[1]) : null;
    });

  // A run of count operations in one direction, each timed until the new frame is shown.
  const sweep = async (view, direction, count, timeoutMs) => {
    const out = [];
    for (let i = 0; i < count; i += 1) {
      let expected;
      let trigger;
      if (view === 'all') {
        const cur = currentFrame();
        if (cur === null) return { error: 'no .review-frame-counter' };
        expected = direction > 0 ? Math.min(cur + 1, total() - 1) : Math.max(0, cur - 1);
        trigger = click(button(direction > 0 ? 'Next frame' : 'Previous frame'));
      } else {
        const order = stripFrames();
        const cur = order.findIndex((f) => f === currentFlagged());
        if (cur < 0) return { error: 'no active .issue-thumb' };
        const next = order[cur + direction];
        if (next === undefined) return { error: 'flagged list ended' };
        expected = next;
        trigger = click(button(direction > 0 ? 'Next flagged frame' : 'Previous flagged frame'));
      }
      const ms = await measure(trigger, conditions[view], timeoutMs, expected);
      out.push(ms);
    }
    return out;
  };

  // The All frames view's frame count: the counter reads "{frame+1} / {total}", so the total is the
  // number after the slash (splitting avoids any regex-escaping ambiguity inside the template string).
  const total = () => {
    const counter = document.querySelector('.review-frame-counter');
    if (!counter) return 0;
    const parts = counter.textContent.split('/');
    const n = parts.length > 1 ? parseInt(parts[1], 10) : NaN;
    return Number.isFinite(n) ? n : 0;
  };
  // The Flagged view: the frame the active thumbnail is labelled with.
  const currentFlagged = () => {
    const active = document.querySelector('.issue-thumb.active');
    const m = active ? /^Frame (\\d+)/.exec(active.getAttribute('aria-label') ?? '') : null;
    return m ? Number(m[1]) : null;
  };

  // The cold jumps: set the "Go to frame number" input (1-based) through its native value setter so
  // React sees the change, then time until the new frame is shown. If the value already equals the
  // current one, move away first (a same-value input fires no change). Each jump page is fresh, so
  // every target frame is cold.
  const jump = async (target, timeoutMs) => {
    const input = document.querySelector('input[aria-label="Go to frame number"]');
    if (!input) return null;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    const setValue = (v) => {
      setter.call(input, String(v));
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    if (Number(input.value) === target + 1) setValue(target + 2 <= total() ? target + 2 : target);
    return measure(() => setValue(target + 1), conditions.all, timeoutMs, target);
  };

  return { sweep, jump, total };
})();
`;

async function main() {
  const launcher = await launchBrowser({ profile: args.profile, headed: Boolean(args.profile), usage: USAGE });
  if (args.mock) console.error('note: --mock routes the API in the page, so these are not performance numbers');
  const wait = args.profile ? 300000 : 30000;
  // One entry per series: the samples (numbers only) and how many operations timed out.
  const series = {
    allNext: { values: [], timeouts: 0 },
    allPrev: { values: [], timeouts: 0 },
    allJump: { values: [], timeouts: 0 },
    flaggedNext: { values: [], timeouts: 0 },
    flaggedPrev: { values: [], timeouts: 0 },
  };
  let failure = null;

  // Opens fresh pages until every series in `keys` holds MIN_SAMPLES samples. A pass that yields none —
  // or none new — ends the search, so a short video or a short flagged list cannot loop for ever.
  const fill = async (keys, pass) => {
    for (let attempt = 1; attempt <= 50; attempt += 1) {
      const before = keys.reduce((sum, key) => sum + series[key].values.length, 0);
      const added = await pass();
      const after = keys.reduce((sum, key) => sum + series[key].values.length, 0);
      if (added === 0 || after === before) return;
      if (keys.every((key) => series[key].values.length >= MIN_SAMPLES)) return;
    }
  };

  // One pass over a view: open a fresh page, wait for its frame, then run the operations. Returns the
  // number of samples the pass added.
  const pass = async ({ step, search, selector, ready, run }) => {
    const opened = await openAppPage({ launcher, app: args.app, job: args.job, mock: args.mock, step, search, viewport: { width: 1800, height: 1150 }, mbps: args.mbps, usage: USAGE });
    const page = opened.page;
    try {
      await page.waitForSelector(selector, { timeout: wait });
      await ready(page);
      await page.evaluate(IN_PAGE);
      return await run(page);
    } catch (error) {
      failure = redact(error?.message ?? String(error));
      return 0;
    } finally {
      await closePage(launcher, page).catch(() => undefined);
    }
  };

  // A sweep of `count` operations in one direction; the nulls are the timeouts and never become samples.
  const sweep = async (page, view, direction, count) => {
    const out = await page.evaluate(({ view, direction, count, timeoutMs }) => window.__rt.sweep(view, direction, count, timeoutMs), { view, direction, count, timeoutMs: TIMEOUT_MS });
    if (out.error) {
      console.error(redact(`${view} ${direction > 0 ? 'next' : 'prev'}: ${out.error}`));
      return []; // the whole sweep could not run: the caller counts every operation of it as a timeout
    }
    return out.filter((ms) => typeof ms === 'number');
  };

  const allSweep = (page, direction, count) => sweep(page, 'all', direction, count);
  const flaggedSweep = (page, direction, count) => sweep(page, 'flagged', direction, count);

  // -- All frames: next and previous on one page (the previous sweep starts where the next one ends) --------
  await fill(['allNext', 'allPrev'], async () => {
    const added = await pass({
      step: 'review',
      search: 'filter=all',
      selector: '.review-frame-counter',
      ready: (page) => page.waitForFunction(() => document.querySelector('img.review-preview')?.getAttribute('data-source') !== null, null, { timeout: wait }),
      run: async (page) => {
        const total = await page.evaluate(() => window.__rt.total());
        if (!total) {
          failure = failure ?? 'all frames: the counter shows no total';
          return 0;
        }
        const count = Math.min(MIN_SAMPLES, Math.max(0, total - 1));
        console.error(`all frames: ${total} frames, ${count} next + ${count} previous operations`);
        const next = await allSweep(page, 1, count);
        series.allNext.values.push(...next);
        series.allNext.timeouts += count - next.length;
        const prev = await allSweep(page, -1, count);
        series.allPrev.values.push(...prev);
        series.allPrev.timeouts += count - prev.length;
        return next.length + prev.length;
      },
    });
    return added;
  });

  // -- All frames, cold jumps (a fresh page so no frame is cached) -------------------------------------------------
  await fill(['allJump'], async () => {
    const added = await pass({
      step: 'review',
      search: 'filter=all',
      selector: 'input[aria-label="Go to frame number"]',
      ready: async () => undefined,
      run: async (page) => {
        const total = await page.evaluate(() => window.__rt.total());
        const targets = [];
        // Distinct frames only: a frame jumped to twice on one page is cached. A short video gets more fresh pages.
        const jumps = Math.max(1, Math.min(JUMPS, total - 1));
        for (let i = 0; i < jumps; i += 1) targets.push(total > 1 ? Math.round(((i + 0.5) * (total - 1)) / jumps) : 0);
        console.error(`all frames: ${targets.length} cold jumps to frames ${targets.join(', ')}`);
        const samples = [];
        for (const target of targets) {
          const ms = await page.evaluate(({ target, timeoutMs }) => window.__rt.jump(target, timeoutMs), { target, timeoutMs: TIMEOUT_MS });
          if (typeof ms === 'number') samples.push(ms);
          else series.allJump.timeouts += 1;
        }
        series.allJump.values.push(...samples);
        return samples.length;
      },
    });
    return added;
  });

  // -- Flagged: next and previous on one page, for the same reason ----------------------------------------------
  await fill(['flaggedNext', 'flaggedPrev'], async () => {
    const added = await pass({
      step: 'review',
      search: 'filter=flagged',
      selector: '.issue-thumb.active',
      ready: (page) => page.waitForFunction(() => document.querySelector('img.issue-preview')?.getAttribute('data-source') !== null, null, { timeout: wait }),
      run: async (page) => {
        const listLength = await page.evaluate(() => document.querySelectorAll('.issue-thumb').length);
        if (!listLength) {
          failure = failure ?? 'flagged: the strip lists no frames';
          return 0;
        }
        const count = Math.min(MIN_SAMPLES, Math.max(0, listLength - 1));
        console.error(`flagged: ${listLength} frames, ${count} next + ${count} previous operations`);
        const next = await flaggedSweep(page, 1, count);
        series.flaggedNext.values.push(...next);
        series.flaggedNext.timeouts += count - next.length;
        const prev = await flaggedSweep(page, -1, count);
        series.flaggedPrev.values.push(...prev);
        series.flaggedPrev.timeouts += count - prev.length;
        return next.length + prev.length;
      },
    });
    return added;
  });

  await launcher.close();

  const timeouts = Object.values(series).reduce((sum, s) => sum + s.timeouts, 0);
  // A series that had a timeout gets null percentiles: a dropped slow sample must not lower them.
  const median = (s) => (s.timeouts > 0 ? null : p50(s.values));
  const spread = (s) => (s.timeouts > 0 ? null : p95(s.values));
  const result = {
    mock: Boolean(args.mock),
    mbps: args.mbps ?? 0,
    all: {
      nextMs: series.allNext.values,
      nextP50Ms: median(series.allNext),
      nextP95Ms: spread(series.allNext),
      prevMs: series.allPrev.values,
      prevP50Ms: median(series.allPrev),
      prevP95Ms: spread(series.allPrev),
      jumpMs: series.allJump.values,
      jumpP50Ms: median(series.allJump),
      jumpP95Ms: spread(series.allJump),
    },
    flagged: {
      nextMs: series.flaggedNext.values,
      nextP50Ms: median(series.flaggedNext),
      nextP95Ms: spread(series.flaggedNext),
      prevMs: series.flaggedPrev.values,
      prevP50Ms: median(series.flaggedPrev),
      prevP95Ms: spread(series.flaggedPrev),
    },
    timeouts,
  };
  if (failure) result.error = failure;
  console.log(JSON.stringify(result));
  const short = Object.values(series).filter((s) => s.values.length < MIN_SAMPLES).length;
  process.exit(timeouts > 0 || short > 0 || failure ? 1 : 0);
}

main().catch((error) => {
  console.log(JSON.stringify({ mock: Boolean(args.mock), error: redact(error?.message ?? String(error)) }));
  process.exit(1);
});