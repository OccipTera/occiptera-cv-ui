import '@testing-library/jest-dom/vitest';
// @testing-library/react cleans up after each test by itself when vitest globals are on.

import { beforeEach, vi } from 'vitest';

// The guided tour opens on a first visit; every test starts as a returning visitor unless it says otherwise.
beforeEach(() => {
  // happy-dom's observer never fires; without one, pictures load at once and lists do not page by scrolling (what the tests expect).
  vi.stubGlobal('IntersectionObserver', undefined);
  try {
    window.localStorage.setItem('onboarding_done', '1');
  } catch {
    // not available in a non-browser test
  }
});
