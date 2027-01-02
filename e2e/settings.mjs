// The Settings page (#872), in a real browser against a mocked API that keeps the saved preferences: the list and its addresses,
// General in light and dark at 1440, 1280 and 390, Saved and Not saved, the side panel choice kept on the server (and the one-time
// move of what the browser had), the keyboard and its focus ring, and the loading and error states. Screenshots land in
// OUT (default e2e/out), named settings-<state>[-dark].png, for comparing with docs/design/793-settings/mocks/.
//   APP=http://localhost:5520 node e2e/settings.mjs
import { readFileSync, mkdirSync } from 'node:fs';
import { launch } from './browser.mjs';

const APP = process.env.APP ?? 'http://localhost:5173';
const OUT = process.env.OUT ?? 'e2e/out';
mkdirSync(OUT, { recursive: true });
const contract = JSON.parse(readFileSync(new URL('../src/test/fixtures/training-contract.json', import.meta.url), 'utf8'));

const json = (route, body, status = 200) =>
  route.fulfill({ status, contentType: status >= 400 ? 'application/problem+json' : 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });

const browser = await launch();
const problems = [];
const check = (ok, what) => {
  if (!ok) problems.push(what);
  console.log(ok ? 'ok  ' : 'FAIL', what);
};

/** A page on a mocked API. `server.prefs` is what is saved; `server.patches` what was sent; `refuse` makes every save fail; `hang` never answers the load. */
async function open(path, { width = 1440, height = 900, theme = 'light', prefs = { theme }, refuse = false, failLoad = false, hang = false, legacy = null } = {}) {
  const server = { prefs: { ...prefs }, patches: [], refuse, failLoad, hang };
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  page.on('console', (m) => m.type() === 'error' && !/status of (4|5)\d\d/.test(m.text()) && problems.push('console: ' + m.text()));
  await page.addInitScript(([legacyChoice]) => {
    localStorage.setItem('onboarding_done', '1');
    if (legacyChoice) localStorage.setItem('cvf.sidePanel', legacyChoice);
  }, [legacy]);
  await page.route('**/config.json', (r) => json(r, { apiBaseUrl: 'http://api.test' }));
  await page.route('http://api.test/**', async (route) => {
    const url = new URL(route.request().url());
    const p = url.pathname;
    const m = route.request().method();
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (p === '/api/v1/auth/config') return json(route, { mode: 'disabled' });
    if (p === '/api/v1/me') return json(route, { userId: 1, displayName: 'Occiptera Admin', status: 'active' });
    if (p === '/api/v1/me/preferences' && m === 'GET') {
      if (server.hang) return new Promise(() => undefined);
      return server.failLoad ? json(route, { code: 'http.500', detail: 'Down.' }, 500) : json(route, server.prefs);
    }
    if (p === '/api/v1/me/preferences' && m === 'PATCH') {
      const body = JSON.parse(route.request().postData() ?? '{}');
      server.patches.push(body);
      if (server.refuse) return json(route, { code: 'validation.failed', detail: 'No.' }, 422);
      server.prefs = { ...server.prefs, ...body };
      return json(route, server.prefs);
    }
    if (p === '/api/v1/catalog/training-contract') return json(route, contract);
    if (p === '/health/ready') return json(route, { status: 'ready' });
    if (p === '/api/v1/me/notifications') return json(route, { items: [], unreadCount: 0, nextCursor: null });
    if (p === '/api/v1/me/activity') return json(route, { items: [] });
    if (p === '/api/v1/me/job-updates') return route.fulfill({ status: 200, contentType: 'text/event-stream', headers: { 'access-control-allow-origin': '*' }, body: '' });
    if (p === '/api/v1/jobs') return json(route, { items: [], total: 0, nextCursor: null });
    if (p === '/api/v1/datasets') return json(route, { items: [] });
    if (p === '/api/v1/models') return json(route, []);
    if (p === '/api/v1/compute/machines') return json(route, { items: [] });
    return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
  });
  await page.emulateMedia({ colorScheme: theme });
  await page.goto(`${APP}${path}`);
  return { page, server };
}

