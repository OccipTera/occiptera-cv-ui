// A real-browser check of the Annotate page against a mocked API (the app's own contract fixtures).
import { launch } from './browser.mjs';
import fs from 'node:fs';
import path from 'node:path';

const FIX = new URL('../src/test/fixtures/', import.meta.url);
const fx = (name) => JSON.parse(fs.readFileSync(new URL(name, FIX), 'utf8'));
const clip = fs.readFileSync(new URL('./media/clip.webm', import.meta.url));

const workspace = fx('job-workspace-annotated.json');
workspace.objects[0].start_frame = 0;
workspace.objects[0].reanchors = [];
workspace.objects[0].initial_bbox = { x1: 100, y1: 80, x2: 300, y2: 220 };
workspace.job.video_file = 'clip.webm';
workspace.video = { fileName: 'clip.webm', width: 640, height: 360, fps: 30, frameCount: 90 };
workspace.media = { videoUrl: '/api/v1/jobs/1001/video', thumbnailUrl: null };
workspace.workflow = { steps: { annotate: 'available', track: 'locked', fix: 'locked', review: 'locked', train: 'locked' }, unlockedUpTo: 'annotate', trackingOutOfDate: false };

const json = (route, body, status = 200, headers = {}) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });

const browser = await launch();
// `node e2e/annotate.mjs 1500x950` runs the same checks in a short window (a laptop with the output dock open), where the page used to
// let the canvas cover the playback controls.
const [vw, vh] = (process.argv[2] ?? '1800x1150').split('x').map(Number);
const page = await browser.newPage({ viewport: { width: vw, height: vh } });
await page.addInitScript(() => localStorage.setItem('onboarding_done', '1'));
const problems = [];
page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
// The script's own mock gaps answer 404/503 for routes it does not mock; those resource-load errors are the script's, not the app's.
page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && problems.push('console: ' + m.text() + ' ' + (m.location()?.url ?? '')));

await page.route('**/config.json', (r) => json(r, { apiBaseUrl: 'http://api.test' }));
const puts = [];
await page.route('http://api.test/**', async (route) => {
  const url = new URL(route.request().url());
  const p = url.pathname;
  const m = route.request().method();
  if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
  if (p === '/api/v1/auth/config') return json(route, { mode: 'disabled' });
  if (p === '/api/v1/me') return json(route, { userId: 1, displayName: 'Test User', status: 'active' });
  if (p === '/api/v1/me/preferences') return json(route, {});
  if (p === '/health/ready') return json(route, { status: 'ready' });
  if (p === '/api/v1/jobs' && m === 'GET') return json(route, { items: [], total: 0, nextCursor: null });
  if (p === '/api/v1/jobs/1001' && m === 'GET') return json(route, workspace, 200, { etag: '"x"' });
  if (p === '/api/v1/jobs/1001/video-ticket' && m === 'POST') return json(route, { ticket: 't', expiresIn: 1800 });
  if (p === '/api/v1/jobs/1001/video' && m === 'GET') {
    // The video route: HTTP Range, like the real API.
    const range = route.request().headers()['range'];
    const headers = { 'access-control-allow-origin': '*', 'accept-ranges': 'bytes', 'content-type': 'video/webm' };
    if (!range) return route.fulfill({ status: 200, headers: { ...headers, 'content-length': String(clip.length) }, body: clip });
    const [a, b] = range.replace('bytes=', '').split('-');
    const start = Number(a);
    const end = b ? Number(b) : clip.length - 1;
    return route.fulfill({ status: 206, headers: { ...headers, 'content-range': `bytes ${start}-${end}/${clip.length}`, 'content-length': String(end - start + 1) }, body: clip.subarray(start, end + 1) });
  }
  if (p === '/api/v1/jobs/1001/annotations' && m === 'PUT') { puts.push(route.request().postDataJSON()); return json(route, fx('annotations-saved.json'), 200, { etag: 'W/"n"' }); }
  if (p.endsWith('/logs')) return json(route, { items: [], hasOlder: false, source: 'live' });
  if (p.endsWith('/events') || p.endsWith('/job-updates')) return json(route, { code: 'http.503' }, 503);
  return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
});

const frameText = () => page.locator('.video-controls .video-time', { hasText: 'Frame' }).first().innerText();
const boxes = () => page.locator('svg[aria-label="Boxes on the current frame"] rect[data-object-id]').count();
const fail = [];
const check = (ok, what) => { console.log(ok ? 'PASS' : 'FAIL', what); if (!ok) fail.push(what); };

await page.goto((process.env.APP ?? 'http://localhost:5173') + '/jobs/1001/annotate');
await page.waitForSelector('video[aria-label="Video"]', { timeout: 15000 });
await page.waitForFunction(() => document.querySelector('video')?.readyState >= 2, null, { timeout: 15000 });
await page.waitForTimeout(500);
await page.screenshot({ path: 'e2e/out/annotate-0.png' });
check((await frameText()).includes('Frame 0'), 'starts on frame 0: ' + (await frameText()));
if (vw >= 1800) check(!(await page.evaluate(() => { const s = document.querySelector('.view-slot'); return s ? s.scrollHeight > s.clientHeight + 1 : false; })), 'no scrollbar on Annotate in a full-size window');
check((await boxes()) === 1, 'the box shows on frame 0 (' + (await boxes()) + ')');

