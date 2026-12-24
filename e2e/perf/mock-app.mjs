// The mocked API for the e2e/perf scripts, so they can be exercised without a backend. When a script
// is given --mock <video file>, routeMockApi(page, { mock }) routes the app's API host (like
// e2e/annotate.mjs and e2e/review-fix.mjs do): the video with Range support, a workspace whose video
// facts come from the make-fixtures sidecar (<file>.json, required — there is no fallback), review
// frames whose picture is e2e/media/frame.png, and enough pending flagged frames for the Flagged view.
// Without --mock nothing is routed and the scripts drive the real app.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mockFacts } from './common.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FRAME_PNG = path.join(HERE, '..', 'media', 'frame.png');
const API = 'http://api.test';

const CONTENT_TYPE = { '.webm': 'video/webm', '.mp4': 'video/mp4', '.png': 'image/png' };

const json = (route, body, status = 200, headers = {}) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });


// A workspace that opens both Annotate and Review (Review unlocked, some frames flagged).
function workspaceFor(facts, flaggedCount, hasTable, copy = false) {
  // `copy` is false (no copy), true (ready) or 'pending' (being made).
  const frameCount = facts.frameCount;
  const issues = [];
  for (let k = 0; k < flaggedCount; k += 1) {
    const frame = flaggedCount <= 1 ? 0 : Math.round((k * (frameCount - 1)) / (flaggedCount - 1));
    const id = String(frame).padStart(6, '0');
    issues.push({ frameId: id, fileName: `${id}.jpg`, errors: ['obj1: large center jump'], warnings: [], status: 'pending' });
  }
  return {
    annotationsEtag: 'W/"mock"',
    classes: [{ color: '#ef4444', id: '0', name: 'car' }],
    job: { job_id: '1001', name: 'mock-1001', status: 'COMPLETED', user_id: 1000, video_file: facts.fileName },
    objects: [],
    video: facts,
    media: hasTable
      ? { videoUrl: '/api/v1/jobs/1001/video', frameTableState: 'ready', frameTableUrl: `/api/v1/jobs/1001/video/frames?v=${encodeURIComponent(facts.fileName)}`, ...(copy ? { playback: { state: copy === 'pending' ? 'pending' : 'ready', height: Math.min(1080, facts.height) } } : {}) }
      : { videoUrl: '/api/v1/jobs/1001/video', frameTableState: 'failed' },
    workflow: {
      completedSteps: ['annotate'],
      draftChangedSinceVersion: false,
      flaggedPending: flaggedCount,
      next: 'review',
      objectsToTrack: 0,
      objectsTotal: 0,
      objectsTracked: 0,
      publishBlockers: [],
      steps: { annotate: 'done', fix: 'available', publish: 'available', review: 'attention', track: 'done', train: 'available' },
      trackingOutOfDate: false,
      unlockedUpTo: 'review',
      versions: 0,
    },
    quality: { summary: { totalFrames: frameCount, goodFrames: Math.max(0, frameCount - flaggedCount), flaggedFrames: flaggedCount }, issues },
  };
}

