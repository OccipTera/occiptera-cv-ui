// The Images tab of the dataset page (#835): the filter row, the gallery and the side card, in light and dark at
// 1440x1130, 1280x800 and 390x844, plus the keyboard, address and Fix in Review checks. The API is mocked here
// (the pictures are drawn as SVG by this script), so no backend and no sign-in are needed; the app must be
// running (APP, default http://localhost:5334). Screenshots land in e2e/out/ and, when SHOTS_DIR is set, there too.
// Run with: node e2e/dataset-images.mjs.
import fs from 'node:fs';
import { launch } from './browser.mjs';

const APP = process.env.APP ?? 'http://localhost:5334';
const SHOTS = process.env.SHOTS_DIR ?? '';
fs.mkdirSync('e2e/out', { recursive: true });
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

const problems = [];
const browser = await launch();

const json = (route, body, status = 200, headers = {}) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });

const daysAgo = (n) => new Date(Date.now() - n * 86_400_000).toISOString();

/** A picture of the size the boxes are drawn in, so the overlay's viewBox matches the image's own pixels. */
const picture = (fill) => `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="${fill}"/></svg>`;

const CLASSES = [
  { classId: 0, name: 'car', color: '#ef4444' },
  { classId: 1, name: 'truck', color: '#22c55e' },
  { classId: 2, name: 'boat', color: '#f59e0b' },
  { classId: 3, name: 'bike', color: '#3b82f6' },
];

/** 120 images: the split alternates, every fourth is "both", every twelfth carries a finding. */
const IMAGES = Array.from({ length: 120 }, (_, frame) => ({
  frame,
  split: frame % 4 === 3 ? 'both' : frame % 2 === 0 ? 'train' : 'val',
  jobId: '1001',
  previewUrl: `/api/v1/preview/ds_1/${frame}`,
  boxes: [{ classId: frame % 4, className: CLASSES[frame % 4].name, box: [20 + (frame % 5) * 10, 30, 120, 80], outline: null }],
  findings: frame % 12 === 0 ? [{ reason: 'tiny boxes', detail: 'A box is under 8 px on its short side.' }] : [],
}));

const VERSIONS = [
  { versionId: 'dsv_2', jobId: '1001', datasetId: 'ds_1', number: 2, name: 'v2', notes: '', createdAt: daysAgo(5), source: 'draft', state: 'ready', error: null, frameCount: 120, classCounts: { car: 30, truck: 30, boat: 30, bike: 30 }, classColors: Object.fromEntries(CLASSES.map((c) => [c.name, c.color])), classNames: Object.fromEntries(CLASSES.map((c) => [c.name, c.name])), split: { train: 90, val: 30 }, sizeBytes: 1 },
  { versionId: 'dsv_1', jobId: '1001', datasetId: 'ds_1', number: 1, name: 'v1', notes: '', createdAt: daysAgo(10), source: 'draft', state: 'ready', error: null, frameCount: 100, classCounts: { car: 25 }, classColors: null, classNames: null, split: { train: 75, val: 25 }, sizeBytes: 1 },
  { versionId: 'dsv_0', jobId: '1001', datasetId: 'ds_1', number: 0, name: 'v0', notes: '', createdAt: daysAgo(1), source: 'draft', state: 'publishing', error: null, frameCount: 0, classCounts: {}, classColors: null, classNames: null, split: {}, sizeBytes: null },
];

