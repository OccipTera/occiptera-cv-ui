// Starts the browser for the checks: the system Chrome (CHROME overrides the path), headless.
// On a CI runner Chrome needs --no-sandbox because it runs inside a container.
import { chromium } from 'playwright-core';

const DEFAULT_CHROME = process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : '/usr/bin/google-chrome';

export function launch() {
  return chromium.launch({
    executablePath: process.env.CHROME ?? DEFAULT_CHROME,
    headless: true,
    args: process.env.CI ? ['--no-sandbox'] : [],
  });
}