// Routes the mocked API on a page. Returns the video facts so the caller can read fps/frameCount.
// Async: the page.route registrations are awaited so the routes are in place before the caller navigates.
// With `copy` (a second video file with the same frames) the workspace says a playback copy is ready, and a ticket for the
// `playback` rendition plays that file; the `source` ticket plays `mock`. Without it nothing changes.
//
// With `copyReadyAfterMs` the copy is `pending` until that long after the first workspace read, then `ready` (a session in which
// the copy turns ready).
export async function routeMockApi(page, { mock, copy, copyReadyAfterMs, usage = '' }) {
  const facts = mockFacts(mock, usage);
  const original = fs.readFileSync(mock);
  const copyBytes = copy ? fs.readFileSync(copy) : null;
  const framePng = fs.existsSync(FRAME_PNG) ? fs.readFileSync(FRAME_PNG) : Buffer.alloc(0);
  // At least 40 pending flagged frames for the Flagged view, fewer when the video is shorter.
  const flaggedCount = Math.min(40, Math.max(1, facts.frameCount));
  // The frame table beside the video (<name>.frames.json, the server's JSON), when there is one.
  const tableFile = `${mock.replace(/\.[^.]+$/, '')}.frames.json`;
  const table = fs.existsSync(tableFile) ? fs.readFileSync(tableFile) : null;
  const state = { issues: workspaceFor(facts, flaggedCount).quality.issues };

  await page.route('**/config.json', (route) => json(route, { apiBaseUrl: API }));
  await page.route(`${API}/**`, async (route) => {
    const url = new URL(route.request().url());
    const p = url.pathname;
    const method = route.request().method();
    if (method === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    }
    if (p === '/api/v1/auth/config') return json(route, { mode: 'disabled' });
    if (p === '/api/v1/me') return json(route, { userId: 1, displayName: 'Test User', status: 'active' });
    if (p === '/api/v1/me/preferences' || p === '/api/v1/me/notifications' || p === '/api/v1/me/activity') return json(route, p === '/api/v1/me/activity' ? { items: [], recent: [], activitySeenAt: null } : p === '/api/v1/me/notifications' ? { items: [], unreadCount: 0, nextCursor: null } : {});
    if (p === '/health/ready') return json(route, { status: 'ready' });
    if (p === '/api/v1/jobs' && method === 'GET') return json(route, { items: [], total: 0, nextCursor: null });
    if (p === '/api/v1/jobs/1001' && method === 'GET') return json(route, workspaceFor(facts, flaggedCount, Boolean(table), copy ? (copyReadyAfterMs !== undefined && Date.now() - (state.firstRead ??= Date.now()) < copyReadyAfterMs ? 'pending' : true) : false), 200, { etag: '"x"' });
    if (p === '/api/v1/jobs/1001/video/frames' && table) return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' }, body: table });
    if (p === '/api/v1/jobs/1001/video-ticket' && method === 'POST') {
      const rendition = route.request().postDataJSON()?.rendition ?? 'source';
      return json(route, { ticket: `t-${rendition}`, expiresIn: 1800, rendition });
    }
    if (p === '/api/v1/jobs/1001/video' && method === 'GET') {
      const video = copyBytes && url.searchParams.get('ticket') === 't-playback' ? copyBytes : original;
      const type = CONTENT_TYPE[path.extname(copyBytes && video === copyBytes ? copy : mock).toLowerCase()] ?? 'application/octet-stream';
      const range = route.request().headers()['range'];
      const headers = { 'access-control-allow-origin': '*', 'accept-ranges': 'bytes', 'content-type': type };
      if (!range) return route.fulfill({ status: 200, headers: { ...headers, 'content-length': String(video.length) }, body: video });
      const [a, b] = range.replace('bytes=', '').split('-');
      const start = Number(a);
      const end = b ? Number(b) : video.length - 1;
      return route.fulfill({ status: 206, headers: { ...headers, 'content-range': `bytes ${start}-${end}/${video.length}`, 'content-length': String(end - start + 1) }, body: video.subarray(start, end + 1) });
    }
    if (p === '/api/v1/jobs/1001/annotations' && method === 'PUT') return json(route, { annotations: [] }, 200, { etag: 'W/"n"' });
    // Review: the batch route answers a window of frames at once; the picture link carries the 6-digit frame number.
    if (p === '/api/v1/jobs/1001/review/frames') {
      const from = Number(url.searchParams.get('from') ?? 0);
      const count = Number(url.searchParams.get('count') ?? 32);
      const body = (frame) => ({ frame, imageUrl: `${API}/api/v1/jobs/1001/dataset/files/content?path=previews/${String(frame).padStart(6, '0')}.jpg`, boxes: [{ objectId: 1, bbox: [100, 80, 200, 140] }], overrides: {} });
      return json(route, { frames: Array.from({ length: Math.max(0, Math.min(count, facts.frameCount - from)) }, (_, n) => body(from + n)) });
    }
    if (p.startsWith('/api/v1/jobs/1001/review/frames/')) {
      const frame = Number(p.split('/').pop());
      const id = String(frame).padStart(6, '0');
      return json(route, { frame, imageUrl: `${API}/api/v1/jobs/1001/dataset/files/content?path=previews/${id}.jpg`, boxes: [{ objectId: 1, bbox: [100, 80, 200, 140] }], overrides: {} });
    }
    // The review picture and the Fix thumbnails all read through the signed-in content route.
    if (p === '/api/v1/jobs/1001/dataset/files/content') {
      return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'image/png' }, body: framePng });
    }
    // Fix: the flagged list. PATCH updates the mock state so the next GET shows the new status.
    if (p === '/api/v1/jobs/1001/quality-issues' && method === 'GET') {
      const status = url.searchParams.get('status');
      const items = status && status !== 'all' ? state.issues.filter((i) => i.status === status) : state.issues;
      return json(route, { items, summary: { totalFrames: facts.frameCount, goodFrames: Math.max(0, facts.frameCount - flaggedCount), flaggedFrames: flaggedCount }, total: items.length, nextCursor: null });
    }
    if (p === '/api/v1/jobs/1001/quality-issues' && method === 'PATCH') {
      const body = route.request().postDataJSON();
      const target = { 'mark-reannotated': 'reannotated', accept: 'accepted', ignore: 'ignored', 'mark-not-visible': 'not_visible', restore: 'pending' }[body.action];
      for (const issue of state.issues) if (body.frameIds?.includes(issue.frameId) && target) issue.status = target;
      return json(route, { action: body.action, applied: body.frameIds ?? [], skipped: [] });
    }
    if (p.endsWith('/logs')) return json(route, { items: [], hasOlder: false, source: 'live' });
    if (p.endsWith('/events') || p.endsWith('/job-updates')) return json(route, { code: 'http.503' }, 503);
    return json(route, { code: 'http.404', detail: `not mocked ${p}` }, 404);
  });
  return facts;
}