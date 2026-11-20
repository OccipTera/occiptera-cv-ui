import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useUnloadWarning } from './useUnloadWarning.ts';

function closeTab(): boolean {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

describe('useUnloadWarning', () => {
  it('asks before the tab closes only while it is active', () => {
    const { rerender, unmount } = renderHook(({ active }) => useUnloadWarning(active), { initialProps: { active: false } });
    expect(closeTab()).toBe(false);
    rerender({ active: true });
    expect(closeTab()).toBe(true);
    rerender({ active: false });
    expect(closeTab()).toBe(false);
    rerender({ active: true });
    unmount();
    expect(closeTab()).toBe(false);
  });
});
