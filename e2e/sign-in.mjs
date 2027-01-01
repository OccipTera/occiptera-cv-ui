// The sign-in page (#780) against the approved mock: the five screens in both themes at 1440x900 and 390x844,
// the SVG boxes' on-screen rects matching the mock's at four widths, the picture never requested below 860 px,
// no animations under reduced motion, no page errors and no sideways scroll at 390 px. Files land in e2e/out/.
import { launch } from './browser.mjs';

const APP = process.env.APP ?? 'http://localhost:5173';
const MOCK = new URL('../../../docs/design/780-sign-in-page/mocks/sign-in.html', import.meta.url);
const problems = [];

const browser = await launch();

async function open(width, height, theme) {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.emulateMedia({ colorScheme: theme });
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  return page;
}

const settle = async (page) => {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(300);
};

// a) the app's page through the harness, and b) the mock itself, at the five states in both themes and both sizes.
for (const theme of ['light', 'dark']) {
  for (const width of [1440, 390]) {
    const height = width === 1440 ? 900 : 844;
    const page = await open(width, height, theme);
    await page.goto(`${APP}/e2e/sign-in-harness.html?theme=${theme}&providers=github,google,microsoft`);
    await settle(page);
    await page.screenshot({ path: `e2e/out/sign-in-start-${width}-${theme}.png` });
    await page.getByRole('button', { name: 'Continue with email' }).click();
    await page.waitForTimeout(200);
    await page.screenshot({ path: `e2e/out/sign-in-email-${width}-${theme}.png` });
    await page.getByRole('button', { name: 'Back to all options' }).click();
    await page.getByRole('button', { name: 'Continue with GitHub' }).click();
    await page.waitForTimeout(200);
    await page.screenshot({ path: `e2e/out/sign-in-connecting-${width}-${theme}.png` });
    await page.getByRole('button', { name: 'Cancel' }).click();
    await page.waitForTimeout(200);
    await page.screenshot({ path: `e2e/out/sign-in-cancelled-${width}-${theme}.png` });
    await page.goto(`${APP}/e2e/sign-in-harness.html?theme=${theme}&providers=github,google,microsoft&linked=1`);
    await settle(page);
    await page.screenshot({ path: `e2e/out/sign-in-linked-${width}-${theme}.png` });
    await page.close();

    const mockPage = await open(width, height, theme);
    for (const [state, via] of [['start', 'GitHub'], ['email', 'GitHub'], ['connecting', 'GitHub'], ['cancelled', 'GitHub'], ['linked', 'Google']]) {
      await mockPage.goto(`${MOCK}?theme=${theme}&state=${state}&via=${via}`);
      await settle(mockPage);
      await mockPage.screenshot({ path: `e2e/out/mock-sign-in-${state}-${width}-${theme}.png` });
    }
    await mockPage.close();
  }
}

// c) the real app: the Start screen shows Google, Microsoft, Facebook and email, and no GitHub.
for (const theme of ['light', 'dark']) {
  for (const width of [1440, 390]) {
    const height = width === 1440 ? 900 : 844;
    const page = await open(width, height, theme);
    await page.route('**/config.json', (r) =>
      r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ apiBaseUrl: 'http://api.test' }) }),
    );
    await page.route('http://api.test/**', async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === '/api/v1/auth/config') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ mode: 'oidc', authority: 'https://login.microsoftonline.com/test-tenant', clientId: 'test', scopes: [] }),
        });
      }
      return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ code: 'http.404', detail: 'not mocked ' + url.pathname }) });
    });
    await page.goto(`${APP}/`);
    await settle(page);
    await page.waitForTimeout(300);
    await page.screenshot({ path: `e2e/out/sign-in-app-${width}-${theme}.png` });
    await page.close();
  }
}

