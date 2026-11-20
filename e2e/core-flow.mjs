// Real-browser check of the screens the core flow added: Publish (blocked, then ready, then publishing), the Dataset workspace
// (versions, tools, what was made from a version) and the Activity center (what ended while you were away). The API is mocked
// from the app's own fixtures. Screenshots land in e2e/out/ for a look in both themes.
import { launch } from './browser.mjs';
import fs from 'node:fs';

const FIX = new URL('../src/test/fixtures/', import.meta.url);
const fx = (name) => JSON.parse(fs.readFileSync(new URL(name, FIX), 'utf8'));
const APP = process.env.APP ?? 'http://localhost:5173';

const state = {
  blocked: true,
  versions: [],
  publishes: [],
  seenMarks: 0,
  seenAt: '2026-11-19T08:00:00+00:00',
};

const version = (n, over = {}) => ({
  versionId: `dsv_${n}`, jobId: '1001', number: n, name: `v${n}`, notes: '', createdAt: '2026-11-18T10:00:00+00:00', source: 'draft',
  state: 'ready', error: null, frameCount: 90 * n, classCounts: { '0': 40 }, split: { train: 72 * n, val: 18 * n }, ...over,
});

const workspace = () => {
  const w = fx('job-workspace-annotated.json');
  w.video = { fileName: 'clip.webm', width: 640, height: 360, fps: 30, frameCount: 90 };
  w.media = { videoUrl: '/api/v1/jobs/1001/video' };
  const blockers = state.blocked ? [{ code: 'flagged_pending', message: '2 flagged frames need a decision.', step: 'review' }] : [];
  w.workflow = {
    steps: { annotate: 'done', track: 'done', review: state.blocked ? 'attention' : 'done', publish: state.blocked ? 'attention' : 'available', dataset: state.versions.length ? 'available' : 'locked' },
    unlockedUpTo: state.versions.length ? 'dataset' : 'publish', trackingOutOfDate: false, objectsTotal: 1, objectsTracked: 1, objectsToTrack: 0,
    flaggedPending: state.blocked ? 2 : 0, versions: state.versions.length, publishBlockers: blockers,
  };
  return w;
};

const json = (route, body, status = 200, headers = {}) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });

const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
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
  if (p === '/health/ready') return json(route, { status: 'ready' });
  if (p === '/api/v1/me/activity' && m === 'GET') {
    const ended = (id, kind, st, finishedAt, error = null) => ({ runId: id, jobId: '1001', kind, state: st, percent: 100, stage: null, queuePosition: null, finishedAt, error, ended: true, cancellable: false });
    return json(route, {
      items: [{ runId: 'run1', jobId: '1001', kind: 'training', state: 'RUNNING', percent: 34, stage: 'training', queuePosition: null, finishedAt: null, error: null, ended: false, cancellable: true }],
      recent: [ended('r-a', 'tracking', 'COMPLETED', '2026-11-19T09:00:00+00:00'), ended('r-b', 'training', 'FAILED', '2026-11-19T09:30:00+00:00', 'Out of memory.'), ended('r-c', 'export', 'COMPLETED', '2026-11-18T09:00:00+00:00')],
      activitySeenAt: state.seenAt,
    });
  }
  if (p === '/api/v1/me/activity/seen' && m === 'POST') { state.seenMarks += 1; state.seenAt = '2026-11-19T12:00:00+00:00'; return json(route, { items: [], recent: [], activitySeenAt: state.seenAt }); }
  if (p === '/api/v1/jobs' && m === 'GET') return json(route, { items: [], total: 0, nextCursor: null });
  if (p === '/api/v1/jobs/1001' && m === 'GET') return json(route, workspace(), 200, { etag: '"x"' });
  if (p === '/api/v1/jobs/1001/publish-check') return json(route, { ready: !state.blocked, blockers: state.blocked ? [{ code: 'flagged_pending', message: '2 flagged frames need a decision.', step: 'review' }] : [] });
  if (p === '/api/v1/jobs/1001/versions' && m === 'GET') return json(route, { items: state.versions, draftChangedSince: state.versions.length === 0 });
  if (p === '/api/v1/jobs/1001/versions' && m === 'POST') {
    const body = route.request().postDataJSON();
    state.publishes.push(body);
    state.versions = [version(state.versions.length + 1, { name: body.name }), ...state.versions];
    return json(route, state.versions[0], 202);
  }
  if (p.startsWith('/api/v1/jobs/1001/versions/') && p.endsWith('/outputs')) {
    return json(route, {
      items: [
        { outputId: 'train-1', tool: 'train', kind: 'training', jobId: '1001', versionId: 'dsv_1', settings: { modelId: 'yolov8n', epochs: 50, imageSize: 640 }, state: 'COMPLETED', percent: 100, createdAt: '2026-11-19T10:00:00+00:00', endedAt: '2026-11-19T11:00:00+00:00', error: null, result: { modelRunId: 'train-1' } },
        { outputId: 'exp_1', tool: 'export', kind: 'export', jobId: '1001', versionId: 'dsv_1', settings: { format: 'coco', includeFrames: true }, state: 'COMPLETED', percent: 100, createdAt: '2026-11-19T12:00:00+00:00', endedAt: '2026-11-19T12:10:00+00:00', error: null, result: { downloadPath: '/x' } },
      ],
    });
  }
  if (p === '/api/v1/jobs/1001/runs') return json(route, { items: [] });
  if (p.endsWith('/logs')) return json(route, { items: [], hasOlder: false, source: 'live' });
  if (p.endsWith('/events') || p.endsWith('/job-updates')) return json(route, { code: 'http.503' }, 503);
  return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
});

