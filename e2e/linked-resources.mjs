// Real-browser check of the Linked Resources page against the app's fixtures (no backend, no sign-in):
// every state of a machine on one page, the empty page, the add and remove dialogs, keyboard use and a failed save.
// OUT=<folder> keeps a screenshot per size, theme and state (default e2e/out). APP=<address of a running dev server>.
import { launch } from './browser.mjs';
import fs from 'node:fs';

const FIX = new URL('../src/test/fixtures/', import.meta.url);
const fx = (name) => JSON.parse(fs.readFileSync(new URL(name, FIX), 'utf8'));
const APP = process.env.APP ?? 'http://localhost:5173';
const OUT = process.env.OUT ?? 'e2e/out';
fs.mkdirSync(OUT, { recursive: true });

const ago = (ms) => new Date(Date.now() - ms).toISOString();
const gpu = (name, vramMb, freeVramMb, extra = {}) => ({ name, vramMb, freeVramMb, ...extra });
const kinds = ['tracking.run', 'reanchor.run', 'training.run', 'model.evaluate', 'model.predict'];
const machine = (over) => ({ connectorVersion: '0.6.6', online: true, status: 'idle', lastSeenAt: ago(5000), os: 'windows', gpus: [], currentRun: null, allowedKinds: kinds, ...over });

const machines = {
  desk: machine({
    machineId: 'AG-DESK', name: 'DESKTOP-KS3MBKD', status: 'busy',
    gpus: [gpu('NVIDIA GeForce RTX 5080', 16384, 13312, { deviceId: 'GPU-5080' }), gpu('NVIDIA GeForce RTX 3090', 24576, 9216, { deviceId: 'GPU-3090' })],
    currentRun: { jobId: '1001', kind: 'training.run', runId: 'run-1', deviceId: 'GPU-3090' },
  }),
  old: machine({
    machineId: 'AG-OLD', name: 'lab-linux-01', os: 'linux', connectorVersion: '0.5.9', online: false, status: 'update_required', lastSeenAt: ago(2 * 86_400_000),
    gpus: [gpu('NVIDIA RTX A4000', 16384, 0)], allowedKinds: ['tracking.run', 'reanchor.run'],
  }),
  paused: machine({ machineId: 'AG-PAUSED', name: 'STUDIO-02', status: 'paused', gpus: [gpu('NVIDIA GeForce RTX 4090', 24576, 20480)] }),
  never: machine({ machineId: 'AG-NEVER', name: 'new-box', online: false, lastSeenAt: null, gpus: [], allowedKinds: [] }),
  off: machine({ machineId: 'AG-OFF', name: 'Studio', gpus: [gpu('NVIDIA GeForce RTX 5080', 16384, 2048), gpu('NVIDIA GeForce RTX 3060', 12288, 8192, { disabled: true })] }),
  update: machine({ machineId: 'AG-UPD', name: 'render-02', status: 'update_required', connectorVersion: '0.5.0', gpus: [gpu('NVIDIA GeForce RTX 3080', 10240, 9216)] }),
};
const activity = { items: [{ runId: 'run-1', jobId: '1001', jobName: 'yolo26n', kind: 'training', state: 'RUNNING', percent: 68, ended: false, cancellable: true }] };

const json = (route, body, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });

const state = { items: [], patches: [], fail: false, removed: [], loading: false, error: false };

const browser = await launch();
const problems = [];
const fail = [];
const check = (ok, what) => { console.log(ok ? 'PASS' : 'FAIL', what); if (!ok) fail.push(what); };

