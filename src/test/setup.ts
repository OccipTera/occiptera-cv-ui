import '@testing-library/jest-dom/vitest';
// @testing-library/react cleans up after each test by itself when vitest globals are on.

import { beforeEach, vi } from 'vitest';

beforeEach(() => {
  // happy-dom's observer never fires; without one, pictures load at once and lists do not page by scrolling (what the tests expect).
  vi.stubGlobal('IntersectionObserver', undefined);
});
