// Screenshots and checks of the Tools page (#833): the one list of tools, its pins in the side panel,
// the search, the palette hits, in light and dark at 1440, 1280 and 390.
// The API is mocked in this file; /api/v1/me/preferences is stateful (GET returns what the last PATCH stored),
// so a second browser context sharing the store proves the pins survive a reload in another browser.
// Files land in e2e/out/tools-*.png; the final set is copied to e2e/out/833-screens/.
import fs from 'node:fs';
import { launch } from './browser.mjs';

const APP = process.env.APP ?? 'http://localhost:5173';

const json = (route, body, status = 200, headers = {}) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });

/** A fixture from src/test/fixtures, the way the vitest tests read them. */
const FIX = new URL('../src/test/fixtures/', import.meta.url);
const fx = (name) => JSON.parse(fs.readFileSync(new URL(name, FIX), 'utf8'));

/** The saved pins, shared by every page and context in this run: GET returns what the last PATCH stored. */
let prefsStore = {};

/** The datasets the Train dataset step lists: two ready, one still processing (the shape of e2e/runs.mjs). */
const datasetsFixture = [
  { datasetId: 'ds_1', name: 'segment_sample_DATA', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-20T00:00:00Z', sourceJobIds: ['1003'], sourceVideo: 'witcher.mp4', jobDeleted: false, jobName: 'test_with_multi', versionCount: 1, frameCount: 492, classCounts: { car: 400, person: 92 }, classColors: {}, outputsCount: 1, sizeBytes: 1572864, newestVersion: { versionId: 'dsv_1', jobId: '1003', datasetId: 'ds_1', number: 1, name: 'v1', notes: '', createdAt: '2026-12-20T00:00:00Z', source: 'draft', state: 'ready', error: null, frameCount: 492, classCounts: { car: 400 }, split: { train: 400, val: 92 }, sizeBytes: 1572864 } },
  { datasetId: 'ds_2', name: 'test_with_multi', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-20T00:00:00Z', sourceJobIds: ['1005'], sourceVideo: 'acceptance.mp4', jobDeleted: false, jobName: 'acceptance-583-publish', versionCount: 1, frameCount: 419, classCounts: { car: 250 }, classColors: {}, outputsCount: 1, sizeBytes: 2097152, newestVersion: { versionId: 'dsv_2', jobId: '1005', datasetId: 'ds_2', number: 1, name: 'v1', notes: '', createdAt: '2026-12-20T00:00:00Z', source: 'draft', state: 'ready', error: null, frameCount: 419, classCounts: { car: 250 }, split: { train: 350, val: 69 }, sizeBytes: 2097152 } },
  { datasetId: 'ds_3', name: 'processing_data', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-20T00:00:00Z', sourceJobIds: [], sourceVideo: null, jobDeleted: false, jobName: null, versionCount: 1, frameCount: 100, classCounts: { car: 50 }, classColors: {}, outputsCount: 0, sizeBytes: 0, newestVersion: { versionId: 'dsv_3', jobId: null, datasetId: 'ds_3', number: 1, name: 'v1', notes: '', createdAt: '2026-12-20T00:00:00Z', source: 'draft', state: 'processing', error: null, frameCount: 100, classCounts: { car: 50 }, split: null, sizeBytes: 0 } },
];

/** The mocked API: everything the shell asks for on load, and the stateful preferences. */
function mockTools(page, { failGet = false, failPatch = false, datasets = [], failDatasets = false, delayDatasets = 0 } = {}) {
  return page.route('http://api.test/**', async (route) => {
    const url = new URL(route.request().url());
    const p = url.pathname;
    const m = route.request().method();
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (p === '/api/v1/auth/config') return json(route, { mode: 'disabled' });
    if (p === '/api/v1/me') return json(route, { userId: 1, displayName: 'Test User', status: 'active' });
    if (p === '/api/v1/me/preferences') {
      if (m === 'GET') return failGet ? json(route, { code: 'http.500', detail: 'boom' }, 500) : json(route, prefsStore);
      if (m === 'PATCH') {
        const body = route.request().postDataJSON();
        if (failPatch) return json(route, { code: 'validation.failed', detail: 'No.' }, 422);
        prefsStore = { ...prefsStore, ...body };
        return json(route, prefsStore);
      }
    }
    if (p === '/health/ready') return json(route, { status: 'ready' });
    if (p === '/api/v1/me/notifications') return json(route, { items: [], unreadCount: 0, nextCursor: null });
    if (p === '/api/v1/me/activity') return json(route, { items: [] });
    if (p === '/api/v1/compute/machines') return json(route, { items: [] });
    if (p === '/api/v1/jobs' && m === 'GET') return json(route, { items: [], total: 0, nextCursor: null });
    if (p === '/api/v1/datasets') {
      if (failDatasets) return json(route, { code: 'http.500', detail: 'boom' }, 500);
      if (delayDatasets) await new Promise((resolve) => setTimeout(resolve, delayDatasets));
      return json(route, { items: datasets });
    }
    if (p === '/api/v1/models') return json(route, []);
    // The Train tool's form reads the contract, the model catalogue and the compute targets; the palette
    // opens /tools/train on a dataset, so those three are asked for here too.
    if (p === '/api/v1/catalog/training-contract') return json(route, fx('training-contract.json'));
    if (p === '/api/v1/catalog/training-models') return json(route, fx('training-models.json'));
    if (p === '/api/v1/compute/targets') return json(route, { default: 'cloud', targets: [{ type: 'cloud', available: true }] });
    if (p === '/api/v1/me/job-updates') return route.fulfill({ status: 200, contentType: 'text/event-stream', headers: { 'access-control-allow-origin': '*' }, body: '' });
    return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
  });
}

const browser = await launch();
const problems = [];

async function shoot({ owner = browser, width = 1440, height = 1130, theme = 'light', path = '/tools', failGet = false, failPatch = false, quiet = false, datasets = [], failDatasets = false, delayDatasets = 0 } = {}) {
  const page = await owner.newPage({ viewport: { width, height } });
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  page.on('console', (m) => m.type() === 'error' && !quiet && problems.push('console: ' + m.text()));
  await page.addInitScript(() => localStorage.setItem('onboarding_done', '1'));
  await page.route('**/config.json', (r) => json(r, { apiBaseUrl: 'http://api.test' }));
  mockTools(page, { failGet, failPatch, datasets, failDatasets, delayDatasets });
  await page.emulateMedia({ colorScheme: theme });
  await page.goto(`${APP}${path}`);
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(400);
  return page;
}

const check = (name, ok, detail) => {
  if (!ok) problems.push(`${name}: ${detail}`);
};

// (a) the five live cards and the three coming-soon ones; the soon ones have no Open link and no pin button.
{
  const page = await shoot({});
  check('five live cards', (await page.locator('.tool-card:not(.tool-card-soon)').count()) === 5, `found ${await page.locator('.tool-card:not(.tool-card-soon)').count()}`);
  check('three soon cards', (await page.locator('.tool-card-soon').count()) === 3, `found ${await page.locator('.tool-card-soon').count()}`);
  check('soon cards have no Open link', (await page.locator('.tool-card-soon a').count()) === 0, 'a soon card links');
  check('soon cards have no pin button', (await page.locator('.tool-card-soon button').count()) === 0, 'a soon card pins');
  for (const heading of ['From a dataset', 'From a model', 'From finished runs', 'Coming soon']) {
    check(`group ${heading}`, (await page.getByRole('heading', { level: 2, name: heading }).count()) === 1, 'the heading is missing');
  }
  // (b) Train is pinned with nothing saved, and the panel shows it under Tools.
  check('train pinned by default', (await page.getByRole('button', { name: 'Unpin Train a model' }).getAttribute('aria-pressed')) === 'true', 'the Train pin is not pressed');
  const pins = page.locator('.side-pins');
  check('panel shows the Train pin', (await pins.count()) === 1 && ((await pins.textContent()) ?? '').includes('Train'), `pins are ${await pins.count()}`);
  await page.screenshot({ path: 'e2e/out/tools-1440-light.png' });
  await page.screenshot({ path: 'e2e/out/tools-soon-pins-light.png' });

  // (c) pin Evaluate and Export; the fourth pin (Try) shows the refusal and the saved list is unchanged; unpin one and Try pins.
  await page.getByRole('button', { name: 'Pin Evaluate a model to the side panel' }).click();
  await page.getByRole('button', { name: 'Pin Export to the side panel' }).click();
  await page.getByRole('button', { name: 'Pin Try a model to the side panel' }).click();
  await page.waitForTimeout(200);
  const refusal = page.getByRole('status');
  check('fourth pin refused with the reason', (await refusal.count()) === 1 && ((await refusal.textContent()) ?? '').includes('Three tools are pinned. Unpin one to pin another.'), `status is ${await refusal.count()}`);
  check('saved list unchanged by the refusal', JSON.stringify(prefsStore.pinnedTools) === JSON.stringify(['train', 'evaluate', 'export']), `saved are ${JSON.stringify(prefsStore.pinnedTools)}`);
  await page.screenshot({ path: 'e2e/out/tools-refusal-light.png' });
  await page.getByRole('button', { name: 'Unpin Export' }).click();
  await page.getByRole('button', { name: 'Pin Try a model to the side panel' }).click();
  await page.waitForTimeout(200);
  check('try pins after an unpin', JSON.stringify(prefsStore.pinnedTools) === JSON.stringify(['train', 'evaluate', 'try']), `saved are ${JSON.stringify(prefsStore.pinnedTools)}`);

  // (g) the search box filters; a nonsense search shows the empty state.
  await page.getByRole('searchbox', { name: 'Search tools' }).fill('notebook');
  await page.waitForTimeout(100);
  check('search filters', (await page.locator('.tool-card').count()) === 1, `found ${await page.locator('.tool-card').count()} cards for "notebook"`);
  await page.getByRole('searchbox', { name: 'Search tools' }).fill('zzz');
  await page.waitForTimeout(100);
  check('nonsense search empty state', (await page.getByText(/No tool matches/).count()) === 1, 'the empty state is missing');
  await page.screenshot({ path: 'e2e/out/tools-empty-search-light.png' });
  await page.getByRole('button', { name: 'Clear search' }).click();
  await page.waitForTimeout(100);
  check('clear search brings the cards back', (await page.locator('.tool-card').count()) === 8, `found ${await page.locator('.tool-card').count()} cards`);

  // (h) Ctrl K then "train" shows a hit "Train a model" under "Tools" and Enter opens /tools/train.
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox', { name: 'Search' }).fill('train');
  await page.waitForTimeout(200);
  const dialog = page.getByRole('dialog');
  check('palette shows the tool hit', (await dialog.getByRole('option', { name: /Train a model/ }).count()) === 1, 'the hit is missing');
  check('palette groups it under Tools', ((await dialog.locator('.palette-group').allTextContents()).includes('Tools')), `groups are ${(await dialog.locator('.palette-group').allTextContents()).join(',')}`);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => location.pathname === '/tools/train');
  check('enter opens /tools/train', page.url().includes('/tools/train'), `url is ${page.url()}`);
  await page.close();
}

// The dark theme at 1440.
{
  const page = await shoot({ theme: 'dark' });
  await page.screenshot({ path: 'e2e/out/tools-1440-dark.png' });
  await page.close();
}

// 1280 wide.
{
  const page = await shoot({ width: 1280, height: 1000 });
  await page.screenshot({ path: 'e2e/out/tools-1280-light.png' });
  await page.close();
}

// (f) at 390 the grid is one column and nothing scrolls sideways.
{
  const page = await shoot({ width: 390, height: 844 });
  const cols = await page.evaluate(() => getComputedStyle(document.querySelector('.tools-groups')).gridTemplateColumns);
  check('one column at 390', cols.split(' ').length === 1, `columns are ${cols}`);
  const sideways = await page.evaluate(() => {
    const slot = document.querySelector('.view-slot');
    return slot.scrollWidth > slot.clientWidth;
  });
  check('nothing scrolls sideways at 390', !sideways, 'the page scrolls sideways');
  await page.screenshot({ path: 'e2e/out/tools-390-light.png' });
  await page.close();
}

// (e) the panel collapsed shows the Tools icon with a tooltip, no pins, and the page still works.
{
  const page = await shoot({});
  await page.getByRole('button', { name: 'Collapse the side panel' }).click();
  await page.waitForTimeout(200);
  check('collapsed has no pins', (await page.locator('.side-pins').count()) === 0, 'the collapsed panel shows pins');
  await page.getByRole('complementary', { name: 'Navigation' }).getByRole('link', { name: 'Tools' }).hover();
  await page.waitForTimeout(600);
  check('collapsed Tools has a tooltip', (await page.getByRole('tooltip').count()) >= 1 && ((await page.getByRole('tooltip').first().textContent()) ?? '').includes('Tools'), 'the tooltip is missing');
  await page.getByRole('searchbox', { name: 'Search tools' }).fill('notebook');
  await page.waitForTimeout(100);
  check('the page still works collapsed', (await page.locator('.tool-card').count()) === 1, `found ${await page.locator('.tool-card').count()} cards`);
  await page.screenshot({ path: 'e2e/out/tools-collapsed-light.png' });
  await page.close();
}

// (d) a new browser context sees the same pins.
{
  const context = await browser.newContext({ viewport: { width: 1440, height: 1130 } });
  const page = await shoot({ owner: context });
  const pins = page.locator('.side-pins');
  const text = (await pins.textContent()) ?? '';
  // The mock's panel names the Train and Evaluate pins with their short names; Try keeps its title.
  check('new context shows the saved pins', text.includes('Train') && text.includes('Evaluate') && text.includes('Try a model'), `pins are ${text}`);
  check('new context shows the Try pin pressed', (await page.getByRole('button', { name: 'Unpin Try a model' }).getAttribute('aria-pressed')) === 'true', 'the Try pin is not pressed');
  await context.close();
}

// (j) a failing preferences GET still shows the cards with Train pinned; a failing PATCH says so.
{
  const page = await shoot({ failGet: true, quiet: true });
  check('cards show with a failing GET', (await page.locator('.tool-card:not(.tool-card-soon)').count()) === 5, `found ${await page.locator('.tool-card:not(.tool-card-soon)').count()}`);
  check('train pinned with a failing GET', (await page.getByRole('button', { name: 'Unpin Train a model' }).getAttribute('aria-pressed')) === 'true', 'the Train pin is not pressed');
  await page.close();
  prefsStore = {};
  const failing = await shoot({ failPatch: true, quiet: true });
  await failing.getByRole('button', { name: 'Pin Evaluate a model to the side panel' }).click();
  await failing.waitForTimeout(300);
  const alerts = await failing.getByRole('alert').allTextContents();
  check('failing patch says so', alerts.some((t) => t.includes('Could not save the pins.')), `alerts are ${alerts.join(' / ')}`);
  await failing.close();
}

// (i) the keyboard reaches each Open link and pin button, and the focused one has a visible ring.
{
  const page = await shoot({});
  const seen = [];
  for (let i = 0; i < 80; i++) {
    await page.keyboard.press('Tab');
    seen.push(
      await page.evaluate(() => {
        const el = document.activeElement;
        if (!el) return '';
        const style = getComputedStyle(el);
        const ring = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0 ? 'outline' : 'none';
        return `${el.tagName}|${el.getAttribute('aria-label') ?? ''}|${(el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 30)}|${el.getAttribute('href') ?? ''}|${ring}`;
      }),
    );
  }
  const uniq = (rows) => [...new Set(rows.map((s) => s.split('|').slice(0, 4).join('|')))];
  const openLinks = uniq(seen.filter((s) => s.startsWith('A|') && /^Open /.test(s.split('|')[1])));
  check('tab reaches every Open link', openLinks.length === 5, `found ${openLinks.length}: ${openLinks.join(' ; ')}`);
  const pinButtons = uniq(seen.filter((s) => s.startsWith('BUTTON|') && /^(Pin|Unpin) /.test(s.split('|')[1])));
  check('tab reaches every pin button', pinButtons.length === 5, `found ${pinButtons.length}: ${pinButtons.join(' ; ')}`);
  check('focus ring visible', seen.some((s) => s.endsWith('|outline')), 'no focused element showed an outline');
  await page.close();
}

// The Tools page dark at 1280 and 390 (the light ones are made above).
{
  const page = await shoot({ width: 1280, height: 1000, theme: 'dark' });
  await page.screenshot({ path: 'e2e/out/tools-1280-dark.png' });
  await page.close();
}
{
  const page = await shoot({ width: 390, height: 844, theme: 'dark' });
  await page.screenshot({ path: 'e2e/out/tools-390-dark.png' });
  await page.close();
}

// The Train dataset step at /tools/train: the list, the search, the not-ready row, Enter opens the Train page.
{
  const page = await shoot({ path: '/tools/train', datasets: datasetsFixture, quiet: true });
  await page.waitForSelector('a.train-ds-row');
  check('train step lists the two ready rows as links', (await page.locator('a.train-ds-row').count()) === 2, `found ${await page.locator('a.train-ds-row').count()}`);
  check('the processing row is shown but not a link', (await page.locator('.train-ds-row-off').count()) === 1, 'the processing row is missing');
  check('the processing row says why', (await page.getByText('Not ready: processing').count()) === 1, 'the reason is missing');
  await page.getByRole('searchbox', { name: 'Search datasets' }).fill('acceptance');
  await page.waitForTimeout(150);
  check('search narrows the list', (await page.locator('a.train-ds-row').count()) === 1, `found ${await page.locator('a.train-ds-row').count()}`);
  await page.getByRole('searchbox', { name: 'Search datasets' }).fill('');
  await page.waitForTimeout(150);
  await page.locator('a.train-ds-row').first().focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => new URLSearchParams(location.search).get('dataset') === 'ds_1' && new URLSearchParams(location.search).get('version') === 'dsv_1');
  check('enter on a ready row opens the Train tool', page.url().includes('/tools/train'), `url is ${page.url()}`);
  check('the Train tool has its breadcrumb', (await page.locator('.app-header-trail').count()) >= 1, 'the breadcrumb is missing');
  await page.close();
}

// The dataset step at each size in both themes.
for (const [width, height] of [[1440, 1130], [1280, 1000], [390, 844]]) {
  for (const theme of ['light', 'dark']) {
    const page = await shoot({ width, height, theme, path: '/tools/train', datasets: datasetsFixture, quiet: true });
    await page.waitForSelector('a.train-ds-row');
    await page.screenshot({ path: `e2e/out/tools-train-${width}-${theme}.png` });
    await page.close();
  }
}

// The empty, failing and loading states of the dataset step.
{
  const page = await shoot({ path: '/tools/train', datasets: [], quiet: true });
  await page.getByText('Publish a job to make your first dataset.').waitFor();
  await page.screenshot({ path: 'e2e/out/tools-train-empty.png' });
  await page.close();
}
{
  const page = await shoot({ path: '/tools/train', failDatasets: true, quiet: true });
  await page.locator('.train-step-error[role="alert"]').waitFor();
  await page.screenshot({ path: 'e2e/out/tools-train-error.png' });
  await page.close();
}
{
  const page = await shoot({ path: '/tools/train', delayDatasets: 2000, quiet: true });
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'e2e/out/tools-train-loading.png' });
  await page.close();
}

// Copy the final set to e2e/out/833-screens/ (git-ignored).
fs.mkdirSync('e2e/out/833-screens', { recursive: true });
for (const f of fs.readdirSync('e2e/out')) {
  if (/^tools-(1440|1280|390)-(light|dark)\.png$/.test(f) || /^tools-train-(1440|1280|390)-(light|dark)\.png$/.test(f) || /^tools-train-(empty|error|loading)\.png$/.test(f)) {
    fs.copyFileSync(`e2e/out/${f}`, `e2e/out/833-screens/${f}`);
  }
}

console.log('problems:', problems.length ? problems.slice(0, 5) : 'none');
await browser.close();
process.exit(problems.length ? 1 : 0);