async function newPage(width, height) {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.addInitScript(() => localStorage.setItem('onboarding_done', '1'));
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  await page.route('**/config.json', (r) => json(r, { apiBaseUrl: 'http://api.test', connectorDownloadUrl: 'https://connector.example.com/OccipLabConnectorSetup.msi', connectorLinuxDownloadUrl: 'https://connector.example.com/occiplab-connector.deb', connectorDocsUrl: 'https://docs.example.com/connector' }));
  await page.route('http://api.test/**', async (route) => {
    const p = new URL(route.request().url()).pathname;
    const m = route.request().method();
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (p === '/api/v1/auth/config') return json(route, { mode: 'disabled' });
    if (p === '/api/v1/me') return json(route, { userId: 1, displayName: 'Test User', status: 'active' });
    if (p === '/api/v1/me/preferences') return json(route, {});
    if (p === '/health/ready') return json(route, { status: 'ready' });
    if (p === '/api/v1/me/notifications') return json(route, { items: [], unreadCount: 0, nextCursor: null });
    if (p === '/api/v1/me/activity') return json(route, { ...activity, recent: [], activitySeenAt: null });
    if (p === '/api/v1/compute/workloads') return json(route, fx('compute-workloads.json').filter((w) => w.kind !== 'model.export' || state.withExport));
    if (p === '/api/v1/compute/pairing-codes') return json(route, { code: 'K7QD-94MX', command: 'occiplab-connector pair K7QD-94MX', expiresAt: new Date(Date.now() + 9.7 * 60_000).toISOString() });
    if (p === '/api/v1/compute/machines' && m === 'GET') {
      if (state.error) return json(route, { code: 'http.500', detail: 'boom' }, 500);
      if (state.loading) return new Promise(() => {});
      return json(route, { items: state.items });
    }
    if (p.startsWith('/api/v1/compute/machines/') && m === 'PATCH') {
      const body = route.request().postDataJSON();
      state.patches.push(body);
      if (state.fail) return json(route, { code: 'http.500', detail: 'boom' }, 500);
      const id = p.split('/').pop();
      state.items = state.items.map((x) => (x.machineId === id ? { ...x, ...body } : x));
      return json(route, state.items.find((x) => x.machineId === id));
    }
    if (p.startsWith('/api/v1/compute/machines/') && m === 'DELETE') { state.removed.push(p.split('/').pop()); return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } }); }
    if (p.endsWith('/logs')) return json(route, { items: [], hasOlder: false, source: 'live' });
    if (p.endsWith('/events') || p.endsWith('/job-updates')) return json(route, { code: 'http.503' }, 503);
    return json(route, { code: 'http.404', detail: 'not mocked ' + p }, 404);
  });
  return page;
}

const shot = (page, name) => page.screenshot({ path: `${OUT}/${name}.png` });

// The mock's own list: the two machines of the approved design (the GPU is named, as the API will send it).
const sizes = [[1440, 900, '1440'], [1280, 800, '1280'], [390, 844, '390']];
for (const [w, h, tag] of sizes) {
  for (const theme of ['light', 'dark']) {
    const page = await newPage(w, h);
    await page.emulateMedia({ colorScheme: theme });
    state.items = [machines.desk, machines.old];
    await page.goto(`${APP}/settings/machines`);
    await page.getByRole('region', { name: 'lab-linux-01' }).waitFor({ timeout: 15000 });
    await page.getByRole('link', { name: 'Training yolo26n, 68%' }).waitFor({ timeout: 15000 });
    await page.waitForTimeout(400);
    await shot(page, `list-${tag}-${theme}`);
    if (tag === '1440' && theme === 'light') {
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      check(!overflow, 'no sideways scroll at 1440');
    }
    if (tag === '390') check(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)), 'no sideways scroll at 390');
    await page.close();
  }
}

// Every other state on one page (1440, both themes).
for (const theme of ['light', 'dark']) {
  const page = await newPage(1440, 1300);
  await page.emulateMedia({ colorScheme: theme });
  state.items = [machines.desk, machines.paused, machines.never, machines.off, machines.update, machines.old];
  state.withExport = true;
  await page.goto(`${APP}/settings/machines`);
  await page.getByRole('region', { name: 'render-02' }).waitFor({ timeout: 15000 });
  await page.waitForTimeout(400);
  await shot(page, `states-${theme}`);
  if (theme === 'light') {
    const text = await page.locator('main, .machines-page').first().innerText();
    for (const word of ['Online', 'Busy', 'Paused', 'Offline', 'Never seen', 'Update needed', 'Off on this machine', 'No GPU reported']) check(text.includes(word), `the page shows "${word}"`);
    check((await page.getByRole('checkbox', { name: /Model export on/ }).count()) === 6, 'Model export shows as a box on each machine when the server lists it');
    // The update download is the one for the machine's system.
    const win = await page.getByRole('link', { name: 'Download the update for render-02' }).getAttribute('href');
    const lin = await page.getByRole('link', { name: 'Download the update for lab-linux-01' }).getAttribute('href');
    check(win.endsWith('.msi') && lin.endsWith('.deb'), 'the update download matches the machine system');
  }
  state.withExport = false;
  await page.close();
}

