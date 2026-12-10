// Shared helpers for the e2e/perf timing and frame-accuracy scripts: argument parsing, percentiles,
// CDP network throttling, browser launch (ephemeral or a persistent headed profile), opening the app
// with the mocked API, and reading a fixture's video facts. Nothing here is hard-coded to a URL, path
// or recording name; every script passes its own arguments in.

import { launch } from '../browser.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// -- redaction ------------------------------------------------------------------------------------------------
// A --direct URL may carry a storage SAS token in its query string. Every message the scripts print
// goes through this, so no query string (and no fragment) of any URL ever reaches stdout, stderr, a
// JSON line, a Playwright error or a stack trace.
export function redact(text) {
  return String(text).replace(/https?:\/\/[^\s"'<>\\]+/gi, (url) => url.replace(/[?#].*$/, ''));
}

// -- usage errors ------------------------------------------------------------------------------------------------
// Prints the redacted message and the usage, then exits 2. Every argument problem ends here.
export function failUsage(message, usage) {
  console.error(redact(message));
  if (usage) console.error(`\nusage:\n${usage}`);
  process.exit(2);
}

// -- argument parsing ------------------------------------------------------------------------------------
// defs: { name: { type: 'string'|'number'|'flag', required?: boolean, default?: any, help?: string } }.
// Missing required or unknown arguments print the usage and exit 2.
export function parseArgs(defs, usage) {
  const argv = process.argv.slice(2);
  const result = {};
  const known = new Set(Object.keys(defs));
  for (const [name, def] of Object.entries(defs)) {
    if (def.default !== undefined) result[name] = def.default;
  }
  const fail = (message) => failUsage(message, usage);
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) fail(`unexpected argument: ${arg}`);
    const eq = arg.indexOf('=');
    const name = eq >= 0 ? arg.slice(2, eq) : arg.slice(2);
    if (!known.has(name)) fail(`unknown argument: --${name}`);
    const def = defs[name];
    if (def.type === 'flag') {
      result[name] = true;
      continue;
    }
    let value = eq >= 0 ? arg.slice(eq + 1) : argv[i + 1];
    if (eq < 0) i += 1;
    if (value === undefined) fail(`--${name} needs a value`);
    result[name] = def.type === 'number' ? Number(value) : value;
    if (def.type === 'number' && !Number.isFinite(result[name])) fail(`--${name} needs a number`);
  }
  for (const [name, def] of Object.entries(defs)) {
    if (def.required && result[name] === undefined) fail(`missing required argument: --${name}`);
  }
  return result;
}

// -- percentiles ---------------------------------------------------------------------------------------------
export function percentile(values, p) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil(sorted.length * p);
  return sorted[Math.min(sorted.length - 1, Math.max(0, rank - 1))];
}

export const p50 = (values) => percentile(values, 0.5);
export const p95 = (values) => percentile(values, 0.95);

// -- throttling ------------------------------------------------------------------------------------------------
// Emulate a download speed with 20 ms latency over the page's network, like bench.mjs. mbps 0 = none.
export async function throttlePage(page, mbps) {
  if (!mbps || mbps <= 0) return;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 20,
    downloadThroughput: (mbps * 1e6) / 8,
    uploadThroughput: (20 * 1e6) / 8,
  });
}

// -- browser launch ------------------------------------------------------------------------------------------------
// Ephemeral headless Chrome by default; with a profile dir, a persistent headed context so an owner can
// sign in once to a deployed app. Returns { close, newPage }. The system Chrome path matches e2e/browser.mjs
// (playwright-core has no bundled browser, and executablePath: undefined fails).
const DEFAULT_CHROME = process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : '/usr/bin/google-chrome';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '..', '..');

// A persistent profile inside the repository would leave Chrome's cache, cookies and locks in the
// source tree, so it is refused (exit 2). Compared case-insensitively on Windows, where paths are.
export function checkProfileDir(profile, usage) {
  if (!profile) return;
  const resolved = path.resolve(profile);
  const same = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
  if (same(resolved, REPO_ROOT) || resolved.toLowerCase().startsWith(`${REPO_ROOT.toLowerCase()}${path.sep}`)) {
    failUsage(`--profile ${profile} is inside this repository (${REPO_ROOT}); Chrome would write its cache and cookies into the source tree`, usage);
  }
}

