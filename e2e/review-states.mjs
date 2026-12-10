// The review states and the upload limits, side by side with the owner's mocks: one screenshot per
// state and theme at the mock's pixel size, so the look can be compared before and after. The API is
// mocked here (like review-fix.mjs: the app's config.json is pointed at http://api.test, which this
// script answers), so no backend and no sign-in are needed; the app must be running (APP, default
// http://localhost:5173). Run with: node e2e/review-states.mjs
//
// States (each in light and dark, e2e/out/<mock name>.png and <mock name>-dark.png):
//   review-frames-{ready,loading,error,zoomed}        the All frames view of Review
//   review-frames-flagged-{ready,loading,error,zoomed} the Flagged view of Review (the Fix editor)
//   upload-limits-{default,too-large,beyond-tested}    the New job dialog
// The mocks live in the workspace at docs/design/74-video-review-performance/mocks/; set MOCKS to
// compare against them. The picture is e2e/media/frame.png.
import fs from 'node:fs';
import { launch } from './browser.mjs';

const APP = process.env.APP ?? 'http://localhost:5173';
const problems = [];
const browser = await launch();

const framePng = fs.readFileSync(new URL('./media/frame.png', import.meta.url));
const workspaceFixture = JSON.parse(fs.readFileSync(new URL('../src/test/fixtures/job-workspace-annotated.json', import.meta.url), 'utf8'));

// The frames the All frames view steps through; the picture of every frame is the same file.
const TOTAL = 105296;
// The frames the quality check flagged: the Flagged view lists them.
const FLAGGED = 4;
const frameBody = (frame) => ({
  frame,
  imageUrl: `/api/v1/jobs/1001/dataset/files/content?path=previews/${String(frame).padStart(6, '0')}.jpg&v=e1`,
  boxes: [{ objectId: 1, bbox: [1180, 820, 350, 900] }],
  overrides: {},
});

const json = (route, body, status = 200, headers = {}) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });

/** The routes the review and the New job dialog need; `picture` decides what the picture route does. */
function mockApi(page, { picture = 'ok', tooLarge = false, state = {} } = {}) {
  return page.route('http://api.test/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    const method = route.request().method();
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (path === '/api/v1/auth/config') return json(route, { mode: 'disabled' });
    if (path === '/api/v1/jobs' && method === 'POST') return json(route, { jobId: '2001', status: 'QUEUED', draft: true, objectsCount: 0 }, 201);
    if (path === '/api/v1/jobs' && method === 'GET') return json(route, { items: [], total: 0, nextCursor: null });
    // The refused-file flow removes the empty job; without this the DELETE falls to the 404 fallback.
    if (/^\/api\/v1\/jobs\/[^/]+$/.test(path) && method === 'DELETE') return json(route, { orphanedArtifacts: [] });
    if (path === '/api/v1/jobs/1001' && method === 'GET') {
      return json(route, {
        ...workspaceFixture,
        video: { fileName: 'clip.mp4', width: 3840, height: 2160, fps: 30, frameCount: TOTAL },
        workflow: { steps: { annotate: 'done', track: 'done', review: 'attention', publish: 'attention', dataset: 'locked' }, unlockedUpTo: 'publish', trackingOutOfDate: false, objectsTotal: 1, objectsTracked: 1, objectsToTrack: 0, flaggedPending: FLAGGED, versions: 0, publishBlockers: [] },
      }, 200, { etag: '"x"' });
    }
    if (path === '/api/v1/jobs/1001/review/frames' && method === 'GET') {
      const from = Number(url.searchParams.get('from') ?? 0);
      const count = Number(url.searchParams.get('count') ?? 32);
      // While loading, the data of a far frame is held back too (the box list shows its skeleton).
      if (state.hold && from > 0) return new Promise(() => {});
      return json(route, { frames: Array.from({ length: Math.min(count, TOTAL - from) }, (_, i) => frameBody(from + i)) });
    }
    if (/^\/api\/v1\/jobs\/1001\/review\/frames\/\d+$/.test(path) && method === 'GET') {
      return json(route, frameBody(Number(path.split('/').pop())));
    }
    if (path === '/api/v1/jobs/1001/quality-issues' && method === 'GET') {
      // The Flagged view lists the frames the quality check wants a decision on.
      const items = Array.from({ length: FLAGGED }, (_, i) => ({
        frameId: String(i * 10).padStart(6, '0'),
        fileName: `${String(i * 10).padStart(6, '0')}.jpg`,
        errors: ['obj1: large center jump'],
        warnings: [],
        status: 'pending',
      }));
      // No frame is left out of training.
      if (url.searchParams.get('status') === 'ignored') return json(route, { items: [], total: 0, nextCursor: null, summary: { totalFrames: TOTAL, goodFrames: TOTAL - FLAGGED, flaggedFrames: FLAGGED } });
      return json(route, { items, total: FLAGGED, nextCursor: null, summary: { totalFrames: TOTAL, goodFrames: TOTAL - FLAGGED, flaggedFrames: FLAGGED } });
    }
    if (path === '/api/v1/jobs/1001/dataset/files/content') {
      if (picture === 'fail') return json(route, { code: 'http.404', detail: 'not found' }, 404);
      // The strip reads the same pictures as the view, so the one to wait for is held from the start (`never`).
      if (state.hold || (state.never && url.searchParams.get('path')?.includes(state.never))) return new Promise(() => {});
      return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'image/png' }, body: framePng });
    }
    if (/^\/api\/v1\/jobs\/[^/]+\/video-uploads$/.test(path) && method === 'POST') {
      if (tooLarge) return json(route, { code: 'upload.too_large', detail: 'The video is too large.' }, 413);
      return json(route, { uploadId: 'u1', expiresAt: '', blockSizeBytes: 4194304, maxConcurrency: 2, sizeBytes: 8, resumed: false }, 201);
    }
    if (path === '/api/v1/me' && method === 'GET') return json(route, { userId: 1, displayName: 'Test User', status: 'active' });
    if (path === '/api/v1/me/notifications') return json(route, { items: [], unreadCount: 0, nextCursor: null });
    if (path === '/api/v1/me/preferences') return json(route, {});
    if (path === '/api/v1/me/activity') return json(route, { items: [], recent: [], activitySeenAt: null });
    if (path.endsWith('/job-updates')) return json(route, { code: 'http.503' }, 503);
    if (path === '/api/v1/compute/machines') return json(route, { items: [] });
    if (path === '/api/v1/datasets') return json(route, { items: [] });
    if (path === '/api/v1/models') return json(route, []);
    if (path === '/api/v1/jobs/1001/runs') return json(route, { items: [] });
    if (path === '/api/v1/jobs/1001/logs') return json(route, { items: [], hasOlder: false, source: 'live' });
    if (path === '/api/v1/jobs/1001/events') return json(route, { code: 'http.503', detail: 'off' }, 503);
    if (path === '/health/ready') return json(route, { status: 'ready' });
    return json(route, { code: 'http.404', detail: `no mock for ${method} ${path}` }, 404);
  });
}