// Keyboard and a failed save.
{
  const page = await newPage(1440, 900);
  state.items = [machines.desk, machines.old];
  state.patches = [];
  await page.goto(`${APP}/settings/machines`);
  const box = page.getByRole('checkbox', { name: 'Model evaluation on lab-linux-01' });
  await box.waitFor({ timeout: 15000 });
  await box.focus();
  const ring = await box.evaluate((el) => getComputedStyle(el).outlineStyle !== 'none' && getComputedStyle(el).outlineWidth !== '0px');
  check(ring, 'a box shows a focus ring when focused by keyboard');
  await page.keyboard.press('Space');
  await page.waitForFunction(() => document.querySelector('input[aria-label="Model evaluation on lab-linux-01"]')?.checked === true);
  check(state.patches.at(-1)?.allowedKinds?.includes('model.evaluate'), 'Space turns a box on and saves it');
  state.fail = true;
  await page.getByRole('checkbox', { name: 'Model evaluation on lab-linux-01' }).press('Space');
  await page.getByText(/could not be saved, so the boxes went back/).waitFor({ timeout: 15000 });
  await page.waitForFunction(() => document.querySelector('input[aria-label="Model evaluation on lab-linux-01"]')?.checked === true);
  check(true, 'a failed save goes back and says so');
  await shot(page, 'save-failed-light');
  state.fail = false;
  // Tab order: Rename and Remove are reachable and carry the machine name.
  await page.getByRole('button', { name: 'Rename DESKTOP-KS3MBKD' }).focus();
  await shot(page, 'focus-light');
  await page.close();
}

// The three dialogs at 1280 and 390 (both themes), the countdown outside any live region, and the rename message.
for (const [w, h, tag] of [[1280, 800, '1280'], [390, 844, '390']]) {
  for (const theme of ['light', 'dark']) {
    const page = await newPage(w, h);
    await page.emulateMedia({ colorScheme: theme });
    state.items = [machines.desk, machines.old];
    await page.goto(`${APP}/settings/machines`);
    await page.getByRole('region', { name: 'DESKTOP-KS3MBKD' }).waitFor({ timeout: 15000 });
    await page.getByRole('button', { name: 'Remove DESKTOP-KS3MBKD' }).click();
    const rm = page.getByRole('dialog', { name: 'Remove this machine?' });
    await rm.getByText('is running training yolo26n').waitFor();
    await shot(page, `remove-${tag}-${theme}`);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Rename DESKTOP-KS3MBKD' }).click();
    const rn = page.getByRole('dialog', { name: 'Rename DESKTOP-KS3MBKD' });
    await rn.getByLabel('New name').fill('');
    await rn.getByText('The name needs 1 to 60 characters.').waitFor();
    check(await rn.getByRole('button', { name: 'Rename' }).isDisabled(), `rename is off for an empty name at ${tag}`);
    await shot(page, `rename-${tag}-${theme}`);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Add a machine' }).first().click();
    const add = page.getByRole('dialog', { name: 'Add a machine' });
    await add.getByText('K7QD-94MX', { exact: true }).waitFor();
    if (theme === 'light') {
      const live = await add.getByText(/Expires in/).evaluate((el) => !!el.closest('[aria-live], [role="status"], [role="alert"]'));
      check(!live, `the countdown is not in a live region at ${tag}`);
      await page.keyboard.press('Tab');
      const ring = await page.evaluate(() => { const a = document.activeElement; const c = getComputedStyle(a); return c.outlineStyle !== 'none' || c.boxShadow !== 'none'; });
      check(ring, `the keyboard focus shows a ring inside Add a machine at ${tag}`);
    }
    await shot(page, `add-${tag}-${theme}`);
    check(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)), `no sideways scroll with Add a machine open at ${tag} ${theme}`);
    await page.close();
  }
}