// d) the checks that push to problems.
// The SVG boxes' on-screen rects match the mock's at four widths.
for (const width of [860, 1280, 1440, 1920]) {
  const rects = async (page, selector) =>
    page.evaluate((sel) => [...document.querySelectorAll(sel)].map((r) => { const b = r.getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; }), selector);
  const mockPage = await open(width, 900, 'light');
  await mockPage.goto(`${MOCK}?theme=light&state=start`);
  await settle(mockPage);
  const mockRects = await rects(mockPage, 'g.box > rect:first-child');
  await mockPage.close();
  const appPage = await open(width, 900, 'light');
  await appPage.goto(`${APP}/e2e/sign-in-harness.html?theme=light&providers=github,google,microsoft`);
  await settle(appPage);
  const appRects = await rects(appPage, 'g.auth-box > rect:first-child');
  await appPage.close();
  if (mockRects.length !== 7 || appRects.length !== 7) {
    problems.push(`boxes at ${width}: mock ${mockRects.length}, app ${appRects.length}`);
    continue;
  }
  for (let i = 0; i < 7; i++) {
    const [mx, my, mw, mh] = mockRects[i];
    const [ax, ay, aw, ah] = appRects[i];
    if (Math.abs(mx - ax) > 1 || Math.abs(my - ay) > 1 || Math.abs(mw - aw) > 1 || Math.abs(mh - ah) > 1) {
      problems.push(`box ${i} at ${width}: mock ${mx},${my},${mw},${mh} app ${ax},${ay},${aw},${ah}`);
    }
  }
}

// The column sits where the mock's does on every screen: its headings, text, buttons and field, within 1 px.
const column = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('main h1, main p, main button, main input, main [role="alert"], main img')]
      .map((el) => el.getBoundingClientRect())
      .filter((b) => b.width > 0)
      .map((b) => [b.x, b.y, b.width, b.height].map(Math.round)),
  );
const steps = {
  start: [],
  email: ['Continue with email'],
  connecting: ['Continue with GitHub'],
  cancelled: ['Continue with GitHub', 'Cancel'],
  linked: [],
};
for (const [width, height] of [[1440, 900], [390, 844]]) {
  for (const [state, clicks] of Object.entries(steps)) {
    const mockPage = await open(width, height, 'light');
    await mockPage.goto(`${MOCK}?theme=light&state=${state}&via=${state === 'linked' ? 'Google' : 'GitHub'}`);
    await settle(mockPage);
    const expected = await column(mockPage);
    await mockPage.close();
    const appPage = await open(width, height, 'light');
    await appPage.goto(`${APP}/e2e/sign-in-harness.html?theme=light&providers=github,google,microsoft${state === 'linked' ? '&linked=1' : ''}`);
    await settle(appPage);
    for (const name of clicks) await appPage.getByRole('button', { name }).click();
    await appPage.waitForTimeout(200);
    const actual = await column(appPage);
    await appPage.close();
    const off =
      expected.length !== actual.length || expected.some((box, i) => box.some((value, j) => Math.abs(value - actual[i][j]) > 1));
    if (off) problems.push(`${state} at ${width}: mock ${JSON.stringify(expected)} app ${JSON.stringify(actual)}`);
  }
}

// At 390 px the picture is never requested, there is no sideways scroll, and under reduced motion nothing animates.
const narrow = await open(390, 844, 'light');
const artwork = [];
// The image bytes must never be requested at 390 px. The dev server's module wrapper for the import
// (`cells-artwork.jpg?import`, a JS module, not the picture) is not an image request.
narrow.on('request', (r) => { const u = r.url(); if (u.includes('cells-artwork') && !u.includes('?import')) artwork.push(u); });
await narrow.goto(`${APP}/e2e/sign-in-harness.html?theme=light&providers=github,google,microsoft`);
await settle(narrow);
if (artwork.length) problems.push('cells-artwork requested at 390 px: ' + artwork.join(', '));
const imgs = await narrow.evaluate(() => document.querySelectorAll('img[src*="cells-artwork"]').length);
if (imgs) problems.push(`${imgs} cells-artwork <img> at 390 px`);
const scroll = await narrow.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
if (scroll[0] > scroll[1]) problems.push(`horizontal scroll at 390 px: ${scroll[0]} > ${scroll[1]}`);
const animations = await narrow.evaluate(() => document.getAnimations().length);
if (animations !== 0) problems.push(`${animations} animations under reduced motion`);
await narrow.close();

console.log('problems:', problems.length ? problems.slice(0, 10) : 'none');
await browser.close();
process.exit(problems.length ? 1 : 0);