/** The images endpoint, answered from the query the page sent: split, classId, finding, every, limit and cursor. */
function imagesPage(query, { fail = 0, empty = false, pictures = { available: true, message: null, reason: null } } = {}) {
  if (fail) return { status: fail, body: { code: 'http.409', detail: 'The files of this version cannot be read just now.' } };
  if (empty) {
    return {
      status: 200,
      body: {
        items: [],
        total: 0,
        nextCursor: null,
        filters: { splits: {}, classes: [], findings: { checked: true, message: null, truncated: false, items: [] } },
        frame: { width: 320, height: 180 },
        pictures: { available: true, message: null, reason: null },
        indexTruncated: false,
        skippedFiles: 0,
        skippedLines: 0,
      },
    };
  }
  const split = query.get('split');
  const classId = query.get('classId');
  const finding = query.get('finding');
  const every = Number(query.get('every') ?? '10');
  const limit = Number(query.get('limit') ?? '48');
  const cursor = Number(query.get('cursor') ?? '0');
  let list = IMAGES;
  if (split) list = list.filter((image) => image.split === split || image.split === 'both');
  if (classId !== null) list = list.filter((image) => image.boxes.some((box) => box.classId === Number(classId)));
  if (finding) list = list.filter((image) => image.findings.some((entry) => entry.reason === finding));
  const stepped = list.filter((_, index) => index % every === 0);
  const items = stepped.slice(cursor, cursor + limit);
  return {
    status: 200,
    body: {
      items,
      total: stepped.length,
      nextCursor: cursor + limit < stepped.length ? String(cursor + limit) : null,
      filters: {
        splits: { train: IMAGES.filter((image) => image.split === 'train').length, val: IMAGES.filter((image) => image.split === 'val').length },
        classes: CLASSES.map((entry) => ({ classId: entry.classId, name: entry.name, images: IMAGES.filter((image) => image.boxes.some((box) => box.classId === entry.classId)).length })),
        findings: { checked: true, message: null, truncated: false, items: [{ reason: 'tiny boxes', images: IMAGES.filter((image) => image.findings.length > 0).length }] },
      },
      frame: { width: 320, height: 180 },
      pictures,
      indexTruncated: false,
      skippedFiles: 0,
      skippedLines: 0,
    },
  };
}

/** The mocked API: the dataset with its three versions, the images endpoint and the pictures as SVG. */
function mockApi(page, { failImages = 0, emptyImages = false, pictures, jobDeleted = false, holdImages = 0 } = {}) {
  return page.route('http://api.test/**', async (route) => {
    const url = new URL(route.request().url());
    const p = url.pathname;
    const m = route.request().method();
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (p === '/api/v1/auth/config') return json(route, { mode: 'disabled' });
    if (p === '/api/v1/me') return json(route, { userId: 1, displayName: 'Test User', status: 'active' });
    if (p === '/api/v1/me/preferences') return json(route, {});
    if (p === '/api/v1/me/notifications') return json(route, { items: [], unreadCount: 0, nextCursor: null });
    if (p === '/api/v1/me/activity') return json(route, { items: [] });
    if (p === '/health/ready') return json(route, { status: 'ready' });
    if (p === '/api/v1/datasets') return json(route, { items: [] });
    if (p === '/api/v1/datasets/ds_1') {
      return json(route, {
        datasetId: 'ds_1', name: 'segment_sample_DATA', createdAt: daysAgo(20), updatedAt: daysAgo(5), sourceJobIds: ['1001'], sourceVideo: 'witcher.mp4',
        jobDeleted, jobName: 'test_with_multi', versionCount: VERSIONS.length, newestVersion: VERSIONS[0], frameCount: 120,
        classCounts: { car: 30, truck: 30, boat: 30, bike: 30 }, classColors: Object.fromEntries(CLASSES.map((c) => [c.name, c.color])),
        outputsCount: 0, sizeBytes: 1048576, health: null, samples: null,
      });
    }
    if (p === '/api/v1/datasets/ds_1/versions') return json(route, { items: VERSIONS, nextCursor: null });
    // The Runs tab's count asks for the dataset's runs on every tab; an empty list keeps the console quiet.
    if (p === '/api/v1/runs') return json(route, { items: [], nextCursor: null });
    if (/^\/api\/v1\/datasets\/ds_1\/versions\/[^/]+\/health$/.test(p)) return json(route, { state: 'none', percent: 0 });
    if (/^\/api\/v1\/datasets\/ds_1\/versions\/[^/]+\/outputs$/.test(p)) return json(route, { items: [], nextCursor: null });
    if (/^\/api\/v1\/datasets\/ds_1\/versions\/[^/]+\/images$/.test(p)) {
      if (holdImages) await new Promise((resolve) => setTimeout(resolve, holdImages));
      const { status, body } = imagesPage(url.searchParams, { fail: failImages, empty: emptyImages, pictures });
      return json(route, body, status);
    }
    if (p.startsWith('/api/v1/preview/')) return route.fulfill({ status: 200, contentType: 'image/svg+xml', headers: { 'access-control-allow-origin': '*' }, body: picture('#3b4252') });
    if (p === '/api/v1/compute/machines') return json(route, { items: [] });
    if (p === '/api/v1/jobs') return json(route, { items: [], total: 0, nextCursor: null });
    if (p === '/api/v1/models') return json(route, []);
    if (p === '/api/v1/me/job-updates') return route.fulfill({ status: 200, contentType: 'text/event-stream', headers: { 'access-control-allow-origin': '*' }, body: '' });
    return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
  });
}

