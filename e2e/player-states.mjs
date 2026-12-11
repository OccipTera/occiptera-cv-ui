// The Annotate player's frame states in a real browser against a mocked API, one screenshot per state and theme, at the mock's
// size: indexing (no frame table yet), approximate (none could be built) and dragging the timeline, plus the frame-exact player,
// and the playback copy: being prepared, playing, the original's full resolution loading and shown, and a copy that could not be made.
// Compare e2e/out/annotate-player-<state>[-dark].png with docs/design/74-video-review-performance/mocks/ in the workspace.
import { launch } from './browser.mjs';
import fs from 'node:fs';

const fx = (name) => JSON.parse(fs.readFileSync(new URL(`../src/test/fixtures/${name}`, import.meta.url), 'utf8'));
const clip = fs.readFileSync(new URL('./media/clip.webm', import.meta.url));
const sprite = fs.readFileSync(new URL('./media/frame.png', import.meta.url));
const APP = process.env.APP ?? 'http://localhost:5173';
// The clip's frames: 90 at 30 fps, in WebM's millisecond ticks.
const runs = Array.from({ length: 90 }, (_, n) => [1, Math.round(((n + 1) * 1000) / 30) - Math.round((n * 1000) / 30)]);
const table = { v: 1, timescale: 1000, firstPts: 0, count: 90, runs, keyframes: [0], rotation: 0 };

// The states of the playback copy (design 74, stage 3): the playback part of the workspace for each.
const COPY_STATES = {
  'preparing-copy': { state: 'pending' },
  'copy-ready': { state: 'ready', height: 1080 },
  'source-detail-loading': { state: 'ready', height: 1080 },
  'source-detail': { state: 'ready', height: 1080 },
  'copy-failed': { state: 'failed', reason: 'frames_differ' },
};

function workspaceFor(state) {
  const workspace = fx('job-workspace-annotated.json');
  Object.assign(workspace.objects[0], { start_frame: 0, reanchors: [], initial_bbox: { x1: 100, y1: 80, x2: 300, y2: 220 } });
  workspace.job.video_file = 'clip.webm';
  workspace.video = { fileName: 'clip.webm', width: 640, height: 360, fps: 30, frameCount: 90, scrub: { cols: 1, rows: 1, count: 1, tileWidth: 160, tileHeight: 90, intervalSeconds: 3 } };
  const base = { videoUrl: '/api/v1/jobs/1001/video', scrubUrl: '/api/v1/jobs/1001/scrub' };
  workspace.media =
    state === 'indexing' ? { ...base, frameTableState: 'pending' }
      : state === 'approximate' ? { ...base, frameTableState: 'failed' }
        : { ...base, frameTableState: 'ready', frameTableUrl: '/api/v1/jobs/1001/video/frames?v=clip.webm', ...(COPY_STATES[state] ? { playback: COPY_STATES[state] } : {}) };
  workspace.workflow = { steps: { annotate: 'available', track: 'available', fix: 'locked', review: 'locked', train: 'locked' }, unlockedUpTo: 'track', trackingOutOfDate: false };
  return workspace;
}

const json = (route, body, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });

const browser = await launch();
const fail = [];
const check = (ok, what) => {
  console.log(ok ? 'PASS' : 'FAIL', what);
  if (!ok) fail.push(what);
};

