// Real-browser check of the Review step's two views: the zoom limits on All frames, and the selection and marks on Flagged.
// Mocks the API with the app's own contract fixtures (no backend, no sign-in), like flow.mjs.
import { launch } from './browser.mjs';
import fs from 'node:fs';
import path from 'node:path';

const FIX = new URL('../src/test/fixtures/', import.meta.url);
const fx = (name) => JSON.parse(fs.readFileSync(new URL(name, FIX), 'utf8'));

// Four pending flagged frames (the shapes flow.mjs uses for the Fix step).
const issues = [
  { frameId: '000010', fileName: '000010.jpg', errors: ['obj1: large center jump'], warnings: [], status: 'pending' },
  { frameId: '000020', fileName: '000020.jpg', errors: ['obj1: empty mask'], warnings: [], status: 'pending' },
  { frameId: '000030', fileName: '000030.jpg', errors: ['obj1: large center jump'], warnings: [], status: 'pending' },
  { frameId: '000040', fileName: '000040.jpg', errors: ['obj1: empty mask'], warnings: [], status: 'pending' },
];
const state = { issues, patches: [], paginate: false };
const summary = () => ({ totalFrames: 90, goodFrames: 86, flaggedFrames: 4 });

// A workspace whose workflow opens Review with four frames waiting for a decision.
const workspace = () => {
  const w = fx('job-workspace-annotated.json');
  w.video = { fileName: 'clip.webm', width: 1280, height: 720, fps: 30, frameCount: 90 };
  w.media = { videoUrl: '/api/v1/jobs/1001/video', thumbnailUrl: null };
  w.workflow = {
    steps: { annotate: 'done', track: 'done', review: 'attention', publish: 'attention', dataset: 'locked' }, unlockedUpTo: 'publish', trackingOutOfDate: false,
    objectsTotal: 1, objectsTracked: 1, objectsToTrack: 0, flaggedPending: 4, versions: 0, publishBlockers: [],
  };
  w.quality = { summary: summary(), issues: state.issues };
  return w;
};

const json = (route, body, status = 200, headers = {}) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });

const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1800, height: 1150 } });
await page.addInitScript(() => localStorage.setItem('onboarding_done', '1'));
const problems = [];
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
  if (p === '/api/v1/me/notifications') return json(route, { items: [], unreadCount: 0, nextCursor: null });
  if (p === '/api/v1/me/activity') return json(route, { items: [], recent: [], activitySeenAt: null });
  if (p === '/health/ready') return json(route, { status: 'ready' });
  if (p === '/api/v1/jobs' && m === 'GET') return json(route, { items: [], total: 0, nextCursor: null });
  if (p === '/api/v1/jobs/1001' && m === 'GET') return json(route, workspace(), 200, { etag: '"x"' });
  // The pictures (review frame, Fix thumbnails and preview) all read through the signed-in content route.
  if (p === '/api/v1/jobs/1001/dataset/files/content') return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'image/png' }, body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64') });
  // Review: the batch route answers a window of frames at once (picture, tracked boxes, saved edits).
  if (p === '/api/v1/jobs/1001/review/frames') {
    const from = Number(url.searchParams.get('from') ?? 0);
    const count = Number(url.searchParams.get('count') ?? 32);
    const frames = Array.from({ length: Math.min(count, 90 - from) }, (_, n) => ({
      frame: from + n,
      imageUrl: '/api/v1/jobs/1001/dataset/files/content?path=previews/000000.jpg',
      boxes: [{ objectId: 1, bbox: [100, 80, 200, 140] }],
      overrides: {},
    }));
    return json(route, { frames });
  }
  if (p.startsWith('/api/v1/jobs/1001/review/frames/')) return json(route, { frame: Number(p.split('/').pop()), imageUrl: '/api/v1/jobs/1001/dataset/files/content?path=previews/000000.jpg', boxes: [{ objectId: 1, bbox: [100, 80, 200, 140] }], overrides: {} });
  // Fix: the flagged list. The PATCH handler updates the mock state so the next GET shows the new status.
  if (p === '/api/v1/jobs/1001/quality-issues' && m === 'GET') {
    const status = url.searchParams.get('status');
    const all = status && status !== 'all' ? state.issues.filter((i) => i.status === status) : state.issues;
    if (!state.paginate) return json(route, { items: all, summary: summary(), total: all.length, nextCursor: null });
    // Section C: the answer pages, 15 frames per page; the cursor is the offset, read back from the query.
    const cursor = url.searchParams.get('cursor');
    const start = cursor ? Number(cursor) : 0;
    const items = all.slice(start, start + 15);
    const next = start + 15 < all.length ? String(start + 15) : null;
    return json(route, { items, summary: summary(), total: all.length, nextCursor: next });
  }
  if (p === '/api/v1/jobs/1001/quality-issues' && m === 'PATCH') {
    const body = route.request().postDataJSON();
    state.patches.push(body);
    const target = { 'mark-reannotated': 'reannotated', accept: 'accepted', ignore: 'ignored', 'mark-not-visible': 'not_visible', restore: 'pending' }[body.action];
    for (const i of state.issues) if (body.frameIds?.includes(i.frameId) && target) i.status = target;
    return json(route, { action: body.action, applied: body.frameIds ?? [], skipped: [] });
  }
  if (p.endsWith('/logs')) return json(route, { items: [], hasOlder: false, source: 'live' });
  if (p.endsWith('/events') || p.endsWith('/job-updates')) return json(route, { code: 'http.503' }, 503);
  return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
});

