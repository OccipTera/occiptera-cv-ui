// A check of every address of the app (Q199, workspace#818): each address the router knows and each old address the
// redesign READMEs keep. One row of the table below is one address: the script opens it, waits for the final pathname
// the row expects, looks for the row's heading (or role+name), and checks the search values that must survive.
// One PASS/FAIL line per row; the script exits 0 only when every row passes and no page error was seen.
// Elements are found by role and name, never by CSS class, so a restyle does not break the check.
//
// Every `path:` of src/app/routes.tsx — 30 declarations; the `path: step` one makes two routes (annotate, track),
// so 31 route paths in all, each with a row below:
//   /                                      homeRoute      -> row 34 (Home)
//   jobs                                     jobsRoute      -> rows 13-16 (/jobs and its status filters)
//   jobs/$jobId                                jobRoute      -> row 1 (its index redirects to the step the job was left on)
//   jobs/$jobId/                                jobIndexRoute  -> row 1
//   jobs/$jobId/annotate                       stepRoutes     -> row 2
//   jobs/$jobId/track                          stepRoutes     -> row 3
//   jobs/$jobId/review                         reviewRoute    -> rows 4-5 (plain, and with filter/frame/publish)
//   jobs/$jobId/publish                        publishRoute   -> row 6 (redirects to review?publish=true)
//   jobs/$jobId/fix                             fixRoute       -> row 7 (redirects to review?filter=flagged)
//   jobs/$jobId/dataset                          oldDatasetRoute -> rows 8-9 (plain, and with ?version=)
//   jobs/$jobId/dataset/$versionId/$toolId       oldToolRoute     -> row 10
//   jobs/$jobId/train                            oldTrainRoute    -> row 11
//   datasets                                      datasetsRoute    -> row 17
//   datasets/$datasetId                            datasetRoute     -> rows 18-19 (plain, and with ?version=)
//   datasets/$datasetId/$versionId/health          healthRoute      -> row 20
//   datasets/$datasetId/$versionId/use              useRoute         -> row 21 (redirects to /datasets/$d?version=)
//   datasets/$datasetId/$versionId/$optionId        optionRoute      -> rows 22-28 (train redirects to /tools/train, or /runs/<id> with ?run=; export; evaluate-model)
//   runs                                             runsRoute        -> rows (/runs plain, and with kind/status filters)
//   runs/compare                                       runsCompareRoute -> row (/runs/compare?dataset=&version=&runs=)
//   tools                                      toolsRoute       -> row (/tools)
//   tools/train                                  toolsTrainRoute  -> row (/tools/train)
//   tools/export                                  toolsExportRoute -> row (/tools/export, and the old /datasets/…/export redirect)
//   tools/evaluate                                toolsEvaluateRoute -> row (/tools/evaluate, and the old /datasets/…/evaluate-model redirect)
//   datasets/$datasetId/$versionId/experiment            experimentRedirectRoute -> rows (redirects to /runs or /runs/compare)
//   models                                         modelsRoute      -> row 30
//   models/$runId                                   modelRoute       -> row 31
//   models/$runId/try                                tryRoute         -> rows 32-33 (plain, and with ?prediction=)
//   auth/callback                                     callbackRoute      -> row 35 (the app replaces it with the return-to page, Home when no sign-in is pending)
//   settings                                            settingsRoute      -> row 36
//   settings/machines                                      machinesRoute      -> row 37 (792 keeps it)
//   dev/ui                                                   devUiRoute (DEV only) -> row 38
//   the notFound route goes Home                                -> row 39 (/no/such/page ends at /)
//
// The old addresses the redesign READMEs name (all exist today; the "New" ones /tools/… and /runs are tested below):
//   784: /datasets/…/evaluate-model without ?evaluation= redirects to /tools/evaluate, with ?evaluation= it stays (rows 26-28), /datasets/…/export (row 25),
//        /datasets/…/experiment with ?runs= and ?pick= (redirects to /runs or /runs/compare), /datasets/…/health (row 20),
//        /runs and /runs/compare (the new Runs addresses)
//   786: /datasets/$d/$v/train with ?from= and ?run= (rows 23-24): the train option now lands on /tools/train (keeping dataset, version and from), or on /runs/<id> with ?run=
//   788: /jobs, /jobs/$jobId/annotate|track|review, /jobs/$jobId (index), review's filter/frame/publish,
//        the publish/fix/dataset/train redirects, /jobs?status=progress|completed|draft (rows 2-16)
//   790: /models, /models/$runId, /models/$runId/try with ?prediction= (rows 30-33)
//   792: /settings/machines (row 37)
//
// The mocked API answers only what these pages need; anything else 404s, as in core-flow.mjs. The mock lives in this
// script (no new shared file). Job 1001 is unlocked to Publish; job 1002 is locked at Annotate (row 12).
import { launch } from './browser.mjs';
import fs from 'node:fs';