/** A page at the app, the API mocked, the theme set, the console and page errors watched. */
async function openPage(theme, options) {
  const page = await browser.newPage();
  await page.setViewportSize({ width: 1440, height: 900 });
  // The app paints the theme from prefers-color-scheme (ThemeApplier); emulate it, like screens.mjs.
  await page.emulateMedia({ colorScheme: theme });
  await page.addInitScript(() => {
    try { window.localStorage.setItem('onboarding_done', '1'); } catch { /* not available */ }
  });
  await page.route('**/config.json', (r) => json(r, { apiBaseUrl: 'http://api.test' }));
  await mockApi(page, options);
  page.on('console', (message) => {
    // The states deliberately fail some requests (the error state's 404, the too-large 413, the live
    // updates 503); those are the test, not a problem. Anything else is.
    const text = message.text();
    if (message.type() === 'error' && !/Failed to load resource/.test(text)) problems.push(`console: ${text}`);
  });
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
  return page;
}

/** The guided tour opens on a first visit; the init script suppresses it, but dismiss it if it shows. */
async function dismissTour(page) {
  const skip = page.getByRole('button', { name: 'Skip' });
  await skip.waitFor({ state: 'visible', timeout: 1500 }).then(() => skip.click()).catch(() => {});
}

async function shoot(page, name) {
  await page.screenshot({ path: `e2e/out/${name}.png` });
  console.log(`shot e2e/out/${name}.png`);
}

const reviewStates = [];
for (const [prefix, filter] of [['review-frames', 'all'], ['review-frames-flagged', 'flagged']]) {
  for (const kind of ['ready', 'loading', 'error', 'zoomed']) reviewStates.push([`${prefix}-${kind}`, filter, kind]);
}

const expect = (ok, what) => {
  if (!ok) problems.push(what);
};

