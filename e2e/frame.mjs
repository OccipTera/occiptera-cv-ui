// The frame (#782): the side panel open and collapsed, the header with the page's name and action, in light and dark at 1440 px, and at 390 px.
// The API is mocked from the app's own fixtures. Checks the things a picture cannot say (one h1, the current item, the remembered choice,
// the collapsed start on Annotate, tooltips) and saves e2e/out/frame-<state>-<theme>.png to compare with docs/design/782-home-and-side-panel/mocks.
import { launch } from './browser.mjs';
import fs from 'node:fs';

const FIX = new URL('../src/test/fixtures/', import.meta.url);
const fx = (name) => JSON.parse(fs.readFileSync(new URL(name, FIX), 'utf8'));
const APP = process.env.APP ?? 'http://localhost:5173';
const list = fx('jobs-list.json');
const json = (route, body, status = 200, headers = {}) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });
const machine = { machineId: 'm1', name: 'DESKTOP-KS3MBKD', os: 'windows', connectorVersion: '1.0', online: true, status: 'online', gpus: [{ name: 'RTX 3090', vramMb: 24576, freeVramMb: 9000 }] };

const browser = await launch();
const failures = [];
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failures.push(what);
};

async function open(viewport, theme) {
  const page = await browser.newPage({ viewport });
  await page.addInitScript(() => localStorage.setItem('onboarding_done', '1'));
  page.on('pageerror', (e) => failures.push('pageerror: ' + e.message));
  await page.emulateMedia({ colorScheme: theme });
  await page.route('**/config.json', (r) => json(r, { apiBaseUrl: 'http://api.test' }));
  await page.route('http://api.test/**', async (route) => {
    const url = new URL(route.request().url());
    const p = url.pathname;
    const m = route.request().method();
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (p === '/api/v1/auth/config') return json(route, { mode: 'disabled' });
    if (p === '/api/v1/me') return json(route, { userId: 1, displayName: 'Occiptera Admin', status: 'active' });
    if (p === '/api/v1/me/preferences') return json(route, {});
    if (p === '/api/v1/me/notifications') return json(route, { items: [], unreadCount: 0, nextCursor: null });
    if (p === '/api/v1/me/activity') return json(route, { items: [] });
    if (p === '/api/v1/jobs' && m === 'GET') return json(route, { ...list, nextCursor: null });
    if (p === '/api/v1/jobs/1001' && m === 'GET') return json(route, fx('job-workspace-annotated.json'), 200, { etag: '"x"' });
    if (p === '/api/v1/datasets') return json(route, { items: [{ datasetId: 'ds_1', name: 'witchter_failed_data', createdAt: '2026-11-18T10:00:00+00:00', updatedAt: '2026-11-18T10:00:00+00:00', sourceJobIds: ['1001'], versionCount: 1, newestVersion: { name: 'v1' }, frameCount: 492, classCounts: {}, outputsCount: 0 }] });
    if (p === '/api/v1/models') return json(route, [{ runId: 'train-1', jobId: '1001', datasetId: 'ds_1', datasetName: 'Street cars', versionId: 'dsv_1', versionName: 'v1', versionNumber: 1, modelId: 'yolo26n', startedAt: '2026-11-19T10:00:00+00:00', finishedAt: '2026-11-19T11:00:00+00:00', finalMetrics: { map50: 0.89 } }]);
    if (p === '/api/v1/compute/machines') return json(route, { items: [machine] });
    if (p.endsWith('/runs')) return json(route, { items: [] });
    if (p.endsWith('/logs')) return json(route, { items: [], hasOlder: false, source: 'live' });
    if (p.endsWith('/events') || p.endsWith('/job-updates')) return json(route, { code: 'http.503' }, 503);
    return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
  });
  return page;
}
const settle = async (page) => {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(500);
};