const FIX = new URL('../src/test/fixtures/', import.meta.url);
const fx = (name) => JSON.parse(fs.readFileSync(new URL(name, FIX), 'utf8'));
const APP = process.env.APP ?? 'http://localhost:5173';

// Job 1001: every step done, published once. Job 1002: only Annotate is open, so its locked pages redirect there.
const workspace = (unlockedUpTo, steps) => {
  const w = fx('job-workspace-annotated.json');
  w.video = { fileName: 'clip.webm', width: 640, height: 360, fps: 30, frameCount: 90 };
  w.media = { videoUrl: '/api/v1/jobs/1001/video' };
  w.workflow = { steps, unlockedUpTo, trackingOutOfDate: false, objectsTotal: 1, objectsTracked: 1, objectsToTrack: 0, flaggedPending: 0, versions: 1, publishBlockers: [] };
  return w;
};
const OPEN = { annotate: 'done', track: 'done', review: 'done', publish: 'done' };
const LOCKED = { annotate: 'available', track: 'locked', review: 'locked', publish: 'locked' };

const version = { versionId: 'dsv_1', jobId: '1001', datasetId: 'ds_1', datasetName: 'clip', number: 1, name: 'v1', notes: '', createdAt: '2026-11-18T10:00:00+00:00', source: 'draft', state: 'ready', error: null, frameCount: 90, classCounts: { '0': 40 }, split: { train: 72, val: 18 } };
const dataset = { datasetId: 'ds_1', name: 'clip', createdAt: '2026-11-18T10:00:00+00:00', updatedAt: '2026-11-18T10:00:00+00:00', sourceJobIds: ['1001'], sourceVideo: 'clip.webm', jobDeleted: false, versionCount: 1, newestVersion: version, frameCount: 90, classCounts: version.classCounts, outputsCount: 2 };
const model = { runId: 'train-1', jobId: '1001', datasetId: 'ds_1', datasetName: 'clip', versionId: 'dsv_1', versionName: 'v1', versionNumber: 1, modelId: 'yolov8n', status: 'COMPLETED', settings: { modelId: 'yolov8n', epochs: 50, batchSize: 16, imageSize: 640 }, startedAt: '2026-11-19T10:00:00+00:00', finishedAt: '2026-11-19T11:00:00+00:00', finalMetrics: { map50: 0.71 }, hasWeights: true };
const outputs = {
  items: [
    { outputId: 'run-1', tool: 'train', kind: 'training', jobId: '1001', versionId: 'dsv_1', settings: { modelId: 'yolov8n', epochs: 50, imageSize: 640 }, state: 'COMPLETED', percent: 100, createdAt: '2026-11-19T10:00:00+00:00', endedAt: '2026-11-19T11:00:00+00:00', error: null, result: { modelRunId: 'train-1' } },
    { outputId: 'exp_1', tool: 'export', kind: 'export', jobId: '1001', versionId: 'dsv_1', settings: { format: 'coco', includeFrames: true }, state: 'COMPLETED', percent: 100, createdAt: '2026-11-19T12:00:00+00:00', endedAt: '2026-11-19T12:10:00+00:00', error: null, result: { downloadPath: '/x' } },
  ],
};

const json = (route, body, status = 200, headers = {}) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });

const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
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
  if (p === '/api/v1/jobs/1001' && m === 'GET') return json(route, workspace('publish', OPEN), 200, { etag: '"x"' });
  if (p === '/api/v1/jobs/1002' && m === 'GET') return json(route, workspace('annotate', LOCKED), 200, { etag: '"x"' });
  if (p === '/api/v1/jobs/1001/versions' && m === 'GET') return json(route, { items: [version], draftChangedSince: false });
  if (p === '/api/v1/jobs/1002/versions' && m === 'GET') return json(route, { items: [], draftChangedSince: false });
  if (p === '/api/v1/jobs/1001/quality-issues' && m === 'GET') return json(route, { items: [], summary: { totalFrames: 90, goodFrames: 90, flaggedFrames: 0 }, total: 0, nextCursor: null });
  if (p === '/api/v1/jobs/1001/runs' && m === 'GET') return json(route, { items: [] });
  if (p === '/api/v1/runs' && m === 'GET') return json(route, { items: [], nextCursor: null });
  if (p === '/api/v1/jobs/1001/publish-check' && m === 'GET') return json(route, { ready: true, blockers: [] });
  if (p === '/api/v1/jobs/1001/review/frames' && m === 'GET') return json(route, { frames: [] });
  if (p.startsWith('/api/v1/jobs/1001/review/frames/')) return json(route, { frame: Number(p.split('/').pop()), imageUrl: null, boxes: [], overrides: {} });
  if (p === '/api/v1/compute/targets') return json(route, { default: 'cloud', targets: [{ type: 'cloud', available: true }] });
  if (p === '/api/v1/compute/machines') return json(route, { items: [] });
  if (p === '/api/v1/compute/workloads') return json(route, fx('compute-workloads.json'));
  if (p === '/api/v1/catalog/training-contract') return json(route, fx('training-contract.json'));
  if (p === '/api/v1/catalog/training-models') return json(route, fx('training-models.json'));
  if (p === '/api/v1/catalog/tracking-models') return json(route, fx('tracking-models.json'));
  if (p === '/api/v1/datasets' && m === 'GET') return json(route, { items: [dataset] });
  if (p === '/api/v1/datasets/ds_1' && m === 'GET') return json(route, dataset);
  if (p === '/api/v1/datasets/ds_1/versions' && m === 'GET') return json(route, { items: [version] });
  if (p === '/api/v1/datasets/ds_1/versions/dsv_1' && m === 'GET') return json(route, version);
  if (p === '/api/v1/datasets/ds_1/versions/dsv_1/outputs' && m === 'GET') return json(route, outputs);
  if (p === '/api/v1/datasets/ds_1/versions/dsv_1/health' && m === 'GET') return json(route, fx('dataset-health-ready.json'));
  if (p === '/api/v1/datasets/ds_1/versions/dsv_1/training-comparison' && m === 'GET') return json(route, fx('training-comparison.json'));
  if (p === '/api/v1/datasets/ds_1/versions/dsv_1/evaluations' && m === 'GET') return json(route, { items: [] });
  if (p === '/api/v1/datasets/ds_1/versions/dsv_1/evaluations/candidates' && m === 'GET') return json(route, { models: [], splits: [] });
  if (p === '/api/v1/models' && m === 'GET') return json(route, [model]);
  if (p === '/api/v1/models/train-1' && m === 'GET') return json(route, model);
  if (p === '/api/v1/training-runs/train-1' && m === 'GET') return json(route, { runId: 'train-1', status: 'COMPLETED', metrics: fx('training-run-complete.json') });
  if (p === '/api/v1/training-runs/train-1/predictions' && m === 'GET') return json(route, { runnable: true, reason: null, message: null, items: [] });
  if (p.endsWith('/logs')) return json(route, { items: [], hasOlder: false, source: 'live' });
  if (p.endsWith('/events') || p.endsWith('/job-updates')) return json(route, { code: 'http.503' }, 503);
  return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
});

const fail = [];
const check = (ok, what) => { console.log(ok ? 'PASS' : 'FAIL', what); if (!ok) fail.push(what); };