export async function launchBrowser({ profile, headed = false, usage = '' } = {}) {
  checkProfileDir(profile, usage);
  if (profile) {
    const { chromium } = await import('playwright-core');
    const context = await chromium.launchPersistentContext(profile, {
      headless: !headed,
      executablePath: process.env.CHROME ?? DEFAULT_CHROME,
      args: process.env.CI ? ['--no-sandbox'] : [],
    });
    return {
      persistent: true,
      close: () => context.close(),
      newPage: () => context.newPage(),
    };
  }
  const browser = await launch();
  return { persistent: false, close: () => browser.close(), newPage: () => browser.newPage() };
}

// -- video facts ---------------------------------------------------------------------------------------------------
// The displayed facts of a --mock video file: its make-fixtures sidecar (<file>.json next to it). There
// is no fallback: a file whose sidecar is missing or lacks width, height, fps and frameCount is a usage
// error (exit 2), because a guessed frameCount would silently change what the scripts measure.
export function mockFacts(mock, usage) {
  if (!mock) return null;
  const sidecar = `${mock.replace(/\.[^.]+$/, '')}.json`;
  let facts;
  try {
    facts = JSON.parse(fs.readFileSync(sidecar, 'utf8'));
  } catch {
    failUsage(`--mock ${mock} has no readable sidecar ${sidecar}; build the fixtures with make-fixtures.mjs`, usage);
    return null;
  }
  const missing = ['width', 'height', 'fps', 'frameCount'].filter((key) => !Number.isFinite(facts?.[key]) || facts[key] <= 0);
  if (missing.length) failUsage(`--mock ${mock}: its sidecar ${sidecar} lacks ${missing.join(', ')}`, usage);
  return { fileName: facts.fileName ?? path.basename(mock), width: facts.width, height: facts.height, fps: facts.fps, frameCount: facts.frameCount };
}

// -- opening the app ---------------------------------------------------------------------------------------------------
// Creates a page for the app: sets onboarding_done, routes the mocked API when a mock file is given, and
// navigates to the job's step (optionally with a search string, e.g. "filter=all"). Returns { page,
// getFacts }. The workspace response is captured so the caller can read fps/frameCount even without a
// mock (real app).
export async function openAppPage({ launcher, app, job, mock, copy, copyReadyAfterMs, step = 'annotate', mbps = 0, search, viewport, initScript, onWorkspace, onFrameTable, usage = '' }) {
  const page = await launcher.newPage();
  if (viewport) await page.setViewportSize(viewport);
  await page.addInitScript(() => {
    try {
      localStorage.setItem('onboarding_done', '1');
      localStorage.setItem('cvf.loaderMs', '0');
    } catch {
      /* a persistent context may already be on the app's origin */
    }
  });
  if (initScript) await page.addInitScript(initScript);
  let facts = null;
  if (mock) {
    const { routeMockApi } = await import('./mock-app.mjs');
    facts = await routeMockApi(page, { mock, copy, copyReadyAfterMs, usage });
  }
  // Capture the workspace response in every mode so fps/frameCount are available from the real app too.
  page.on('response', async (response) => {
    try {
      const url = new URL(response.url());
      if (onFrameTable && /\/video\/frames$/.test(url.pathname) && response.status() === 200) onFrameTable(await response.json());
      if (/\/api\/v1\/jobs\/[^/]+\/?$/.test(url.pathname) && response.status() === 200) {
        const body = await response.json().catch(() => null);
        if (body && body.video) {
          facts = {
            fileName: body.video.fileName ?? null,
            width: body.video.width ?? 0,
            height: body.video.height ?? 0,
            fps: body.video.fps ?? 0,
            frameCount: body.video.frameCount ?? 0,
          };
          if (onWorkspace) onWorkspace(facts);
        }
      }
    } catch {
      /* not JSON or already gone */
    }
  });
  const base = app.replace(/\/$/, '');
  // Before navigating, so the first load and the first frame are throttled too.
  await throttlePage(page, mbps);
  await page.goto(`${base}/jobs/${job}/${step}${search ? `?${search}` : ''}`);
  return { page, getFacts: () => facts };
}
// Closes a page after a run. A persistent profile has one context that must stay open for the next run.
export async function closePage(launcher, page) {
  if (launcher.persistent) await page.close();
  else await page.context().close();
}