const fail = [];
const check = (ok, what) => { console.log(ok ? 'PASS' : 'FAIL', what); if (!ok) fail.push(what); };
const zoomLabel = () => page.locator('.review-zoom-level').innerText();
const zoomOutDisabled = () => page.getByRole('button', { name: 'Zoom out' }).isDisabled();

// ---------------------------------------------------------------------------
// A. Review, All frames: zoom starts at 100%, the wheel raises it, and it floors at 100%.
// ---------------------------------------------------------------------------
await page.goto((process.env.APP ?? 'http://localhost:5173') + '/jobs/1001/review?filter=all');
await page.waitForSelector('.review-image-stage', { timeout: 15000 });
await page.waitForFunction(() => document.querySelector('.review-preview')?.getAttribute('data-source') !== null, null, { timeout: 10000 });
await page.waitForTimeout(300);
await page.screenshot({ path: 'e2e/out/review.png' });

check((await zoomLabel()) === '100%', 'the zoom label starts at 100% (' + (await zoomLabel()) + ')');
check(await zoomOutDisabled(), 'the Zoom out button is disabled at 100%');

// One wheel step up over the picture raises the zoom above 100%.
const stage = page.locator('.review-image-stage');
const sb = await stage.boundingBox();
await page.mouse.move(sb.x + sb.width / 2, sb.y + sb.height / 2);
await page.mouse.wheel(0, -120);
await page.waitForTimeout(200);
check(Number((await zoomLabel()).replace('%', '')) > 100, 'one wheel step up raises the zoom above 100% (' + (await zoomLabel()) + ')');

// Wheel steps down bring it back to exactly 100% and never below; Zoom out is disabled again.
for (let i = 0; i < 8; i += 1) {
  await page.mouse.wheel(0, 120);
  await page.waitForTimeout(60);
}
check((await zoomLabel()) === '100%', 'wheel steps down bring the zoom back to exactly 100% (' + (await zoomLabel()) + ')');
check(await zoomOutDisabled(), 'the Zoom out button is disabled again at 100%');
check((await page.locator('.frame-detail-chip').count()) === 0, 'no "Full resolution" label at 100%');
await page.screenshot({ path: 'e2e/out/review-zoom.png' });

// Above 100%, a label says the picture is the full-resolution one.
await page.mouse.move(sb.x + sb.width / 2, sb.y + sb.height / 2);
await page.mouse.wheel(0, -120);
await page.waitForTimeout(200);
check((await page.locator('.frame-detail-chip').count()) === 1, 'a "Full resolution" label appears above 100%');
check((await page.locator('.frame-detail-chip').innerText()) === 'Full resolution', 'the label reads "Full resolution"');
await page.screenshot({ path: 'e2e/out/review-full-resolution.png' });

// ---------------------------------------------------------------------------
// B. Review, Flagged: selection ranges and the accept / ignore / not-visible marks.
// ---------------------------------------------------------------------------
await page.goto((process.env.APP ?? 'http://localhost:5173') + '/jobs/1001/review?filter=flagged');
await page.waitForSelector('.trackfix-flagged-layout', { timeout: 15000 });
await page.waitForFunction(() => document.querySelectorAll('.issue-thumb').length === 4, null, { timeout: 10000 });
await page.waitForTimeout(400);
await page.screenshot({ path: 'e2e/out/fix.png' });
check((await page.locator('.issue-thumb').count()) === 4, 'Flagged lists 4 frames');

