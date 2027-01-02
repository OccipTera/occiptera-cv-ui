// Notifications and Labels in Settings (#873), in a real browser against a mocked API that keeps the saved preferences: the table of kinds
// and its boxes saved at once, the browser switch and a refused permission, the label colours (edit, add, remove, reset, the limits and the
// frame), Saved and Not saved, loading and error, the keyboard and the focus ring, and the pictures in both themes at 1440, 1280 and 390.
// Screenshots land in OUT (default e2e/out), named notifications-<state>[-dark].png and labels-<state>[-dark].png, for comparing with
// docs/design/793-settings/mocks/.
//   APP=http://localhost:5540 node e2e/notifications-labels.mjs
import { mkdirSync } from 'node:fs';
import { launch } from './browser.mjs';

const APP = process.env.APP ?? 'http://localhost:5173';
const OUT = process.env.OUT ?? 'e2e/out';
mkdirSync(OUT, { recursive: true });

const json = (route, body, status = 200) =>
  route.fulfill({ status, contentType: status >= 400 ? 'application/problem+json' : 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });

const browser = await launch();
const problems = [];
const check = (ok, what) => {
  if (!ok) problems.push(what);
  console.log(ok ? 'ok  ' : 'FAIL', what);
};

/** `permission` is what the page's Notification says ('granted', 'denied', 'default' with `answer`, or 'none' for no support). */
async function open(path, { width = 1440, height = 900, theme = 'light', prefs = {}, refuse = false, failLoad = false, hang = false, permission = 'default', answer = 'granted' } = {}) {
  const server = { prefs: { theme, ...prefs }, patches: [], refuse };
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  page.on('console', (m) => m.type() === 'error' && !/status of (4|5)\d\d/.test(m.text()) && problems.push('console: ' + m.text()));
  await page.addInitScript(([perm, ans]) => {
    localStorage.setItem('onboarding_done', '1');
    if (perm === 'none') {
      delete window.Notification;
    } else {
      window.Notification = class {
        static permission = perm;
        static requestPermission = async () => {
          window.Notification.permission = ans;
          return ans;
        };
      };
    }
  }, [permission, answer]);
  await page.route('**/config.json', (r) => json(r, { apiBaseUrl: 'http://api.test' }));
  await page.route('http://api.test/**', async (route) => {
    const p = new URL(route.request().url()).pathname;
    const m = route.request().method();
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (p === '/api/v1/auth/config') return json(route, { mode: 'disabled' });
    if (p === '/api/v1/me') return json(route, { userId: 1, displayName: 'Occiptera Admin', status: 'active' });
    if (p === '/api/v1/me/preferences' && m === 'GET') {
      if (hang) return new Promise(() => undefined);
      return failLoad ? json(route, { code: 'http.500', detail: 'Down.' }, 500) : json(route, server.prefs);
    }
    if (p === '/api/v1/me/preferences' && m === 'PATCH') {
      const body = JSON.parse(route.request().postData() ?? '{}');
      server.patches.push(body);
      if (server.refuse) return json(route, { code: 'validation.failed', detail: 'No.' }, 422);
      server.prefs = { ...server.prefs, ...body };
      return json(route, server.prefs);
    }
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
const ring = (locator) => locator.evaluate((el) => getComputedStyle(el).outlineStyle !== 'none' && parseFloat(getComputedStyle(el).outlineWidth) >= 2);

// 1. The pictures, both themes at the three widths.
for (const theme of ['light', 'dark']) {
  const dark = theme === 'dark' ? '-dark' : '';
  for (const [name, width, height] of [['', 1440, 900], ['-1280', 1280, 800], ['-390', 390, 844]]) {
    for (const [page_, path, ready] of [['notifications', '/settings/notifications', 'What to tell you about'], ['labels', '/settings/labels', 'On a frame']]) {
      const { page } = await open(path, { width, height, theme, prefs: { theme, ...(page_ === 'labels' ? { classPalette: ['#ef4444', '#f59e0b', '#22c55e', '#06b6d4', '#3b82f6', '#8b5cf6', '#ec4899', '#84cc16', '#14b8a6', '#f97316'] } : {}) }, permission: 'granted' });
      await page.getByRole('region', { name: ready }).waitFor();
      if (page_ === 'notifications') await page.evaluate(() => localStorage.setItem('cvf.notifyWhenHidden', '1'));
      if (page_ === 'notifications') await page.reload();
      await page.getByRole('region', { name: ready }).waitFor();
      await settled(page);
      await page.screenshot({ path: `${OUT}/${page_}${name}${dark}.png` });
      if (width === 390) {
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
        check(!overflow, `390 px ${page_} (${theme}): the page does not scroll sideways`);
      }
      await page.close();
    }
  }
}

// 2. Notifications: the table, the boxes, the payload.
{
  const { page, server } = await open('/settings/notifications');
  const table = page.getByRole('table');
  await table.waitFor();
  check((await table.getByRole('columnheader').allTextContents()).join() === 'Event,In OccipLab,Browser', 'columns: Event, In OccipLab, Browser (no Email)');
  check((await table.getByRole('rowheader').count()) === 4, 'four rows of work');
  check((await table.getByRole('checkbox', { checked: true }).count()) === 8, 'everything is wanted until the person says otherwise');
  check((await page.getByRole('link', { name: 'Notifications' }).getAttribute('aria-current')) === 'page', 'the list marks Notifications current');
  await page.getByRole('checkbox', { name: 'Evaluate and try, browser' }).click();
  await page.getByText('Saved', { exact: true }).waitFor();
  const sent = server.patches.at(-1).notifications;
  check(Object.keys(sent).length === 8 && sent.evaluation.browser === false && sent.prediction.browser === false && sent.evaluation.bell === true && sent.training.browser === true, 'a box saves every kind, changing only its row and column ' + JSON.stringify(sent.evaluation));
  await page.reload();
  check(!(await page.getByRole('checkbox', { name: 'Evaluate and try, browser' }).isChecked()), 'a reload shows the saved choice');
  await page.getByRole('checkbox', { name: 'Training, in OccipLab' }).click();
  await page.waitForTimeout(300);
  check(server.patches.at(-1).notifications.training.bell === false && server.patches.at(-1).notifications.evaluation.browser === false, 'an earlier choice is kept when another box changes');
  await page.close();
}

// 3. The browser switch: allowed, refused, blocked, and no support.
{
  const { page } = await open('/settings/notifications', { permission: 'default', answer: 'granted' });
  const sw = page.getByRole('switch', { name: 'Browser notifications' });
  await sw.waitFor();
  await sw.click();
  await page.waitForFunction(() => localStorage.getItem('cvf.notifyWhenHidden') === '1');
  check((await sw.getAttribute('aria-checked')) === 'true', 'an allowed permission keeps the switch on');
  await sw.click();
  await page.waitForFunction(() => localStorage.getItem('cvf.notifyWhenHidden') === null);
  check((await sw.getAttribute('aria-checked')) === 'false', 'off again');
  await page.close();
  const refused = await open('/settings/notifications', { permission: 'default', answer: 'denied' });
  await refused.page.getByRole('switch', { name: 'Browser notifications' }).click();
  await refused.page.getByText(/blocked for this site in your browser/).waitFor();
  check((await refused.page.getByRole('switch', { name: 'Browser notifications' }).getAttribute('aria-checked')) === 'false', 'a refused permission turns the switch back, with a message');
  await refused.page.screenshot({ path: `${OUT}/notifications-refused.png` });
  await refused.page.close();
  const blocked = await open('/settings/notifications', { permission: 'denied' });
  await blocked.page.getByText(/Blocked for this site/).waitFor();
  check(true, 'a permission the browser already refused is said in the hint');
  await blocked.page.close();
  const none = await open('/settings/notifications', { permission: 'none' });
  await none.page.getByText('This browser cannot show notifications.').waitFor();
  check(await none.page.getByRole('switch', { name: 'Browser notifications' }).isDisabled(), 'no support: the switch is disabled and says why');
  await none.page.close();
}

// 4. Notifications: Not saved, loading, error.
{
  const { page } = await open('/settings/notifications', { refuse: true });
  await page.getByRole('checkbox', { name: 'Training, in OccipLab' }).click();
  await page.getByText('Not saved', { exact: true }).waitFor();
  check(await page.getByRole('checkbox', { name: 'Training, in OccipLab' }).isChecked(), 'a refused change puts the box back');
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/notifications-not-saved.png` });
  await page.close();
  const loading = await open('/settings/notifications', { hang: true });
  await loading.page.getByRole('status', { name: 'Loading your settings' }).waitFor();
  await loading.page.screenshot({ path: `${OUT}/notifications-loading.png` });
  await loading.page.close();
  const failing = await open('/settings/notifications', { failLoad: true });
  await failing.page.getByText('Your settings could not be loaded.').waitFor();
  check((await failing.page.getByRole('button', { name: 'Try again' }).count()) === 1, 'error: the message and Try again');
  await failing.page.screenshot({ path: `${OUT}/notifications-error.png` });
  await failing.page.close();
}

// 5. Notifications by keyboard, with the focus ring.
{
  const { page, server } = await open('/settings/notifications');
  const box = page.getByRole('checkbox', { name: 'Tracking, in OccipLab' });
  await box.waitFor();
  await page.keyboard.press('Tab');
  await box.focus();
  check(await ring(box), 'a box shows a focus ring');
  await page.keyboard.press('Space');
  await page.waitForTimeout(300);
  check(server.patches.at(-1)?.notifications?.tracking?.bell === false, 'Space flips the box');
  await page.keyboard.press('Tab');
  check((await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))) === 'Tracking, browser', 'Tab moves to the next box of the row');
  const sw = page.getByRole('switch', { name: 'Browser notifications' });
  await sw.focus();
  check(await ring(sw), 'the switch shows a focus ring');
  await page.screenshot({ path: `${OUT}/notifications-focus.png` });
  await page.close();
}

// 6. Labels.
{
  const { page, server } = await open('/settings/labels', { prefs: { classPalette: ['#ef4444', '#f59e0b', '#22c55e'] } });
  const list = page.getByRole('list', { name: 'Label colours' });
  await list.waitFor();
  check((await list.getByRole('listitem').count()) === 3, 'three colours, in order');
  check((await list.getByText('#f59e0b').count()) === 1, 'each colour shows its value as text');
  const box = async (name) => page.locator('.settings-box b', { hasText: name }).evaluate((el) => getComputedStyle(el).backgroundColor);
  check((await box('car')) === 'rgb(239, 68, 68)' && (await box('truck')) === 'rgb(245, 158, 11)' && (await box('van')) === 'rgb(34, 197, 94)' && (await box('taxi')) === 'rgb(239, 68, 68)', 'the frame shows the list in order, wrapping');
  await page.getByRole('button', { name: 'Add a colour' }).click();
  await page.getByText('Saved', { exact: true }).waitFor();
  check(server.patches.at(-1).classPalette.length === 4, 'Add a colour saves four colours');
  check((await box('taxi')) === 'rgb(6, 182, 212)', 'the frame follows the list at once');
  await page.getByRole('button', { name: 'Remove colour 1' }).click();
  await page.waitForTimeout(300);
  check(JSON.stringify(server.patches.at(-1).classPalette) === '["#f59e0b","#22c55e","#06b6d4"]', 'Remove saves the rest ' + JSON.stringify(server.patches.at(-1)));
  // An edited colour is saved once, when the picker settles.
  const before = server.patches.length;
  await page.getByLabel('Colour 2', { exact: true }).evaluate((el) => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    set.call(el, '#123abc');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.waitForTimeout(200);
  check(server.patches.length === before, 'nothing is saved while the picker is still open');
  check((await page.getByRole('list', { name: 'Label colours' }).getByText('#123abc').count()) === 1, 'but the value follows the picker');
  await page.getByLabel('Colour 2', { exact: true }).evaluate((el) => el.dispatchEvent(new Event('change', { bubbles: true })));
  await page.waitForTimeout(300);
  check(server.patches.length === before + 1 && server.patches.at(-1).classPalette[1] === '#123abc', 'it is saved once, when the picker settles');
  // Reset after a question.
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Reset label colours' });
  await dialog.waitFor();
  await page.screenshot({ path: `${OUT}/labels-reset.png` });
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  check(server.patches.length === before + 1, 'Cancel changes nothing');
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await dialog.getByRole('button', { name: 'Reset colours' }).click();
  await page.waitForTimeout(300);
  check(server.patches.at(-1).classPalette.length === 10, 'Reset goes back to the ten standard colours');
  await page.close();
}

// 7. Labels: the limits, Not saved, loading and error, the keyboard.
{
  const full = Array.from({ length: 32 }, (_, i) => '#' + (0x100000 + i * 0x050403).toString(16).padStart(6, '0'));
  const { page } = await open('/settings/labels', { prefs: { classPalette: full } });
  await page.getByRole('list', { name: 'Label colours' }).waitFor();
  check(await page.getByRole('button', { name: 'Add a colour' }).isDisabled(), '32 colours: Add is disabled');
  await page.screenshot({ path: `${OUT}/labels-32.png` });
  await page.close();
  const one = await open('/settings/labels', { prefs: { classPalette: ['#ef4444'] } });
  await one.page.getByRole('list', { name: 'Label colours' }).waitFor();
  check(await one.page.getByRole('button', { name: 'Remove colour 1' }).isDisabled(), '1 colour: Remove is disabled');
  await one.page.close();
  const refused = await open('/settings/labels', { prefs: { classPalette: ['#ef4444', '#22c55e'] }, refuse: true });
  await refused.page.getByRole('button', { name: 'Remove colour 1' }).click();
  await refused.page.getByText('Not saved', { exact: true }).waitFor();
  check((await refused.page.getByRole('list', { name: 'Label colours' }).getByRole('listitem').count()) === 2, 'a refused change puts the colours back');
  await refused.page.close();
  const loading = await open('/settings/labels', { hang: true });
  await loading.page.getByRole('status', { name: 'Loading your settings' }).waitFor();
  await loading.page.close();
  const failing = await open('/settings/labels', { failLoad: true });
  await failing.page.getByText('Your settings could not be loaded.').waitFor();
  await failing.page.close();
  const { page: kb, server } = await open('/settings/labels', { prefs: { classPalette: ['#ef4444', '#22c55e'] } });
  await kb.getByRole('button', { name: 'Reset', exact: true }).waitFor();
  await kb.getByRole('button', { name: 'Reset', exact: true }).focus();
  check(await ring(kb.getByRole('button', { name: 'Reset', exact: true })), 'Reset shows a focus ring');
  await kb.keyboard.press('Tab');
  await kb.keyboard.press('Enter');
  await kb.waitForTimeout(300);
  check(server.patches.at(-1)?.classPalette?.length === 3, 'Add a colour works by keyboard');
  const swatch = kb.getByLabel('Colour 1', { exact: true });
  await swatch.focus();
  check(await ring(swatch), 'a colour shows a focus ring');
  const remove = kb.getByRole('button', { name: 'Remove colour 2' });
  await remove.focus();
  check(await ring(remove), 'Remove shows a focus ring');
  await kb.screenshot({ path: `${OUT}/labels-focus.png` });
  await kb.close();
}

console.log('problems:', problems.length ? problems.slice(0, 8) : 'none');
await browser.close();
process.exit(problems.length ? 1 : 0);
