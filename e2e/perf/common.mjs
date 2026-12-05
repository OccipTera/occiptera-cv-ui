// Shared helpers for the e2e/perf timing and frame-accuracy scripts: argument parsing, percentiles,
// CDP network throttling, browser launch (ephemeral or a persistent headed profile), opening the app
// with the mocked API, and reading a fixture's video facts. Nothing here is hard-coded to a URL, path
// or recording name; every script passes its own arguments in.

import { launch } from '../browser.mjs';
import fs from 'node:fs';
import path from 'node:path';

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
  const fail = (message) => {
    console.error(message);
    console.error(`\nusage:\n${usage}`);
    process.exit(2);
  };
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

export async function launchBrowser({ profile, headed = false } = {}) {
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
// The displayed facts of a video file: from the make-fixtures sidecar (<file>.json next to it) when it
// exists, else the known clip.webm facts (640x360, 30 fps, 90 frames).
export const CLIP_FACTS = { fileName: 'clip.webm', width: 640, height: 360, fps: 30, frameCount: 90 };

export function videoFacts(mockFile) {
  if (!mockFile) return { ...CLIP_FACTS };
  const sidecar = `${mockFile.replace(/\.[^.]+$/, '')}.json`;
  try {
    const facts = JSON.parse(fs.readFileSync(sidecar, 'utf8'));
    return {
      fileName: facts.fileName ?? path.basename(mockFile),
      width: facts.width ?? CLIP_FACTS.width,
      height: facts.height ?? CLIP_FACTS.height,
      fps: facts.fps ?? CLIP_FACTS.fps,
      frameCount: facts.frameCount ?? CLIP_FACTS.frameCount,
    };
  } catch {
    return { ...CLIP_FACTS };
  }
}

// -- opening the app ---------------------------------------------------------------------------------------------------
// Creates a page for the app: sets onboarding_done, routes the mocked API when a mock file is given, and
// navigates to the job's step (optionally with a search string, e.g. "filter=all"). Returns { page,
// getFacts }. The workspace response is captured so the caller can read fps/frameCount even without a
// mock (real app).
export async function openAppPage({ launcher, app, job, mock, step = 'annotate', mbps = 0, search, viewport, initScript, onWorkspace }) {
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
    facts = await routeMockApi(page, { mock });
  }
  // Capture the workspace response in every mode so fps/frameCount are available from the real app too.
  page.on('response', async (response) => {
    try {
      const url = new URL(response.url());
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