const thumb = (n) => page.locator('.issue-thumb').nth(n - 1);

// B0. The pick-frames and selection bars live in the 136 px strip column: both visible, fully inside the
// column and the window, and they do not change the frame's height. Checked at two viewports.
const layoutHeight = () => page.locator('.trackfix-flagged-layout').evaluate((el) => el.getBoundingClientRect().height);
const boxOf = async (locator) => ((await locator.count()) === 0 ? null : locator.evaluate((el) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; }));
const btnBox = async (name) => {
  const loc = page.getByRole('button', { name });
  if ((await loc.count()) === 0) return null;
  try {
    const b = await loc.boundingBox({ timeout: 1000 });
    return b === null ? null : { left: b.x, top: b.y, right: b.x + b.width, bottom: b.y + b.height };
  } catch {
    return null;
  }
};
const inside = (b, outer) => b !== null && outer !== null && b.left >= outer.left - 0.5 && b.top >= outer.top - 0.5 && b.right <= outer.right + 0.5 && b.bottom <= outer.bottom + 0.5;
const inWindow = (b, W, H) => b !== null && b.left >= -0.5 && b.top >= -0.5 && b.right <= W + 0.5 && b.bottom <= H + 0.5;
const sameBox = (a, b) => a !== null && b !== null && Math.abs(a.x - b.x) <= 0.5 && Math.abs(a.y - b.y) <= 0.5 && Math.abs(a.width - b.width) <= 0.5 && Math.abs(a.height - b.height) <= 0.5;

