// Real-browser check of the licence line under each option of the Base model list (workspace#447): every option
// shows its licence code as a quiet second line, and "Licence not recorded" when no licence is recorded. The API
// is mocked from the contract fixtures; the not-recorded state removes the licence from one model and from its
// family, so that model has no licence anywhere. Screenshots land in e2e/out/ for comparing with
// docs/design/239-ultralytics-segment-obb/mocks/picker-licence-tags-*.png.
import { launch } from './browser.mjs';
import fs from 'node:fs';

const FIX = new URL('../src/test/fixtures/', import.meta.url);
const fx = (name) => JSON.parse(fs.readFileSync(new URL(name, FIX), 'utf8'));
const APP = process.env.APP ?? 'http://localhost:5173';

const models = fx('training-models.json');
const contract = fx('training-contract.json');

// The version the Train tool opens on: the address names it, and the versions list carries it as ready.
const versionDetail = { versionId: 'dsv_1', jobId: '1001', datasetId: 'ds_1', number: 1, name: 'v1', state: 'ready', frameCount: 90, classCounts: { car: 3 }, split: { train: 72, val: 18 } };

// The not-recorded state: the catalogue without yolo26m-seg's own licence and the contract without the
// segmentation family's licence, so that one model has no licence anywhere.
const state = { notRecorded: false };
const servedModels = () => (state.notRecorded ? models.map((m) => (m.id === 'yolo26m-seg' ? { ...m, licence: undefined } : m)) : models);
const servedContract = () => (state.notRecorded ? { ...contract, families: contract.families.map((f) => (f.id === 'ultralytics.segment' ? { ...f, licence: undefined } : f)) } : contract);

const json = (route, body, status = 200, headers = {}) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });

const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1330 } });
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
  if (p === '/api/v1/jobs') return json(route, { items: [], total: 0, nextCursor: null });
  if (p === '/api/v1/datasets/ds_1') return json(route, { datasetId: 'ds_1', name: 'Street', sourceJobIds: ['1001'], jobDeleted: false, versionCount: 1 });
  if (p === '/api/v1/datasets/ds_1/versions') return json(route, { items: [versionDetail] });
  if (p === '/api/v1/datasets/ds_1/versions/dsv_1') return json(route, versionDetail);
  // No earlier output: the page opens fresh, on "No run yet".
  if (p === '/api/v1/datasets/ds_1/versions/dsv_1/outputs') return json(route, { items: [] });
  if (p === '/api/v1/compute/targets') return json(route, { default: 'cloud', targets: [{ type: 'cloud', available: true }] });
  if (p === '/api/v1/compute/machines') return json(route, { items: [] });
  if (p === '/api/v1/catalog/training-models') return json(route, servedModels());
  if (p === '/api/v1/catalog/training-contract') return json(route, servedContract());
  return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
});

const fail = [];
const check = (ok, what) => {
  console.log(ok ? 'PASS' : 'FAIL', what);
  if (!ok) fail.push(what);
};

// The open list's options, in order: each option's name and its licence line.
const rows = () =>
  page.locator('.model-picker-pop [role="option"]').evaluateAll((els) =>
    els.map((el) => ({
      name: el.querySelector('.model-picker-row-name')?.textContent ?? '',
      licence: el.querySelector('.model-picker-row-note')?.textContent ?? null,
    })),
  );

async function openList() {
  await page.goto(`${APP}/tools/train?dataset=ds_1&version=dsv_1`);
  await page.waitForSelector('.train-tool-view', { timeout: 15000 });
  await page.waitForTimeout(600);
  await page.getByRole('button', { name: 'Base model' }).click();
  await page.waitForSelector('.model-picker-pop', { timeout: 5000 });
  await page.waitForTimeout(300);
}

// One screenshot per theme: the list as the app draws it (scrolling at 320 px), then with the height lifted so the
// whole list is in one shot, to compare with the mock.
async function shots(name) {
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'light';
  });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `e2e/out/model-licence-${name}-real.png` });
  const tag = await page.addStyleTag({ content: '.model-picker-pop{max-height:none !important}' });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `e2e/out/model-licence-${name}.png` });
  await tag.evaluate((el) => el.remove());
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'dark';
  });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `e2e/out/model-licence-${name}-dark-real.png` });
  await page.addStyleTag({ content: '.model-picker-pop{max-height:none !important}' });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `e2e/out/model-licence-${name}-dark.png` });
}

// phase1: the fixtures as they are.
state.notRecorded = false;
await openList();
const phase1 = await rows();
check(phase1.length === models.length, `phase1: every catalogue option is listed (${phase1.length} of ${models.length})`);
check(phase1.every((r) => r.licence != null), 'phase1: every option has a licence note');
check(phase1.filter((r) => r.name.startsWith('yolo')).every((r) => r.licence === 'AGPL-3.0'), 'phase1: the yolo options say AGPL-3.0');
check(phase1.filter((r) => r.name.startsWith('rfdetr')).every((r) => r.licence === 'Apache-2.0'), 'phase1: the rfdetr options say Apache-2.0');
await shots('phase1');

// not-recorded: yolo26m-seg has no licence of its own and its family's is gone.
state.notRecorded = true;
await openList();
const missing = await rows();
check(missing.length === models.length, `not-recorded: every catalogue option is listed (${missing.length} of ${models.length})`);
check(missing.every((r) => r.licence != null), 'not-recorded: every option has a licence note');
check(missing.filter((r) => r.name.startsWith('yolo') && r.name !== 'yolo26m-seg').every((r) => r.licence === 'AGPL-3.0'), 'not-recorded: the other yolo options say AGPL-3.0');
check(missing.find((r) => r.name === 'yolo26m-seg')?.licence === 'Licence not recorded', 'not-recorded: yolo26m-seg says Licence not recorded');
check(missing.filter((r) => r.name.startsWith('rfdetr')).every((r) => r.licence === 'Apache-2.0'), 'not-recorded: the rfdetr options say Apache-2.0');
await shots('not-recorded');

check(problems.length === 0, 'no page errors ' + problems.join('; '));
console.log(fail.length === 0 ? 'problems: none' : 'problems: ' + fail.length);
await browser.close();
process.exit(fail.length ? 1 : 0);