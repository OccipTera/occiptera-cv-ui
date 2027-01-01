// The sign-in page, light and dark, as a screenshot: the shared colours change with the new scheme, this page keeps its own (--auth-* tokens).
// The server says sign-in is on and nobody is signed in. Files land in e2e/out/signin-<theme>.png (set OUT to use another prefix).
import { launch } from './browser.mjs';

const APP = process.env.APP ?? 'http://localhost:5173';
const OUT = process.env.OUT ?? 'e2e/out/signin';
const json = (route, body) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });

const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const problems = [];
page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
await page.route('**/config.json', (r) => json(r, { apiBaseUrl: 'http://api.test' }));
await page.route('http://api.test/**', (r) => json(r, { mode: 'oidc', clientId: 'test-client', authority: 'https://login.test/tenant/v2.0', scopes: [] }));
for (const theme of ['light', 'dark']) {
  await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
  await page.goto(APP + '/');
  await page.getByRole('heading', { level: 1 }).waitFor();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}-${theme}.png` });
}
await browser.close();
if (problems.length) {
  console.log('problems:', problems.join('; '));
  process.exit(1);
}
console.log('problems: none');
