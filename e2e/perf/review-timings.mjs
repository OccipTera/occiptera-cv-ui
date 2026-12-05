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
// The --mock run proves the scripts work; it is not a performance number (route-served requests are
// not throttled).

import { parseArgs, p50, p95, launchBrowser, openAppPage, closePage } from './common.mjs';

const args = parseArgs(
  {
    app: { type: 'string', required: true, help: 'the app address (e.g. http://localhost:5174)' },
    job: { type: 'string', required: true, help: 'job id' },
    mbps: { type: 'number', default: 0, help: 'download throttle in Mbit/s; 0 = none' },
    mock: { type: 'string', help: 'mock a video file instead of a real backend' },
    profile: { type: 'string', help: 'persistent headed Chrome profile dir (owner signs in once)' },
  },
  'review-timings --app <url> --job <id> [--mbps n] [--mock file] [--profile dir]',
);

const TIMEOUT_MS = 15000;
const OPS = 30; // next and previous operations per view; fewer when the video or list is shorter
const JUMPS = 10; // cold jumps in the All frames view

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
  const launcher = await launchBrowser({ profile: args.profile, headed: Boolean(args.profile) });
  const timeouts = { all: 0, flagged: 0 };
  const result = {
    mbps: args.mbps ?? 0,
    all: { nextMs: [], nextP50Ms: null, nextP95Ms: null, prevMs: [], prevP50Ms: null, prevP95Ms: null, jumpMs: [], jumpP50Ms: null, jumpP95Ms: null },
    flagged: { nextMs: [], nextP50Ms: null, nextP95Ms: null, prevMs: [], prevP50Ms: null, prevP95Ms: null },
    timeouts: 0,
  };

  // -- All frames --------------------------------------------------------------------------------
  {
    const opened = await openAppPage({ launcher, app: args.app, job: args.job, mock: args.mock, step: 'review', search: 'filter=all', viewport: { width: 1800, height: 1150 }, mbps: args.mbps });
    const page = opened.page;
    await page.waitForSelector('.review-frame-counter', { timeout: args.profile ? 300000 : 30000 });
    await page.waitForFunction(() => document.querySelector('img.review-preview')?.getAttribute('data-source') !== null, null, { timeout: args.profile ? 300000 : 30000 });
    await page.evaluate(IN_PAGE);
    const total = await page.evaluate(() => window.__rt.total());
    if (!total) { console.error('all frames: the counter shows no total'); await closePage(launcher, page); }
    else {
    const nextCount = Math.min(OPS, Math.max(0, total - 1));
    const prevCount = nextCount;
    console.error(`all frames: ${total} frames, ${nextCount} next + ${prevCount} previous operations`);

    const next = await page.evaluate(({ count, timeoutMs }) => window.__rt.sweep('all', 1, count, timeoutMs), { count: nextCount, timeoutMs: TIMEOUT_MS });
    if (next.error) { console.error(`all next: ${next.error}`); timeouts.all += nextCount; } else { result.all.nextMs = next; timeouts.all += next.filter((x) => x === null).length; }
    const prev = await page.evaluate(({ count, timeoutMs }) => window.__rt.sweep('all', -1, count, timeoutMs), { count: prevCount, timeoutMs: TIMEOUT_MS });
    if (prev.error) { console.error(`all prev: ${prev.error}`); timeouts.all += prevCount; } else { result.all.prevMs = prev; timeouts.all += prev.filter((x) => x === null).length; }
    await closePage(launcher, page);
    }
  }

  // -- All frames, cold jumps (a fresh page so no frame is cached) ---------------------------------------
  {
    const opened = await openAppPage({ launcher, app: args.app, job: args.job, mock: args.mock, step: 'review', search: 'filter=all', viewport: { width: 1800, height: 1150 }, mbps: args.mbps });
    const page = opened.page;
    await page.waitForSelector('input[aria-label="Go to frame number"]', { timeout: args.profile ? 300000 : 30000 });
    await page.evaluate(IN_PAGE);
    const total = await page.evaluate(() => window.__rt.total());
    const targets = [];
    for (let i = 0; i < JUMPS; i += 1) targets.push(total > 1 ? Math.round(((i + 0.5) * (total - 1)) / JUMPS) : 0);
    console.error(`all frames: ${JUMPS} cold jumps to frames ${targets.join(', ')}`);
    const jumps = [];
    for (const target of targets) {
      const ms = await page.evaluate(({ target, timeoutMs }) => window.__rt.jump(target, timeoutMs), { target, timeoutMs: TIMEOUT_MS });
      if (ms === null || ms === undefined) timeouts.all += 1;
      else jumps.push(ms);
    }
    result.all.jumpMs = jumps;
    await closePage(launcher, page);
  }

  // -- Flagged ----------------------------------------------------------------------------------------
  {
    const opened = await openAppPage({ launcher, app: args.app, job: args.job, mock: args.mock, step: 'review', search: 'filter=flagged', viewport: { width: 1800, height: 1150 }, mbps: args.mbps });
    const page = opened.page;
    await page.waitForSelector('.issue-thumb.active', { timeout: args.profile ? 300000 : 30000 });
    await page.waitForFunction(() => document.querySelector('img.issue-preview')?.getAttribute('data-source') !== null, null, { timeout: args.profile ? 300000 : 30000 });
    await page.evaluate(IN_PAGE);
    const listLength = await page.evaluate(() => document.querySelectorAll('.issue-thumb').length);
    if (!listLength) { console.error('flagged: the strip lists no frames'); await closePage(launcher, page); }
    else {
    const count = Math.min(OPS, Math.max(0, listLength - 1));
    console.error(`flagged: ${listLength} frames, ${count} next + ${count} previous operations`);

    const next = await page.evaluate(({ count, timeoutMs }) => window.__rt.sweep('flagged', 1, count, timeoutMs), { count, timeoutMs: TIMEOUT_MS });
    if (next.error) { console.error(`flagged next: ${next.error}`); timeouts.flagged += count; } else { result.flagged.nextMs = next; timeouts.flagged += next.filter((x) => x === null).length; }
    const prev = await page.evaluate(({ count, timeoutMs }) => window.__rt.sweep('flagged', -1, count, timeoutMs), { count, timeoutMs: TIMEOUT_MS });
    if (prev.error) { console.error(`flagged prev: ${prev.error}`); timeouts.flagged += count; } else { result.flagged.prevMs = prev; timeouts.flagged += prev.filter((x) => x === null).length; }
    await closePage(launcher, page);
    }
  }

  await launcher.close();

  result.all.nextP50Ms = p50(result.all.nextMs);
  result.all.nextP95Ms = p95(result.all.nextMs);
  result.all.prevP50Ms = p50(result.all.prevMs);
  result.all.prevP95Ms = p95(result.all.prevMs);
  result.all.jumpP50Ms = p50(result.all.jumpMs);
  result.all.jumpP95Ms = p95(result.all.jumpMs);
  result.flagged.nextP50Ms = p50(result.flagged.nextMs);
  result.flagged.nextP95Ms = p95(result.flagged.nextMs);
  result.flagged.prevP50Ms = p50(result.flagged.prevMs);
  result.flagged.prevP95Ms = p95(result.flagged.prevMs);
  result.timeouts = timeouts.all + timeouts.flagged;
  console.log(JSON.stringify(result));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});