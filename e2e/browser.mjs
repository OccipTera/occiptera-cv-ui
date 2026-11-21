// Starts the browser for the checks: the system Chrome (CHROME overrides the path), headless.
// On a CI runner Chrome needs --no-sandbox because it runs inside a container.
import { chromium } from 'playwright-core';

const DEFAULT_CHROME = process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : '/usr/bin/google-chrome';

export async function launch() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME ?? DEFAULT_CHROME,
    headless: true,
    args: process.env.CI ? ['--no-sandbox'] : [],
  });
  // The checks do not wait for the three seconds the loader is shown (set LOADER_MS to try it).
  const loaderMs = process.env.LOADER_MS ?? '0';
  const newPage = browser.newPage.bind(browser);
  browser.newPage = async (...args) => {
    const page = await newPage(...args);
    await page.addInitScript((ms) => localStorage.setItem('cvf.loaderMs', ms), loaderMs);
    return page;
  };
  return browser;
}
