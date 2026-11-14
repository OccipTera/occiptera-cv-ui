import '@testing-library/jest-dom/vitest';
// @testing-library/react cleans up after each test by itself when vitest globals are on.

import { beforeEach } from 'vitest';

// The guided tour opens on a first visit; every test starts as a returning visitor unless it says otherwise.
beforeEach(() => {
  try {
    window.localStorage.setItem('onboarding_done', '1');
  } catch {
    // not available in a non-browser test
  }
});
