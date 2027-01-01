// The Datasets search box at 1366x768 and 1440x900, light and dark: the wrapper is at least 240 px
// wide, the inner input does not clip its placeholder (scrollWidth <= clientWidth), and the page does
// not scroll sideways. The API is mocked here (the app's config.json is pointed at http://api.test,
// which this script answers), so no backend and no sign-in are needed; the app must be running
// (APP, default http://localhost:5173). Run with: node e2e/datasets-search.mjs. Files land in
// e2e/out/datasets-search-<width>-<theme>.png.
import { launch } from './browser.mjs';

const APP = process.env.APP ?? 'http://localhost:5173';
const problems = [];
const browser = await launch();

const json = (route, body, status = 200, headers = {}) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });

// Three datasets, the same as e2e/datasets-size.mjs: the search box is checked against a populated page.
const datasets = [
  { datasetId: 'ds_1', name: 'Downtown intersection footage', createdAt: '2026-11-18T10:00:00+00:00', updatedAt: '2026-12-09T10:00:00+00:00', sourceJobIds: ['1001'], sourceVideo: 'downtown-intersection-clip.mp4', jobDeleted: false, versionCount: 1, newestVersion: { versionId: 'dsv_1', jobId: '1001', datasetId: 'ds_1', number: 1, name: 'v1', state: 'ready', createdAt: '2026-11-18T10:00:00+00:00' }, frameCount: 353, classCounts: { car: 280, bus: 73 }, outputsCount: 1, sizeBytes: 1572864 },
  { datasetId: 'ds_2', name: 'Harbour boats at dawn footage', createdAt: '2026-11-20T10:00:00+00:00', updatedAt: '2026-12-08T10:00:00+00:00', sourceJobIds: ['1002'], sourceVideo: 'harbour-boats-dawn-clip.mp4', jobDeleted: false, versionCount: 1, newestVersion: { versionId: 'dsv_2', jobId: '1002', datasetId: 'ds_2', number: 1, name: 'v1', state: 'ready', createdAt: '2026-11-20T10:00:00+00:00' }, frameCount: 90, classCounts: { boat: 90 }, outputsCount: 1, sizeBytes: 2684354560 },
  { datasetId: 'ds_3', name: 'Warehouse shelves empty footage', createdAt: '2026-11-22T10:00:00+00:00', updatedAt: '2026-12-07T10:00:00+00:00', sourceJobIds: ['1003'], sourceVideo: 'warehouse-shelves-empty-clip.mp4', jobDeleted: false, versionCount: 1, newestVersion: { versionId: 'dsv_3', jobId: '1003', datasetId: 'ds_3', number: 1, name: 'v1', state: 'ready', createdAt: '2026-11-22T10:00:00+00:00' }, frameCount: 120, classCounts: { shelf: 120 }, outputsCount: 0, sizeBytes: null },
];

const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));

await page.route('**/config.json', (r) => json(r, { apiBaseUrl: 'http://api.test' }));
await page.route('http://api.test/**', async (route) => {
  const url = new URL(route.request().url());
  const p = url.pathname;
  const m = route.request().method();
  if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
  if (p === '/api/v1/auth/config') return json(route, { mode: 'disabled' });
  if (p === '/api/v1/me') return json(route, { userId: 1, displayName: 'Test User', status: 'active' });
  if (p === '/api/v1/me/preferences') return json(route, {});
  if (p === '/health/ready') return json(route, { status: 'ready' });
  if (p === '/api/v1/me/notifications') return json(route, { items: [], unreadCount: 0, nextCursor: null });
  if (p === '/api/v1/me/activity') return json(route, { items: [] });
  if (p === '/api/v1/datasets') return json(route, { items: datasets });
  if (p === '/api/v1/runs') return json(route, { items: [], nextCursor: null });
  return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
});

const expect = (ok, what) => {
  if (!ok) problems.push(what);
};

for (const width of [1366, 1440]) {
  await page.setViewportSize({ width, height: width === 1366 ? 768 : 900 });
  for (const theme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: theme });
    await page.goto(`${APP}/datasets`);
    await page.waitForLoadState('networkidle').catch(() => undefined);
    await page.waitForTimeout(600);

    // The search box wrapper is at least 240 px wide and the inner input does not clip.
    const wrapper = await page.locator('.input.datasets-search').boundingBox();
    expect(wrapper !== null, `${width} ${theme}: no .input.datasets-search wrapper found`);
    expect(wrapper && wrapper.width >= 240, `${width} ${theme}: the search wrapper is ${wrapper ? Math.round(wrapper.width) : 0} px wide, expected >= 240`);
    const inner = await page.locator('.input.datasets-search input[type=search]').evaluate((el) => ({ scrollWidth: el.scrollWidth, clientWidth: el.clientWidth }));
    expect(inner.scrollWidth <= inner.clientWidth, `${width} ${theme}: the search input clips its content (${inner.scrollWidth} > ${inner.clientWidth})`);

    // The page does not scroll sideways.
    const scroll = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
    expect(scroll.scrollWidth <= scroll.clientWidth, `${width} ${theme}: the page scrolls sideways (${scroll.scrollWidth} > ${scroll.clientWidth})`);

    // The search narrows the list: every dataset is there at first, and typing keeps only the match.
    expect(await page.locator('table.ds-table tbody tr').count() === datasets.length, `${width} ${theme}: expected ${datasets.length} rows, found ${await page.locator('table.ds-table tbody tr').count()}`);
    await page.getByRole('searchbox', { name: 'Search datasets' }).fill('Harbour');
    await page.waitForTimeout(200);
    expect(await page.locator('table.ds-table tbody tr').count() === 1, `${width} ${theme}: the search did not narrow the list`);
    expect((await page.getByRole('complementary', { name: 'Preview' }).textContent()).includes('Harbour boats at dawn footage'), `${width} ${theme}: the preview did not follow the search`);
    await page.getByRole('searchbox', { name: 'Search datasets' }).fill('');
    await page.waitForTimeout(200);

    await page.screenshot({ path: `e2e/out/datasets-search-${width}-${theme}.png` });
  }
}

await browser.close();
console.log(problems.length ? `problems:\n${problems.join('\n')}` : 'problems: none');
process.exit(problems.length ? 1 : 0);