const check = (name, ok, detail) => {
  if (!ok) problems.push(`${name}: ${detail}`);
};

const STATES = [
  ['default', {}],
  ['labels-off', { search: '?labels=off' }],
  ['filtered', { search: '?split=val&cls=1' }],
  ['no-pictures', { pictures: { available: false, message: 'The video behind this version was replaced, so its pictures are gone.', reason: 'video_replaced' } }],
  ['job-deleted', { jobDeleted: true }],
  ['empty', { emptyImages: true }],
  ['error', { failImages: 409 }],
  ['loading', { holdImages: 1000 }],
];

const SIZES = [
  ['1440', 1440, 1130],
  ['1280', 1280, 800],
  ['390', 390, 844],
];

async function shoot(state, { width, height, theme, ...mockOpts }, wait = 600) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  page.on('console', (m) => m.type() === 'error' && state !== 'error' && problems.push('console: ' + m.text()));
  await page.addInitScript(() => localStorage.setItem('onboarding_done', '1'));
  await page.route('**/config.json', (r) => json(r, { apiBaseUrl: 'http://api.test' }));
  await mockApi(page, mockOpts);
  await page.emulateMedia({ colorScheme: theme });
  await page.goto(`${APP}/datasets/ds_1${STATES.find(([name]) => name === state)[1].search ?? ''}`);
  // The loading state is shot inside the held response, so it must not wait for the network to settle.
  if (state !== 'loading') await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(wait);
  return page;
}

