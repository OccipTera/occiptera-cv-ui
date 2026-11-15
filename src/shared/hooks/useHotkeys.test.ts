import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isTypingTarget, useHotkeys, type KeyHandler } from './useHotkeys.ts';

afterEach(cleanup);

function region() {
  const element = document.createElement('div');
  document.body.appendChild(element);
  return element;
}

/** Dispatches a keydown on `from`; it bubbles to the region's listener with `from` as the target. */
function keydown(from: HTMLElement, key: string, modifiers: Partial<Pick<KeyboardEvent, 'ctrlKey' | 'shiftKey' | 'altKey'>> = {}) {
  act(() => {
    from.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...modifiers }));
  });
}

describe('useHotkeys', () => {
  it('calls the handler for a key pressed inside the region', () => {
    const element = region();
    const handler = vi.fn<KeyHandler>();
    renderHook(() => useHotkeys({ current: element }, handler));
    keydown(element, 'Delete');
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler.mock.calls[0]![0]).toMatchObject({ key: 'Delete', ctrl: false, shift: false, alt: false });
    element.remove();
  });

  it('reports the modifier keys', () => {
    const element = region();
    const handler = vi.fn<KeyHandler>();
    renderHook(() => useHotkeys({ current: element }, handler));
    keydown(element, 'z', { ctrlKey: true, shiftKey: true });
    expect(handler.mock.calls[0]![0]).toMatchObject({ key: 'z', ctrl: true, shift: true, alt: false });
    element.remove();
  });

  it('does not fire for keys typed in an input, textarea, select or contenteditable inside the region', () => {
    const element = region();
    const handler = vi.fn<KeyHandler>();
    renderHook(() => useHotkeys({ current: element }, handler));
    const input = document.createElement('input');
    const textarea = document.createElement('textarea');
    const select = document.createElement('select');
    const editable = document.createElement('div');
    editable.setAttribute('contenteditable', 'true');
    for (const field of [input, textarea, select, editable]) {
      element.appendChild(field);
      keydown(field, 'Delete');
    }
    expect(handler).not.toHaveBeenCalled();
    element.remove();
  });

  it('still fires for keys pressed on the region itself', () => {
    const element = region();
    const handler = vi.fn<KeyHandler>();
    renderHook(() => useHotkeys({ current: element }, handler));
    keydown(element, 'Delete');
    expect(handler).toHaveBeenCalledTimes(1);
    element.remove();
  });

  it('prevents the browser default when the handler returns true', () => {
    const element = region();
    const handler = vi.fn<KeyHandler>().mockReturnValue(true);
    renderHook(() => useHotkeys({ current: element }, handler));
    const event = new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true });
    act(() => {
      element.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);
    element.remove();
  });

  it('leaves the default alone when the handler does not use the key', () => {
    const element = region();
    const handler = vi.fn<KeyHandler>().mockReturnValue(false);
    renderHook(() => useHotkeys({ current: element }, handler));
    const event = new KeyboardEvent('keydown', { key: 'a', bubbles: true, cancelable: true });
    act(() => {
      element.dispatchEvent(event);
    });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(false);
    element.remove();
  });

  it('stops listening when the region unmounts', () => {
    const element = region();
    const handler = vi.fn<KeyHandler>();
    const { unmount } = renderHook(() => useHotkeys({ current: element }, handler));
    unmount();
    keydown(element, 'Delete');
    expect(handler).not.toHaveBeenCalled();
    element.remove();
  });

  it('does nothing while the region has no element', () => {
    const handler = vi.fn<KeyHandler>();
    renderHook(() => useHotkeys({ current: null }, handler));
    expect(handler).not.toHaveBeenCalled();
  });
});

describe('isTypingTarget', () => {
  it('recognises the fields that own their keys', () => {
    expect(isTypingTarget(document.createElement('input'))).toBe(true);
    expect(isTypingTarget(document.createElement('textarea'))).toBe(true);
    expect(isTypingTarget(document.createElement('select'))).toBe(true);
    const editable = document.createElement('div');
    editable.setAttribute('contenteditable', 'true');
    expect(isTypingTarget(editable)).toBe(true);
  });

  it('does not treat plain elements or a missing target as typing', () => {
    expect(isTypingTarget(document.createElement('div'))).toBe(false);
    expect(isTypingTarget(document.body)).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});