for (const theme of ['light', 'dark']) {
  for (const [name, filter, kind] of reviewStates) {
    const state = { hold: false, never: kind === 'loading' && filter === 'flagged' ? '000030' : undefined };
    const page = await openPage(theme, { picture: kind === 'error' ? 'fail' : 'ok', state });
    await page.goto(`${APP}/jobs/1001/review?filter=${filter}`, { waitUntil: 'domcontentloaded' });
    await dismissTour(page);
    const stage = filter === 'all' ? '.review-image-stage' : '.reannotate-image-stage';
    const picture = filter === 'all' ? 'img.review-preview' : 'img.issue-preview';
    await page.locator(stage).waitFor({ timeout: 15000 });
    if (kind === 'error') {
      await page.getByText('This frame’s picture could not load.').waitFor({ timeout: 8000 });
      expect(await page.getByRole('button', { name: 'Try again' }).isVisible(), `${name}: no "Try again"`);
    } else {
      await page.locator(picture).waitFor({ timeout: 8000 });
      await page.locator(`${stage} svg rect`).first().waitFor({ timeout: 8000 });
      if (kind === 'loading') {
        const before = await page.locator(picture).getAttribute('data-source');
        state.hold = true;
        if (filter === 'all') await page.getByLabel('Go to frame number').fill('61250');
        else await page.locator('.issue-thumb').nth(3).click(); // its picture never arrives
        await page.getByRole('progressbar', { name: 'Loading the frame' }).waitFor({ timeout: 8000 });
        expect((await page.locator(picture).getAttribute('data-source')) === before, `${name}: the previous picture is not kept`);
      }
      if (kind === 'zoomed') {
        for (let i = 0; i < 4; i += 1) await page.getByRole('button', { name: 'Zoom in' }).click();
        await page.getByText('Full resolution').waitFor({ timeout: 8000 });
      }
    }
    await page.waitForTimeout(400);
    await shoot(page, `${name}${theme === 'dark' ? '-dark' : ''}`);
    await page.close();
  }
}

// The upload limits: the New job dialog, opened from Home.
const uploadStates = [
  ['upload-limits-default', { tooLarge: false, note: false }],
  ['upload-limits-too-large', { tooLarge: true, note: false }],
  ['upload-limits-beyond-tested', { tooLarge: false, note: true }],
];

for (const theme of ['light', 'dark']) {
  for (const [name, options] of uploadStates) {
    const page = await openPage(theme, { picture: 'ok', tooLarge: options.tooLarge });
    await page.goto(`${APP}/`, { waitUntil: 'domcontentloaded' });
    await dismissTour(page);
    await page.getByRole('heading', { level: 1, name: 'Video annotation projects' }).waitFor({ state: 'visible', timeout: 8000 });
    await page.getByRole('button', { name: 'New job' }).click();
    await page.getByRole('dialog', { name: 'New job' }).waitFor({ state: 'visible', timeout: 8000 });
    await page.getByRole('button', { name: 'Add label' }).click();
    await page.getByLabel('Class name 1').fill('raider');
    if (options.note) {
      // The chosen video reports a length beyond the tested hour: stub the metadata in the page.
      await page.evaluate(() => {
        const realCreate = document.createElement.bind(document);
        document.createElement = function (name, ...rest) {
          const element = realCreate(name, ...rest);
          if (String(name).toLowerCase() === 'video') {
            Object.defineProperty(element, 'src', {
              set(_value) {
                queueMicrotask(() => {
                  Object.defineProperty(element, 'duration', { value: 7200, configurable: true });
                  Object.defineProperty(element, 'videoWidth', { value: 1920, configurable: true });
                  Object.defineProperty(element, 'videoHeight', { value: 1080, configurable: true });
                  element.onloadedmetadata?.();
                });
              },
              get() {
                return '';
              },
            });
          }
          return element;
        };
      });
    }
    const input = await page.$('input[type="file"]');
    await input.setInputFiles({ name: 'clip.mp4', mimeType: 'video/mp4', buffer: Buffer.from('x') });
    if (options.tooLarge) {
      await page.getByRole('button', { name: 'Create & start' }).click();
      await page.getByText(/This file is .*The most we accept is 20 GB\./).first().waitFor({ state: 'visible', timeout: 8000 });
      await page.waitForTimeout(300);
    } else if (options.note) {
      await page.getByText('Longer than we test for (60 minutes).').first().waitFor({ state: 'visible', timeout: 8000 });
      await page.waitForTimeout(300);
    } else {
      await page.waitForTimeout(400);
    }
    await shoot(page, `${name}${theme === 'dark' ? '-dark' : ''}`);
    await page.close();
  }
}

await browser.close();
console.log(problems.length ? `problems:\n${problems.join('\n')}` : 'problems: none');
process.exit(problems.length ? 1 : 0);