for (const theme of ['light', 'dark']) {
  for (const [label, width, height] of SIZES) {
    for (const [state, mockOpts] of STATES) {
      const page = await shoot(state, { width, height, theme, ...mockOpts }, state === 'loading' ? 450 : 600);
      const tiles = page.locator('.di-tile');
      if (state === 'default') {
        check(`default ${theme} ${label}: the gallery shows the first page`, (await tiles.count()) === 12, `found ${await tiles.count()} tiles`);
        // The total is after the "every 10th" step, so twelve of twelve.
        check(`default ${theme} ${label}: the count line`, (await page.locator('.di-count').first().textContent()).includes('Showing 12 of 12'), 'the count line is wrong');
        const firstRow = await page.evaluate(() => {
          const tops = [...document.querySelectorAll('.di-tile')].map((tile) => Math.round(tile.getBoundingClientRect().top));
          return tops.filter((top) => Math.abs(top - tops[0]) <= 4).length;
        });
        const want = width >= 1440 ? 4 : width >= 720 ? 3 : 2;
        check(`default ${theme} ${label}: the grid has ${want} columns`, firstRow === want, `first row has ${firstRow} tiles`);
        if (width === 390) {
          const grid = await page.locator('.di-grid').boundingBox();
          const side = await page.locator('.di-side').boundingBox();
          check(`default ${theme} ${label}: the side card stacks below the gallery`, side !== null && grid !== null && side.y >= grid.y + grid.height - 4, `grid y ${grid?.y}, side y ${side?.y}`);
        }
        if (width === 1440) {
          await page.screenshot({ path: `e2e/out/dataset-images-default-${theme}-${width}.png` });
          if (SHOTS) await page.screenshot({ path: `${SHOTS}/dataset-images-default-${theme}-${width}.png` });
          // The keyboard reaches a tile and Space selects it, with a visible ring; the address keeps every filter.
          let reached = false;
          for (let press = 0; press < 80 && !reached; press++) {
            await page.keyboard.press('Tab');
            reached = await page.evaluate(() => (document.activeElement?.className ?? '').includes('di-tile'));
          }
          check('default: Tab reaches a tile', reached, 'no tile took focus');
          const ring = await page.evaluate(() => {
            const style = getComputedStyle(document.activeElement);
            return style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0;
          });
          check('default: the focused tile shows a ring', ring, 'no outline on the focused tile');
          const label = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'));
          await page.keyboard.press('Space');
          await page.waitForTimeout(200);
          check('default: Space selects the tile', (await page.evaluate(() => document.activeElement?.getAttribute('aria-pressed'))) === 'true', 'the tile is not pressed');
          check('default: the side card follows the selection', (await page.locator('.di-side h2').textContent()) === `Frame ${label.replace('Frame ', '')}`, 'the heading did not follow');
          // The filters land in the address and survive a reload.
          await page.getByRole('tab', { name: /Overview/ }).click();
          await page.getByRole('tab', { name: /Images/ }).click();
          await page.getByRole('radio', { name: /Validation/ }).click();
          await page.getByRole('button', { name: /truck/ }).click();
          await page.getByRole('combobox', { name: 'How many images to show' }).click();
          await page.getByRole('option', { name: 'Every image' }).click();
          await page.getByRole('button', { name: /^Labels$/ }).click();
          await page.locator('.di-tile').nth(2).click();
          await page.waitForTimeout(200);
          const url = page.url();
          // An all-digit cls is JSON-quoted in the address so it round-trips as text, not a number.
          for (const part of ['tab=images', 'split=val', 'cls=%221%22', 'every=all', 'labels=off', 'frame=']) {
            check(`default: the address holds ${part}`, url.includes(part), `url is ${url}`);
          }
          await page.reload();
          await page.waitForLoadState('networkidle').catch(() => undefined);
          await page.waitForTimeout(400);
          const kept = page.url();
          for (const part of ['tab=images', 'split=val', 'cls=%221%22', 'every=all', 'labels=off', 'frame=']) {
            check(`default: a reload keeps ${part}`, kept.includes(part), `url is ${kept}`);
          }
          check('default: Fix in Review opens the job review at the frame', (await page.getByRole('link', { name: /Fix in Review/ }).getAttribute('href'))?.startsWith('/jobs/1001/review?frame='), 'the href is wrong');
        }
      }
      if (state === 'labels-off') check(`labels-off ${theme} ${label}: the boxes are hidden`, (await page.locator('.di-tile svg rect').count()) === 0, 'boxes are still drawn');
      if (state === 'filtered') check(`filtered ${theme} ${label}: the filters narrow the gallery`, (await tiles.count()) === 3, `found ${await tiles.count()} tiles`);
      if (state === 'no-pictures') {
        check(`no-pictures ${theme} ${label}: the note says why`, (await page.getByRole('status').first().textContent()).includes('The video behind this version was replaced'), 'the note is missing');
        check(`no-pictures ${theme} ${label}: the tiles are grounds`, (await page.locator('.di-tile img').count()) === 0, 'pictures are drawn');
        check(`no-pictures ${theme} ${label}: the boxes still draw`, (await page.locator('.di-tile svg rect').count()) > 0, 'no boxes on the ground');
      }
      if (state === 'job-deleted') {
        const fix = page.getByRole('button', { name: /Fix in Review/ });
        check(`job-deleted ${theme} ${label}: Fix in Review is disabled`, (await fix.count()) === 1 && (await fix.isDisabled()), 'the button is not disabled');
        check(`job-deleted ${theme} ${label}: the reason is written`, (await page.locator('.di-fix-note').textContent()).includes('The job was deleted'), 'the reason is missing');
      }
      if (state === 'empty') check(`empty ${theme} ${label}: the empty state`, (await page.getByText('This version has no images.').count()) === 1, 'the empty state is missing');
      if (state === 'error') {
        const alert = await page.locator('.ds-panel [role="alert"]').first().textContent().catch(() => '');
        check(`error ${theme} ${label}: the error state`, (alert ?? '').includes('The files of this version cannot be read just now.'), `alert is "${alert}"`);
      }
      if (state === 'loading') check(`loading ${theme} ${label}: the skeleton stands in`, (await page.locator('.skeleton-region--grid').count()) === 1, 'no skeleton grid');
      // The default shot is the untouched page, so it is taken before the checks below move the filters.
      if (state !== 'default') {
        await page.screenshot({ path: `e2e/out/dataset-images-${state}-${theme}-${width}.png` });
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/dataset-images-${state}-${theme}-${width}.png` });
      }
      await page.close();
    }
  }
}

await browser.close();
console.log(problems.length ? `problems:\n${problems.join('\n')}` : 'problems: none');
process.exit(problems.length ? 1 : 0);