for (const theme of ['light', 'dark']) {
  const suffix = theme === 'dark' ? '-dark' : '';
  const page = await open({ width: 1440, height: 900 }, theme);
  await page.goto(`${APP}/jobs`);
  await settle(page);
  check((await page.locator('h1').count()) === 1, `${theme}: one h1 on Jobs`);
  check(await page.locator('.app-header h1', { hasText: 'Jobs' }).count() === 1, `${theme}: the h1 is in the header`);
  check((await page.locator('aside[aria-label="Navigation"] a[aria-current="page"]').innerText()).includes('Jobs'), `${theme}: Jobs is the current item`);
  check((await page.locator('aside[aria-label="Navigation"]').boundingBox()).width === 252, `${theme}: the open panel is 252 px`);
  check((await page.locator('.app-header').boundingBox()).height === 56, `${theme}: the header is 56 px`);
  check(await page.getByRole('button', { name: 'New job' }).locator('xpath=ancestor::header[contains(@class,"app-header")]').count() === 1, `${theme}: the main action is in the header`);
  await page.screenshot({ path: `e2e/out/frame-open${suffix}.png` });
  await page.goto(`${APP}/`);
  await settle(page);
  check(await page.locator('.app-header .app-header-title', { hasText: 'Home' }).count() === 1, `${theme}: the header says Home on Home`);
  await page.screenshot({ path: `e2e/out/frame-home-open${suffix}.png` });

  await page.getByRole('button', { name: 'Collapse the side panel' }).click();
  await page.waitForTimeout(200);
  check((await page.locator('aside[aria-label="Navigation"]').boundingBox()).width === 60, `${theme}: the collapsed panel is 60 px`);
  check(await page.evaluate(() => localStorage.getItem('cvf.sidePanel')) === 'collapsed', `${theme}: the choice is remembered`);
  await page.locator('aside[aria-label="Navigation"] a[aria-label="Datasets"]').hover();
  await page.waitForTimeout(700);
  check(await page.getByRole('tooltip').innerText().then((t) => t.includes('Datasets')).catch(() => false), `${theme}: a collapsed icon has a tooltip`);
  await page.mouse.move(700, 500);
  await page.screenshot({ path: `e2e/out/frame-collapsed${suffix}.png` });
  await page.reload();
  await settle(page);
  check((await page.locator('aside[aria-label="Navigation"]').boundingBox()).width === 60, `${theme}: a reload keeps it collapsed`);

  await page.goto(`${APP}/jobs/1001/annotate`);
  await settle(page);
  check((await page.locator('aside[aria-label="Navigation"]').boundingBox()).width === 60, `${theme}: Annotate starts collapsed`);
  await page.getByRole('button', { name: 'Expand the side panel' }).click();
  await page.goto(`${APP}/`);
  await settle(page);
  check(await page.evaluate(() => localStorage.getItem('cvf.sidePanel')) === 'collapsed', `${theme}: opening it on Annotate did not change what is remembered`);
  await page.evaluate(() => localStorage.setItem('cvf.sidePanel', 'open'));
  await page.goto(`${APP}/jobs/1001/annotate`);
  await settle(page);
  check((await page.locator('aside[aria-label="Navigation"]').boundingBox()).width === 60, `${theme}: Annotate starts collapsed even when the choice is open`);
  check(await page.evaluate(() => localStorage.getItem('cvf.sidePanel')) === 'open', `${theme}: and the choice is still open`);
  await page.screenshot({ path: `e2e/out/frame-annotate${suffix}.png` });
  await page.close();
}

const narrow = await open({ width: 390, height: 844 }, 'light');
await narrow.goto(`${APP}/`);
await settle(narrow);
check((await narrow.locator('aside[aria-label="Navigation"]').boundingBox()).width === 60, 'narrow: the panel starts collapsed under 1000 px');
check(await narrow.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'narrow: the page does not scroll sideways');
await narrow.screenshot({ path: 'e2e/out/frame-narrow.png' });
await narrow.goto(`${APP}/jobs`);
await settle(narrow);
check(await narrow.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'narrow: Jobs does not scroll sideways');
await narrow.screenshot({ path: 'e2e/out/frame-narrow-jobs.png' });

// Search from the panel and from Ctrl K; the account menu.
const wide = await open({ width: 1440, height: 900 }, 'light');
await wide.goto(`${APP}/`);
await settle(wide);
await wide.getByRole('button', { name: 'Search' }).click();
check(await wide.getByRole('option', { name: /^Home$/ }).count() === 1 && await wide.getByRole('option', { name: /Linked Resources/ }).count() === 1, 'search from the panel lists Home and Linked Resources');
await wide.keyboard.press('Escape');
await wide.keyboard.press('Control+k');
check(await wide.getByRole('dialog').count() === 1, 'Ctrl K opens search');
await wide.keyboard.press('Escape');
await wide.getByRole('button', { name: /^Account:/ }).click();
await wide.waitForTimeout(300);
check(await wide.getByRole('menuitem', { name: 'Match my device' }).count() === 1, 'the account menu keeps Match my device');
await wide.screenshot({ path: 'e2e/out/frame-account-menu.png' });
await wide.keyboard.press('Escape');
await wide.keyboard.press('Tab');
await browser.close();
if (failures.length) {
  console.log('problems:', failures.join('; '));
  process.exit(1);
}
console.log('problems: none');