for (const [W, H] of [[1800, 1150], [1366, 768]]) {
  await page.setViewportSize({ width: W, height: H });
  await page.waitForTimeout(300);
  const before = await layoutHeight();
  // The selection bar must not move the thumbnails: click thumbnail 1, Ctrl+click thumbnail 2 (the bar
  // appears with "2 frames selected"), and the boxes of thumbnails 1 and 3 stay put; "Clear selection"
  // takes the bar away without moving them either.
  await thumb(1).click();
  await page.waitForTimeout(150);
  const box1 = await thumb(1).boundingBox();
  const box3 = await thumb(3).boundingBox();
  await thumb(2).click({ modifiers: ['Control'] });
  await page.waitForTimeout(200);
  check((await page.getByText('2 frames selected').count()) === 1, `${W}x${H}: Ctrl+click on the 2nd thumbnail shows "2 frames selected"`);
  const box1After = await thumb(1).boundingBox();
  const box3After = await thumb(3).boundingBox();
  check(sameBox(box1, box1After) && sameBox(box3, box3After), `${W}x${H}: the thumbnails do not move when the selection bar appears`);
  await page.getByRole('button', { name: 'Clear selection' }).click();
  await page.waitForTimeout(200);
  const box1Cleared = await thumb(1).boundingBox();
  const box3Cleared = await thumb(3).boundingBox();
  check(sameBox(box1, box1Cleared) && sameBox(box3, box3Cleared), `${W}x${H}: the thumbnails do not move when the selection bar disappears`);
  // Leave the anchor on the first thumbnail, as a fresh page load has it, for the range checks below.
  await thumb(1).click();
  await page.waitForTimeout(150);
  let clicked = true;
  try {
    await page.getByRole('button', { name: 'Select all to check' }).click({ timeout: 3000 });
  } catch {
    clicked = false;
  }
  check(clicked, `${W}x${H}: the "Select all to check" button can be clicked`);
  await page.waitForTimeout(200);
  check((await page.getByText('4 frames selected').count()) === 1, `${W}x${H}: "4 frames selected" is shown`);
  const col = await boxOf(page.locator('.trackfix-strip-column'));
  const body = await boxOf(page.locator('.trackfix-flagged-body'));
  const pickBtn = await btnBox('Select all to check');
  check(inside(pickBtn, col) && inWindow(pickBtn, W, H), `${W}x${H}: the "Select all to check" button lies inside the window and the strip column`);
  const clearBtn = await btnBox('Clear selection');
  check(inside(clearBtn, col) && inWindow(clearBtn, W, H), `${W}x${H}: the "Clear selection" button lies inside the window and the strip column`);
  const sideways = col === null ? 1 : await page.locator('.trackfix-strip-column').evaluate((el) => el.scrollWidth - el.clientWidth);
  check(sideways <= 0, `${W}x${H}: the strip column does not scroll sideways (${sideways})`);
  check(col !== null && body !== null && body.bottom - col.bottom <= 1, `${W}x${H}: the strip column's bottom is not below the body's bottom`);
  const after = await layoutHeight();
  check(Math.abs(after - before) <= 1, `${W}x${H}: the frame's height is unchanged (${before} -> ${after})`);
  const scroll = await page.evaluate(() => ({ sh: document.scrollingElement.scrollHeight, ch: document.scrollingElement.clientHeight, sw: document.scrollingElement.scrollWidth, cw: document.scrollingElement.clientWidth }));
  check(scroll.sh <= scroll.ch && scroll.sw <= scroll.cw, `${W}x${H}: the page has no scrollbar`);
  await page.screenshot({ path: `e2e/out/fix-pick-bar-${W}x${H}.png` });
  // Clear selection with a real click.
  try {
    await page.getByRole('button', { name: 'Clear selection' }).click({ timeout: 3000 });
  } catch {
    // The button is not there or not visible: the checks below say so.
  }
  await page.waitForTimeout(200);
  check((await page.getByText('4 frames selected').count()) === 0, `${W}x${H}: "Clear selection" clears the selection`);
  // Keyboard: with nothing selected, Tab from the last thumbnail reaches "Select all to check"; with frames
  // selected, Tab from the last thumbnail reaches "Clear selection" and Tab again reaches "Select all to check".
  await thumb(4).focus();
  await page.keyboard.press('Tab');
  check((await page.evaluate(() => document.activeElement?.textContent ?? '')) === 'Select all to check', `${W}x${H}: Tab from the last thumbnail focuses "Select all to check" (nothing selected)`);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  check((await page.getByText('4 frames selected').count()) === 1, `${W}x${H}: Enter on "Select all to check" selects the frames`);
  await thumb(4).focus();
  await page.keyboard.press('Tab');
  check((await page.evaluate(() => document.activeElement?.textContent ?? '')) === 'Clear selection', `${W}x${H}: Tab from the last thumbnail focuses "Clear selection" (frames selected)`);
  await page.keyboard.press('Tab');
  check((await page.evaluate(() => document.activeElement?.textContent ?? '')) === 'Select all to check', `${W}x${H}: Tab again reaches "Select all to check"`);
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  check((await page.getByText('4 frames selected').count()) === 0, `${W}x${H}: Enter on "Clear selection" clears the selection`);
}
await page.setViewportSize({ width: 1800, height: 1150 });
await page.waitForTimeout(300);

// B1. A plain Shift+click on the 3rd thumbnail (nothing clicked before) selects frames 1 to 3.
await thumb(3).click({ modifiers: ['Shift'] });
await page.waitForTimeout(200);
check((await page.getByText('3 frames selected').count()) === 1, 'Shift+click on the 3rd thumbnail selects frames 1 to 3 ("3 frames selected")');

// B2. Click frame 2, then Shift+click frame 4 selects 2 to 4 (no Ctrl needed).
await thumb(2).click();
await page.waitForTimeout(150);
await thumb(4).click({ modifiers: ['Shift'] });
await page.waitForTimeout(200);
check((await page.getByText('3 frames selected').count()) === 1, 'click frame 2 then Shift+click frame 4 selects 2 to 4');
check((await thumb(2).getAttribute('aria-pressed')) === 'true' && (await thumb(3).getAttribute('aria-pressed')) === 'true' && (await thumb(4).getAttribute('aria-pressed')) === 'true', 'frames 2, 3 and 4 are marked selected');
check((await thumb(1).getAttribute('aria-pressed')) === 'false', 'frame 1 is not in the selection');

// B3. With one frame in view, each of accept / ignore / not-visible keeps the picture and the strip,
// and shows a matching .frame-mark badge on the picture.
// (B2 left three frames selected; a plain click on frame 1 puts a single frame in view.)
await thumb(1).click();
await page.waitForTimeout(200);
check((await page.getByText('3 frames selected').count()) === 0, 'a plain click on frame 1 leaves a single frame in view');
const markText = () => page.locator('.frame-mark').innerText();
const previewVisible = async () => {
  const el = await page.locator('.issue-preview').first();
  if ((await el.count()) === 0) return false;
  const box = await el.boundingBox();
  return box !== null && box.width > 0 && box.height > 0;
};
const stripCount = () => page.locator('.issue-thumb').count();