// One row per address: address, the final pathname it must open, the heading (or role+name) that proves the page,
// and the search values that must survive. opensText null means the page has no heading or named landmark to look for.
const rows = [
  // The job's index opens the step the job was left on; first, before any step of 1001 is visited, so it is Annotate.
  { address: '/jobs/1001', opensPath: '/jobs/1001/annotate', opensText: { role: 'toolbar', name: 'Tools' }, keepsSearch: [] },
  { address: '/jobs/1001/annotate', opensPath: '/jobs/1001/annotate', opensText: { role: 'toolbar', name: 'Tools' }, keepsSearch: [] },
  { address: '/jobs/1001/track', opensPath: '/jobs/1001/track', opensText: { role: 'combobox', name: 'Model' }, keepsSearch: [] },
  { address: '/jobs/1001/review', opensPath: '/jobs/1001/review', opensText: { role: 'region', name: 'Review step' }, keepsSearch: [] },
  { address: '/jobs/1001/review?filter=flagged&frame=5&publish=true', opensPath: '/jobs/1001/review', opensText: { role: 'region', name: 'Review step' }, keepsSearch: ['filter=flagged', 'frame=5', 'publish=true'] },
  { address: '/jobs/1001/publish', opensPath: '/jobs/1001/review', opensText: { role: 'region', name: 'Review step' }, keepsSearch: ['publish=true'] },
  { address: '/jobs/1001/fix', opensPath: '/jobs/1001/review', opensText: { role: 'region', name: 'Review step' }, keepsSearch: ['filter=flagged'] },
  { address: '/jobs/1001/dataset', opensPath: '/datasets/ds_1', opensText: 'clip', keepsSearch: [] },
  { address: '/jobs/1001/dataset?version=dsv_1', opensPath: '/datasets/ds_1', opensText: 'clip', keepsSearch: ['version=dsv_1'] },
  { address: '/jobs/1001/dataset/dsv_1/train', opensPath: '/tools/train', opensText: 'Train a model', keepsSearch: ['dataset=ds_1', 'version=dsv_1'] },
  { address: '/jobs/1001/train', opensPath: '/datasets/ds_1', opensText: 'clip', keepsSearch: [] },
  // A locked job's page redirects to the furthest step it has unlocked.
  { address: '/jobs/1002/review', opensPath: '/jobs/1002/annotate', opensText: { role: 'toolbar', name: 'Tools' }, keepsSearch: [] },
  { address: '/jobs', opensPath: '/jobs', opensText: 'Jobs', keepsSearch: [] },
  { address: '/jobs?status=progress', opensPath: '/jobs', opensText: 'Jobs', keepsSearch: ['status=progress'] },
  { address: '/jobs?status=completed', opensPath: '/jobs', opensText: 'Jobs', keepsSearch: ['status=completed'] },
  { address: '/jobs?status=draft', opensPath: '/jobs', opensText: 'Jobs', keepsSearch: ['status=draft'] },
  { address: '/datasets', opensPath: '/datasets', opensText: 'Datasets', keepsSearch: [] },
  { address: '/datasets/ds_1', opensPath: '/datasets/ds_1', opensText: 'clip', keepsSearch: [] },
  { address: '/datasets/ds_1?version=dsv_1', opensPath: '/datasets/ds_1', opensText: 'clip', keepsSearch: ['version=dsv_1'] },
  { address: '/datasets/ds_1/dsv_1/health', opensPath: '/datasets/ds_1', opensText: 'clip', keepsSearch: ['version=dsv_1', 'tab=health'] },
  { address: '/datasets/ds_1/dsv_1/use', opensPath: '/datasets/ds_1', opensText: 'clip', keepsSearch: ['version=dsv_1'] },
  { address: '/datasets/ds_1/dsv_1/train', opensPath: '/tools/train', opensText: 'Train a model', keepsSearch: ['dataset=ds_1', 'version=dsv_1'] },
  { address: '/datasets/ds_1/dsv_1/train?from=run-1', opensPath: '/tools/train', opensText: 'Train a model', keepsSearch: ['dataset=ds_1', 'version=dsv_1', 'from=run-1'] },
  { address: '/datasets/ds_1/dsv_1/train?run=run-1', opensPath: '/runs/run-1', opensText: 'run-1', keepsSearch: [] },
  { address: '/datasets/ds_1/dsv_1/export', opensPath: '/tools/export', opensText: 'Export', keepsSearch: ['dataset=ds_1', 'version=dsv_1'] },
  { address: '/tools/export?dataset=ds_1&version=dsv_1', opensPath: '/tools/export', opensText: 'Export', keepsSearch: ['dataset=ds_1', 'version=dsv_1'] },
  { address: '/datasets/ds_1/dsv_1/evaluate-model', opensPath: '/tools/evaluate', opensText: 'Evaluate a model', keepsSearch: ['dataset=ds_1', 'version=dsv_1'] },
  { address: '/datasets/ds_1/dsv_1/evaluate-model?evaluation=ev_1', opensPath: '/datasets/ds_1/dsv_1/evaluate-model', opensText: 'Evaluate a model', keepsSearch: ['evaluation=ev_1'] },
  { address: '/tools/evaluate?dataset=ds_1&version=dsv_1', opensPath: '/tools/evaluate', opensText: 'Evaluate a model', keepsSearch: ['dataset=ds_1', 'version=dsv_1'] },
  { address: '/datasets/ds_1/dsv_1/experiment', opensPath: '/runs', opensText: 'Runs', keepsSearch: ['kind=training', 'status=finished', 'dataset=ds_1'] },
  { address: '/datasets/ds_1/dsv_1/experiment?runs=train-a,train-b&pick=train-a,train-b', opensPath: '/runs/compare', opensText: 'Compare runs', keepsSearch: ['dataset=ds_1', 'version=dsv_1', 'runs=train-a,train-b'] },
  { address: '/runs', opensPath: '/runs', opensText: 'Runs', keepsSearch: [] },
  { address: '/runs?kind=training&status=failed', opensPath: '/runs', opensText: 'Runs', keepsSearch: ['kind=training', 'status=failed'] },
  { address: '/runs/compare?dataset=ds_1&version=dsv_1&runs=train-a,train-b', opensPath: '/runs/compare', opensText: 'Compare runs', keepsSearch: ['dataset=ds_1', 'version=dsv_1', 'runs=train-a,train-b'] },
  { address: '/tools', opensPath: '/tools', opensText: 'Tools', keepsSearch: [] },
  { address: '/tools/train', opensPath: '/tools/train', opensText: 'Train a model', keepsSearch: [] },
  { address: '/models', opensPath: '/models', opensText: 'Models', keepsSearch: [] },
  { address: '/models/train-1', opensPath: '/models/train-1', opensText: 'yolov8n', keepsSearch: [] },
  { address: '/models/train-1/try', opensPath: '/models/train-1/try', opensText: 'Try this model', keepsSearch: [] },
  { address: '/models/train-1/try?prediction=pr_1', opensPath: '/models/train-1/try', opensText: 'Try this model', keepsSearch: ['prediction=pr_1'] },
  { address: '/', opensPath: '/', opensText: 'Continue working', keepsSearch: [] },
  // The callback address is replaced by the return-to page before the router starts; with no sign-in pending that is Home.
  { address: '/auth/callback', opensPath: '/', opensText: 'Continue working', keepsSearch: [] },
  { address: '/settings', opensPath: '/settings', opensText: 'Settings', keepsSearch: [] },
  { address: '/settings/machines', opensPath: '/settings/machines', opensText: 'Linked Resources', keepsSearch: [] },
  { address: '/dev/ui', opensPath: '/dev/ui', opensText: 'UI gallery', keepsSearch: [] },
  // An unknown address ends at Home, so Back does not return to the bad address.
  { address: '/no/such/page', opensPath: '/', opensText: 'Continue working', keepsSearch: [] },
];

for (const row of rows) {
  const why = [];
  await page.goto(`${APP}${row.address}`);
  try {
    await page.waitForURL((url) => new URL(url).pathname === row.opensPath, { timeout: 10000 });
  } catch {
    why.push(`landed on ${new URL(page.url()).pathname}, expected ${row.opensPath}`);
  }
  if (row.opensText) {
    const spec = typeof row.opensText === 'string' ? { role: 'heading', name: row.opensText } : row.opensText;
    try {
      await page.getByRole(spec.role, { name: spec.name }).first().waitFor({ timeout: 8000 });
    } catch {
      why.push(`no ${spec.role} named "${spec.name}"`);
    }
  }
  for (const pair of row.keepsSearch) {
    const eq = pair.indexOf('=');
    const key = pair.slice(0, eq);
    const value = pair.slice(eq + 1);
    const actual = new URL(page.url()).searchParams.get(key);
    if (actual !== value) why.push(`search ${key}=${value} became ${actual}`);
  }
  check(why.length === 0, `${row.address} -> ${row.opensPath}${why.length ? ' (' + why.join('; ') + ')' : ''}`);
}

console.log('problems:', problems.length ? problems.slice(0, 5) : 'none');
await browser.close();
process.exit(fail.length ? 1 : 0);