const settled = async (page) => {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(400);
};

// 1. The pictures of General, in both themes at the three widths.
for (const theme of ['light', 'dark']) {
  const dark = theme === 'dark' ? '-dark' : '';
  for (const [name, width, height] of [['general', 1440, 900], ['general-1280', 1280, 800], ['general-390', 390, 844]]) {
    const { page } = await open('/settings', { width, height, theme });
    await page.getByRole('radiogroup', { name: 'Theme' }).waitFor();
    await settled(page);
    await page.screenshot({ path: `${OUT}/settings-${name}${dark}.png` });
    if (width === 390) {
      const nav = page.getByRole('navigation', { name: 'Settings sections' });
      const box = await nav.evaluate((el) => ({ flow: getComputedStyle(el).flexDirection, scrollW: el.scrollWidth, clientW: el.clientWidth }));
      check(box.flow === 'row', `390 px (${theme}): the list is one row`);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      check(!overflow, `390 px (${theme}): the page does not scroll sideways`);
    }
    await page.close();
  }
}

// 2. The list, the addresses, and what does not belong to the page.
{
  const { page } = await open('/settings');
  await page.getByRole('radiogroup', { name: 'Theme' }).waitFor();
  const nav = page.getByRole('navigation', { name: 'Settings sections' });
  check((await nav.getByRole('link').allTextContents()).join() === 'General,Notifications,Labels' && (await nav.getByRole('link', { name: 'General' }).getAttribute('aria-current')) === 'page', 'the list holds General, Notifications and Labels, and marks General current');
  check((await nav.getByRole('heading', { name: 'Account' }).count()) === 0, 'the Account heading is hidden while it is empty');
  check((await page.getByRole('heading', { level: 1, name: 'Settings' }).count()) === 1, 'one h1, Settings');
  await page.reload();
  await page.getByRole('radiogroup', { name: 'Theme' }).waitFor();
  check(new URL(page.url()).pathname === '/settings', 'a reload keeps the address');
  await page.goto(`${APP}/settings/labels`);
  await page.getByRole('region', { name: 'Label colours' }).waitFor();
  check(new URL(page.url()).pathname === '/settings/labels', 'Labels has its own address');
  await page.goto(`${APP}/settings/machines`);
  await page.getByRole('heading', { level: 1, name: 'Linked Resources' }).waitFor();
  check((await page.getByRole('navigation', { name: 'Settings sections' }).count()) === 0, 'Linked Resources keeps its own address, outside the page');
  await page.close();
}