// Accept frame (frame 1 is in view).
await page.getByRole('button', { name: 'Accept frame' }).click();
await page.waitForFunction(() => document.querySelector('.frame-mark')?.textContent?.includes('Accepted'), null, { timeout: 5000 });
await page.waitForTimeout(300);
check(await previewVisible(), 'after Accept, the frame picture (.issue-preview) is still on screen');
check((await stripCount()) === 4, 'after Accept, the strip still lists all 4 frames');
check((await markText()) === '✓ Accepted', 'after Accept, a "✓ Accepted" mark is shown on the picture (' + (await markText()) + ')');

// Ignore frame (frame 1 is now in view as "ignored").
await page.getByRole('button', { name: 'Ignore frame' }).click();
await page.waitForFunction(() => document.querySelector('.frame-mark')?.textContent?.includes('Ignored'), null, { timeout: 5000 });
await page.waitForTimeout(300);
check(await previewVisible(), 'after Ignore, the frame picture (.issue-preview) is still on screen');
check((await stripCount()) === 4, 'after Ignore, the strip still lists all 4 frames');
check((await markText()) === '⊘ Ignored', 'after Ignore, a "⊘ Ignored" mark is shown on the picture (' + (await markText()) + ')');

// Mark the object not visible (frame 1 is now in view as "not visible").
await page.getByRole('button', { name: 'Object not visible' }).click();
await page.waitForFunction(() => document.querySelector('.frame-mark')?.textContent?.includes('not visible'), null, { timeout: 5000 });
await page.waitForTimeout(300);
check(await previewVisible(), 'after Not visible, the frame picture (.issue-preview) is still on screen');
check((await stripCount()) === 4, 'after Not visible, the strip still lists all 4 frames');
check((await markText()) === '◌ Object not visible', 'after Not visible, an "Object not visible" mark is shown on the picture (' + (await markText()) + ')');
await page.screenshot({ path: 'e2e/out/fix-marks.png' });

// B4. The toolbar has a "Run the check again" button that is enabled.
check((await page.getByRole('button', { name: 'Run the check again' }).count()) === 1, 'the toolbar has a "Run the check again" button');
check(await page.getByRole('button', { name: 'Run the check again' }).isEnabled(), 'the "Run the check again" button is enabled');

// ---------------------------------------------------------------------------
// C. The flagged list pages its answer: the strip scrolls, and reaching its end loads the next page.
// ---------------------------------------------------------------------------
state.issues = Array.from({ length: 30 }, (_, n) => ({ frameId: String((n + 1) * 10).padStart(6, '0'), fileName: `${String((n + 1) * 10).padStart(6, '0')}.jpg`, errors: ['obj1: large center jump'], warnings: [], status: 'pending' }));
state.paginate = true;
await page.setViewportSize({ width: 1366, height: 768 });
await page.reload();
await page.waitForSelector('.trackfix-flagged-layout', { timeout: 15000 });
await page.waitForFunction(() => document.querySelectorAll('.issue-thumb').length === 15, null, { timeout: 10000 });
check((await page.locator('.issue-thumb').count()) === 15, 'C: the first page of the flagged list loads 15 frames');
const stripBox = await page.locator('.trackfix-strip-column > .issue-strip').evaluate((el) => ({ sh: el.scrollHeight, ch: el.clientHeight }));
check(stripBox.sh > stripBox.ch, `C: the strip scrolls vertically with the first page loaded (${stripBox.sh} > ${stripBox.ch})`);
await page.locator('.trackfix-strip-column > .issue-strip').evaluate((el) => { el.scrollTop = el.scrollHeight; });
await page.waitForFunction(() => document.querySelectorAll('.issue-thumb').length === 30, null, { timeout: 10000 });
check((await page.locator('.issue-thumb').count()) === 30, 'C: scrolling the strip to its end loads the next page (30 frames)');

console.log('problems:', problems.length ? problems.slice(0, 5) : 'none');
await browser.close();
process.exit(fail.length ? 1 : 0);