for (const theme of ['light', 'dark']) {
  for (const state of ['exact', 'indexing', 'approximate', 'dragging', ...Object.keys(COPY_STATES)]) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const tickets = [];
    await page.emulateMedia({ colorScheme: theme });
    await page.addInitScript(() => localStorage.setItem('onboarding_done', '1'));
    page.on('pageerror', (e) => check(false, `pageerror: ${e.message}`));
    await page.route('**/config.json', (r) => json(r, { apiBaseUrl: 'http://api.test' }));
    await page.route('http://api.test/**', async (route) => {
      const p = new URL(route.request().url()).pathname;
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
      if (p === '/api/v1/auth/config') return json(route, { mode: 'disabled' });
      if (p === '/api/v1/me') return json(route, { userId: 1, displayName: 'Test User', status: 'active' });
      if (p === '/api/v1/me/preferences') return json(route, {});
      if (p === '/health/ready') return json(route, { status: 'ready' });
      if (p === '/api/v1/jobs') return json(route, { items: [], total: 0, nextCursor: null });
      if (p === '/api/v1/jobs/1001') return json(route, workspaceFor(state));
      if (p === '/api/v1/jobs/1001/video/frames') return json(route, table);
      if (p === '/api/v1/jobs/1001/video-ticket') {
        const rendition = route.request().postDataJSON()?.rendition ?? 'source';
        tickets.push(rendition);
        return json(route, { ticket: `t-${rendition}`, expiresIn: 1800, rendition });
      }
      if (p === '/api/v1/jobs/1001/scrub') return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'image/png' }, body: sprite });
      if (p === '/api/v1/jobs/1001/video') {
        // The original's full resolution never arrives in this state: it is shown while it loads.
        if (state === 'source-detail-loading' && route.request().url().includes('ticket=t-source')) return new Promise(() => undefined);
        const headers = { 'access-control-allow-origin': '*', 'accept-ranges': 'bytes', 'content-type': 'video/webm' };
        const range = route.request().headers()['range'];
        if (!range) return route.fulfill({ status: 200, headers, body: clip });
        const [a, b] = range.replace('bytes=', '').split('-');
        const start = Number(a);
        const end = b ? Number(b) : clip.length - 1;
        return route.fulfill({ status: 206, headers: { ...headers, 'content-range': `bytes ${start}-${end}/${clip.length}` }, body: clip.subarray(start, end + 1) });
      }
      if (p.endsWith('/logs')) return json(route, { items: [], hasOlder: false, source: 'live' });
      return json(route, { code: 'http.503' }, 503);
    });

    await page.goto(`${APP}/jobs/1001/annotate`);
    await page.waitForFunction(() => document.querySelector('video')?.readyState >= 2, null, { timeout: 15000 });
    await page.waitForTimeout(800);
    const label = () => page.locator('.video-controls .video-time[aria-live]').innerText();
    const draw = page.getByRole('button', { name: 'Draw box' });
    if (state === 'indexing') {
      check(await draw.isDisabled(), `${theme} indexing: drawing is off`);
      check(await page.getByRole('button', { name: 'Next frame' }).isDisabled(), `${theme} indexing: stepping is off`);
      check((await label()) === 'Frame —', `${theme} indexing: no frame number (${await label()})`);
    } else if (state === 'approximate') {
      check(await page.getByText('Frame positions are approximate').isVisible(), `${theme} approximate: the warning shows`);
    } else {
      check(await draw.isEnabled(), `${theme} ${state}: drawing is on`);
      check((await label()) === 'Frame 0', `${theme} ${state}: on frame 0 (${await label()})`);
    }
    const detail = page.locator('video[preload="none"]');
    let shot = false;
    if (COPY_STATES[state]) {
      const copy = COPY_STATES[state].state;
      check(tickets[0] === (copy === 'ready' ? 'playback' : 'source'), `${theme} ${state}: the first ticket is for the ${tickets[0]}`);
      if (copy === 'pending') {
        check(await page.getByText(/Showing the original video\. A smoother copy for this video is being prepared/).isVisible(), `${theme} ${state}: the preparing note shows`);
        check(await page.getByRole('button', { name: 'Dismiss' }).isVisible(), `${theme} ${state}: it can be dismissed`);
      } else if (copy === 'failed') {
        check(await page.getByText('Showing the original video; the smoother copy could not be made.').isVisible(), `${theme} ${state}: the failed note shows`);
      } else if (state === 'copy-ready') {
        // While the copy plays the chip names it, and its menu holds the switch.
        await page.getByRole('button', { name: 'Play' }).click();
        await page.getByRole('button', { name: 'Smooth copy · 1080p' }).click();
        check(await page.getByRole('switch', { name: 'Show full resolution when paused' }).isChecked(), `${theme} ${state}: full resolution is on by default`);
      } else if (state === 'source-detail-loading') {
        await page.getByRole('button', { name: 'Loading full resolution…' }).waitFor({ timeout: 4000 });
        check((await detail.getAttribute('data-shown')) === 'false', `${theme} ${state}: the original is not shown yet`);
      } else if (state === 'source-detail') {
        await page.getByRole('button', { name: /^Full resolution · 640 × 360/ }).waitFor({ timeout: 8000 });
        check((await detail.getAttribute('data-shown')) === 'true', `${theme} ${state}: the original is on screen`);
        check(tickets.includes('source'), `${theme} ${state}: it came with a ticket for the original`);
        // The picture to compare with the mock is taken now, on the frame the original was asked for; then play and pause are tried.
        await page.screenshot({ path: `e2e/out/annotate-player-${state}${theme === 'dark' ? '-dark' : ''}.png` });
        shot = true;
        // Playing again hides it and goes back to the copy's chip.
        await page.getByRole('button', { name: 'Play' }).click();
        await page.waitForFunction(() => document.querySelector('video[preload="none"]')?.dataset.shown === 'false', null, { timeout: 2000 }).catch(() => undefined);
        check((await detail.getAttribute('data-shown')) === 'false', `${theme} ${state}: playing hides it`);
        await page.getByRole('button', { name: 'Smooth copy · 1080p' }).waitFor({ timeout: 2000 }).catch(() => undefined);
        check(await page.getByRole('button', { name: 'Smooth copy · 1080p' }).isVisible(), `${theme} ${state}: the chip names the copy again`);
        await page.getByRole('button', { name: 'Pause' }).click();
        await page.getByRole('button', { name: /^Full resolution · 640 × 360/ }).waitFor({ timeout: 8000 });
      }
    }
    if (state === 'dragging') {
      const box = await page.getByLabel('Video timeline').boundingBox();
      const y = box.y + box.height / 2;
      await page.mouse.move(box.x + 4, y);
      await page.mouse.down();
      for (let i = 1; i <= 20; i += 1) await page.mouse.move(box.x + (box.width * 0.62 * i) / 20, y);
      await page.waitForTimeout(500);
      check(await page.getByRole('progressbar', { name: 'Seeking' }).isVisible(), `${theme} dragging: the seeking bar shows`);
      check(await page.getByTestId('timeline-preview').isVisible(), `${theme} dragging: the preview tile shows`);
    }
    if (!shot) await page.screenshot({ path: `e2e/out/annotate-player-${state}${theme === 'dark' ? '-dark' : ''}.png` });
    if (state === 'dragging') {
      await page.mouse.up();
      await page.waitForTimeout(800);
      check((await page.getByRole('progressbar', { name: 'Seeking' }).count()) === 0, `${theme} dragging: the bar goes on release`);
      const settled = Number((await label()).replace('Frame ', ''));
      check(settled >= 50 && settled <= 60, `${theme} dragging: the video settles where it was let go (frame ${settled})`);
    }
    await page.close();
  }
}
await browser.close();
process.exit(fail.length ? 1 : 0);