// The dialogs, and the empty, loading and error pages (light and dark).
for (const theme of ['light', 'dark']) {
  const page = await newPage(1440, 900);
  await page.emulateMedia({ colorScheme: theme });
  state.items = [machines.desk, machines.old];
  state.removed = [];
  await page.goto(`${APP}/settings/machines`);
  await page.getByRole('region', { name: 'DESKTOP-KS3MBKD' }).waitFor({ timeout: 15000 });
  await page.getByRole('button', { name: 'Remove DESKTOP-KS3MBKD' }).click();
  const rm = page.getByRole('dialog', { name: 'Remove this machine?' });
  await rm.waitFor();
  await rm.getByText('is running training yolo26n').waitFor();
  await shot(page, `remove-${theme}`);
  await rm.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Rename DESKTOP-KS3MBKD' }).click();
  await page.getByRole('dialog', { name: 'Rename DESKTOP-KS3MBKD' }).waitFor();
  await shot(page, `rename-${theme}`);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Add a machine' }).click();
  const add = page.getByRole('dialog', { name: 'Add a machine' });
  await add.getByText('K7QD-94MX', { exact: true }).waitFor();
  await shot(page, `add-${theme}`);
  state.items = [machines.desk, machines.old, { ...machines.paused, machineId: 'AG-NEW', name: 'STUDIO-02' }];
  await add.getByText('STUDIO-02 is connected').waitFor({ timeout: 15000 });
  await shot(page, `connected-${theme}`);
  await page.close();

  const empty = await newPage(1440, 900);
  await empty.emulateMedia({ colorScheme: theme });
  state.items = [];
  await empty.goto(`${APP}/settings/machines`);
  await empty.getByRole('region', { name: 'Link your first machine' }).waitFor({ timeout: 15000 });
  await empty.waitForTimeout(300);
  if (theme === 'light') check((await empty.getByRole('button', { name: 'Add a machine' }).count()) === 2 && (await empty.getByRole('link', { name: 'How it works' }).count()) === 1, 'empty page: Add in the header and on the page, How it works with an address');
  await shot(empty, `empty-${theme}`);
  await empty.close();

  const narrow = await newPage(390, 844);
  await narrow.emulateMedia({ colorScheme: theme });
  state.items = [];
  await narrow.goto(`${APP}/settings/machines`);
  await narrow.getByRole('region', { name: 'Link your first machine' }).waitFor({ timeout: 15000 });
  await shot(narrow, `empty-390-${theme}`);
  await narrow.close();

  const err = await newPage(1440, 900);
  await err.emulateMedia({ colorScheme: theme });
  state.error = true;
  await err.goto(`${APP}/settings/machines`);
  await err.getByText('Your machines could not be loaded.').waitFor({ timeout: 20000 });
  await shot(err, `error-${theme}`);
  state.error = false;
  await err.close();

  const load = await newPage(1440, 900);
  await load.emulateMedia({ colorScheme: theme });
  state.loading = true;
  await load.goto(`${APP}/settings/machines`);
  await load.getByRole('status', { name: 'Loading your machines' }).waitFor({ timeout: 15000 });
  await load.waitForTimeout(600);
  await shot(load, `loading-${theme}`);
  state.loading = false;
  await load.close();
}

// Without the GPU named by the API (today) the run shows once, for the machine.
{
  const page = await newPage(1440, 900);
  state.items = [{ ...machines.desk, gpus: machines.desk.gpus.map(({ deviceId, ...g }) => g), currentRun: { jobId: '1001', kind: 'training.run', runId: 'run-1' } }];
  await page.goto(`${APP}/settings/machines`);
  await page.getByRole('link', { name: 'Training yolo26n, 68%' }).waitFor({ timeout: 15000 });
  check((await page.getByRole('link', { name: 'Training yolo26n, 68%' }).count()) === 1, 'without a GPU id the run shows once for the machine');
  await shot(page, 'run-unnamed-gpu-light');
  await page.close();
}

check(problems.length === 0, 'no page errors' + (problems.length ? ': ' + problems.join('; ') : ''));
await browser.close();
console.log('problems:', problems.length ? problems.slice(0, 5) : 'none');
process.exit(fail.length ? 1 : 0);