// Step forward with the button, then back.
await page.getByRole('button', { name: 'Next frame' }).click();
await page.waitForTimeout(600);
check((await frameText()).includes('Frame 1'), 'next frame is frame 1: ' + (await frameText()));
check((await boxes()) === 0, 'no box on frame 1');
await page.getByRole('button', { name: 'Previous frame' }).click();
await page.waitForTimeout(600);
check((await frameText()).includes('Frame 0'), 'previous frame is frame 0 again: ' + (await frameText()));
check((await boxes()) === 1, 'the box is back on frame 0 (' + (await boxes()) + ')');

// Jump with the slider, come back with the timeline.
await page.getByLabel('Video timeline').fill('1.5');
await page.waitForTimeout(700);
check((await frameText()).includes('Frame 45'), 'timeline 1.5 s is frame 45: ' + (await frameText()));
await page.getByLabel('Video timeline').fill('0');
await page.waitForTimeout(700);
check((await frameText()).includes('Frame 0'), 'timeline 0 is frame 0: ' + (await frameText()));
check((await boxes()) === 1, 'box visible after the slider returns to 0 (' + (await boxes()) + ')');

// Click the object in the right panel from another frame.
await page.getByRole('button', { name: 'Next frame' }).click();
await page.getByRole('button', { name: 'Next frame' }).click();
await page.waitForTimeout(500);
await page.locator('.object-item').first().click();
await page.waitForTimeout(700);
check((await frameText()).includes('Frame 0'), 'clicking the object jumps to its frame: ' + (await frameText()));
const selected = await page.locator('svg[aria-label="Boxes on the current frame"] rect[data-object-id][data-selected="true"]').count();
check(selected === 1, 'the clicked object is highlighted on the frame (' + selected + ')');
await page.screenshot({ path: 'e2e/out/annotate-selected.png' });

// Keyboard: clicking the video must not stop the arrow keys from stepping frames, and a box moves with the arrows only while it has
// keyboard focus (reached with [ and ]).
await page.goto((process.env.APP ?? 'http://localhost:5173') + '/jobs/1001/annotate');
await page.waitForFunction(() => document.querySelector('video')?.readyState >= 2, null, { timeout: 15000 });
await page.waitForTimeout(500);
const stage = page.locator('svg[aria-label="Boxes on the current frame"]');
const stageBox = await stage.boundingBox();
await page.mouse.click(stageBox.x + stageBox.width * 0.9, stageBox.y + stageBox.height * 0.9);
check(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle === 'none'), 'clicking the video leaves no focus ring around it');
const beforeKey = await frameText();
await page.keyboard.press('ArrowRight');
await page.waitForTimeout(500);
check((await frameText()) !== beforeKey, 'after clicking the video, ArrowRight still steps the frame (' + beforeKey + ' -> ' + (await frameText()) + ')');
await page.keyboard.press('ArrowLeft');
await page.waitForTimeout(500);
check((await frameText()).includes('Frame 0'), 'ArrowLeft steps back to frame 0: ' + (await frameText()));
await page.locator('svg[aria-label="Boxes on the current frame"]').focus();
await page.keyboard.press(']');
const focusedBox = await page.evaluate(() => document.activeElement?.getAttribute('data-object-id') ?? null);
check(focusedBox !== null, 'the ] key moves keyboard focus onto a box');
const x0 = Number(await page.locator('rect[data-object-id]').first().getAttribute('x'));
await page.keyboard.press('ArrowRight');
await page.waitForTimeout(300);
const x1 = Number(await page.locator('rect[data-object-id]').first().getAttribute('x'));
check(x1 === x0 + 1 && (await frameText()).includes('Frame 0'), 'with a box focused, ArrowRight moves the box one pixel and not the frame (' + x0 + ' -> ' + x1 + ')');

// The mock's restyle: the diamonds over the timeline, the labels and objects as one list, the tools' keys,
// and no shortcut acting while a field is being typed in.
check((await page.locator('.video-timeline-mark').count()) > 0, 'the timeline marks the frames with drawn boxes');
check((await page.locator('button.labels-group-pick').count()) > 0, 'the labels head the objects in one list');
await page.keyboard.press('h');
await page.waitForTimeout(200);
check((await page.getByRole('button', { name: /^Pan$/ }).getAttribute('aria-pressed')) === 'true', 'H picks the pan tool');
await page.keyboard.press('v');
await page.waitForTimeout(200);
check((await page.getByRole('button', { name: 'Select' }).getAttribute('aria-pressed')) === 'true', 'V picks the select tool');
await page.keyboard.press('b');
await page.waitForTimeout(200);
check((await page.getByRole('button', { name: 'Draw box' }).getAttribute('aria-pressed')) === 'true', 'B picks the draw tool');
await page.getByRole('button', { name: 'Add a label' }).click();
const labelInput = page.getByLabel('New label name');
await labelInput.click();
await page.keyboard.type('h1');
check((await labelInput.inputValue()) === 'h1', 'the label field takes the keys it is typed');
check((await page.getByRole('button', { name: 'Draw box' }).getAttribute('aria-pressed')) === 'true', 'typing in the field does not switch the tool');

console.log('problems:', problems.length ? problems.slice(0, 5) : 'none');
await browser.close();
process.exit(fail.length ? 1 : 0);