const fail = [];
const check = (ok, what) => { console.log(ok ? 'PASS' : 'FAIL', what); if (!ok) fail.push(what); };
const noScroll = async (what) => check(!(await page.evaluate(() => { const s = document.querySelector('.view-slot'); return s ? s.scrollHeight > s.clientHeight + 1 : false; })), 'no scrollbar on ' + what);

// A. Publish is blocked: the checklist says why and links to the step that fixes it; the button waits.
await page.goto(`${APP}/jobs/1001/publish`);
await page.getByRole('heading', { name: 'Publish a version' }).waitFor({ timeout: 15000 });
await page.getByText('2 flagged frames need a decision.').first().waitFor({ timeout: 8000 });
check(await page.getByRole('button', { name: 'Publish', exact: true }).isDisabled(), 'while frames are flagged, Publish is not available');
check((await page.getByRole('link', { name: 'Review' }).count()) >= 1, 'the checklist links to the Review step');
await noScroll('Publish');
await page.screenshot({ path: 'e2e/out/publish-blocked.png' });

// B. Ready: publishing sends the name and the split, and leads to the Dataset step.
state.blocked = false;
await page.goto(`${APP}/jobs/1001/publish`);
await page.getByText('Everything is ready to publish.').waitFor({ timeout: 8000 });
await page.getByLabel('Name').fill('first cut');
await page.getByRole('button', { name: 'Publish', exact: true }).click();
await page.waitForURL('**/jobs/1001/dataset', { timeout: 8000 });
check(state.publishes.length === 1 && state.publishes[0].name === 'first cut' && state.publishes[0].split.val === 0.2, 'publishing sent the name and a 20% validation share');

// C. The Dataset workspace: the version, its tools by intent, and what was made from it.
await page.getByRole('heading', { name: 'first cut' }).waitFor({ timeout: 8000 });
check((await page.getByText('Build a model').count()) === 1 && (await page.getByText('Take it out').count()) === 1, 'the tools are grouped by what you want to do');
await page.getByRole('list', { name: 'Made from first cut' }).waitFor({ timeout: 8000 });
check((await page.getByRole('list', { name: 'Made from first cut' }).getByRole('listitem').count()) === 2, 'the version lists the two things made from it');
check((await page.getByRole('link', { name: 'Run again' }).count()) === 2, 'each output has Run again');
await noScroll('the Dataset workspace');
await page.screenshot({ path: 'e2e/out/dataset-workspace.png' });
await page.getByRole('link', { name: /^Train/ }).first().click();
await page.waitForURL('**/dataset/dsv_1/train', { timeout: 8000 });
check((await page.getByRole('navigation', { name: 'You are here' }).innerText()).replace(/\s+/g, ' ').includes('Dataset › first cut › Train'), 'a tool page shows where it sits: Dataset › first cut › Train');
await page.screenshot({ path: 'e2e/out/train-tool.png' });

// D. The Activity center: running work, what ended while you were away, and the dot that clears once it was looked at.
await page.goto(`${APP}/jobs/1001/dataset`);
const trigger = page.getByRole('button', { name: /^Activity/ });
await trigger.waitFor({ timeout: 8000 });
check((await trigger.locator('.activity-dot.unseen').count()) === 1, 'results nobody has seen show a dot');
await trigger.click();
const panel = page.getByRole('region', { name: 'Activity' });
await panel.waitFor();
check((await panel.getByRole('region', { name: 'Running' }).count()) === 1 && (await panel.getByRole('region', { name: 'While you were away' }).count()) === 1 && (await panel.getByRole('region', { name: 'Earlier' }).count()) === 1, 'the panel has Running, While you were away and Earlier');
check((await panel.getByText('Out of memory.').count()) === 1, 'a failed run shows why it failed');
await page.waitForFunction(() => document.querySelector('.activity-dot')?.className.includes('unseen') === false, null, { timeout: 5000 });
check(state.seenMarks === 1, 'opening the panel recorded that it was seen (once, on the server)');
await page.screenshot({ path: 'e2e/out/activity.png' });

// E. The same screens in the dark theme (a look at the screenshots; here only that nothing breaks).
await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
await page.waitForTimeout(300);
await page.screenshot({ path: 'e2e/out/activity-dark.png' });
await page.goto(`${APP}/jobs/1001/dataset`);
await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
await page.getByRole('heading', { name: 'first cut' }).waitFor({ timeout: 8000 });
await page.screenshot({ path: 'e2e/out/dataset-workspace-dark.png' });

console.log('problems:', problems.length ? problems.slice(0, 5) : 'none');
await browser.close();
process.exit(fail.length ? 1 : 0);