// 3. Saved, the payload, and the server's answer kept.
{
  const { page, server } = await open('/settings');
  await page.getByRole('radio', { name: 'Dark' }).click();
  await page.getByText('Saved', { exact: true }).waitFor();
  check(JSON.stringify(server.patches) === '[{"theme":"dark"}]', 'the theme is saved at once, with only that key');
  check((await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark', 'the theme is painted');
  await page.getByRole('radio', { name: 'Collapsed' }).click();
  await page.waitForFunction(() => document.querySelector('aside.side')?.classList.contains('collapsed'));
  check(server.patches.at(-1).sidePanel === 'collapsed', 'the side panel choice goes to the server');
  await page.reload();
  await page.waitForFunction(() => document.querySelector('aside.side')?.classList.contains('collapsed'));
  check(true, 'a reload opens the panel as the server has it');
  check((await page.evaluate(() => localStorage.getItem('cvf.sidePanel'))) === null, 'nothing is kept in the browser for the panel');
  await page.getByRole('combobox', { name: 'Where to run first' }).click();
  await page.getByRole('option', { name: 'Cloud GPU' }).click();
  await page.getByText('Saved', { exact: true }).waitFor();
  check(server.patches.at(-1).runFirst === 'cloud', 'Where to run first is saved');
  await page.getByRole('combobox', { name: 'Training preset' }).click();
  const names = await page.getByRole('option').allTextContents();
  check(names.join() === 'Fast,Balanced,Best', `the preset names come from the contract (${names.join()})`);
  await page.getByRole('option', { name: 'Best' }).click();
  await page.getByText('Saved', { exact: true }).waitFor();
  check(JSON.stringify(server.patches.at(-1)) === '{"trainingDefaults":{"preset":"best"}}', 'the preset is saved');
  await page.getByRole('switch', { name: 'Keep the Output closed' }).click();
  await page.waitForTimeout(200);
  check(server.patches.at(-1).terminalDockCollapsed === false, 'the Output switch is saved');
  await page.screenshot({ path: `${OUT}/settings-saved-dark.png` });
  await page.close();
}

// 4. The browser's old choice is used once.
{
  const { page, server } = await open('/settings', { legacy: 'collapsed' });
  await page.waitForFunction(() => document.querySelector('aside.side')?.classList.contains('collapsed'));
  await page.waitForFunction(() => localStorage.getItem('cvf.sidePanel') === null);
  check(JSON.stringify(server.patches) === '[{"sidePanel":"collapsed"}]', 'what the browser had is sent once and then removed ' + JSON.stringify(server.patches));
  await page.close();
}

// 5. Not saved: the old value comes back.
{
  const { page } = await open('/settings', { refuse: true });
  await page.getByRole('radio', { name: 'Dark' }).click();
  await page.getByText('Not saved', { exact: true }).waitFor();
  check(await page.getByRole('radio', { name: 'Light' }).isChecked(), 'a refused change goes back to the old value');
  check((await page.evaluate(() => document.documentElement.dataset.theme)) === 'light', 'and the theme goes back');
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/settings-not-saved.png` });
  await page.close();
}

// 6. Loading and error.
{
  const { page } = await open('/settings', { hang: true });
  await page.getByRole('status', { name: 'Loading your settings' }).waitFor();
  check(true, 'loading: a placeholder in the page, the list stays');
  await page.screenshot({ path: `${OUT}/settings-loading.png` });
  await page.close();
  const failing = await open('/settings', { failLoad: true });
  await failing.page.getByText('Your settings could not be loaded.').waitFor();
  check((await failing.page.getByRole('button', { name: 'Try again' }).count()) === 1, 'error: the message and Try again');
  await failing.page.screenshot({ path: `${OUT}/settings-error.png` });
  await failing.page.close();
}

// 7. The keyboard, and the focus ring.
{
  const { page, server } = await open('/settings');
  await page.getByRole('radiogroup', { name: 'Theme' }).waitFor();
  await page.getByRole('link', { name: 'General' }).focus();
  const ring = async (locator) => locator.evaluate((el) => getComputedStyle(el).outlineStyle !== 'none' && parseFloat(getComputedStyle(el).outlineWidth) >= 2);
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  check(await ring(page.getByRole('link', { name: 'General' })), 'the list entry shows a focus ring');
  const output = page.getByRole('switch', { name: 'Keep the Output closed' });
  await output.focus();
  check(await ring(output), 'the switch shows a focus ring');
  await page.keyboard.press('Space');
  await page.waitForTimeout(300);
  check(server.patches.at(-1)?.terminalDockCollapsed === false, 'Space flips the switch');
  const run = page.getByRole('combobox', { name: 'Where to run first' });
  await run.focus();
  check(await ring(run), 'the select shows a focus ring');
  await page.keyboard.press('Enter');
  await page.getByRole('option', { name: 'The last place I used' }).waitFor();
  await page.waitForTimeout(200);
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(200);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  check(server.patches.at(-1)?.runFirst === 'cloud', 'the select works by keyboard ' + JSON.stringify(server.patches.at(-1)));
  await page.getByRole('radio', { name: 'Light' }).focus();
  check(await ring(page.getByRole('radio', { name: 'Light' })), 'a theme choice shows a focus ring');
  await page.screenshot({ path: `${OUT}/settings-focus.png` });
  await page.close();
}

console.log('problems:', problems.length ? problems.slice(0, 8) : 'none');
await browser.close();
process.exit(problems.length ? 1 : 0);
