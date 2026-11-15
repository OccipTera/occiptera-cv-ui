import { useCallback, useRef, type KeyboardEvent } from 'react';

export interface RovingFocusOptions {
  /** The arrow pair that moves between items. */
  direction: 'horizontal' | 'vertical';
  /** How many items there are. */
  count: number;
  /** The index of the item that currently holds focus and the tab stop. */
  activeIndex: number;
  /** Move focus to `index`; called for arrows, Home and End. */
  onMove: (index: number) => void;
  /**
   * Called when an arrow is pressed. For radio and tab patterns the selection follows focus, so the
   * caller moves the checked/selected state here and returns true; for a listbox the selection does
   * not follow focus, so it returns false (or nothing).
   */
  onSelect?: (index: number) => void;
  /** The indices that are disabled; arrows and Home/End skip over them. */
  disabled?: readonly number[];
}

/**
 * Roving focus for a one-dimensional group of items (radio buttons, tabs, listbox options). The
 * container keeps a single tab stop: the active item has `tabIndex=0`, the rest `-1`. Arrow keys
 * (and Home/End) move focus to the next enabled item, wrapping at the ends; when the pattern makes
 * the selection follow the focus, `onSelect` is called for the new index.
 */
export function useRovingFocus(options: RovingFocusOptions) {
  const { direction, count, activeIndex, onMove, onSelect, disabled = [] } = options;
  const items = useRef<Array<HTMLElement | null>>([]);

  const setItemRef = useCallback((index: number) => (node: HTMLElement | null) => {
    items.current[index] = node;
  }, []);

  const focusItem = useCallback((index: number) => {
    items.current[index]?.focus();
  }, []);

  const isDisabled = useCallback((index: number) => disabled.includes(index), [disabled]);

  const step = useCallback(
    (from: number, delta: number): number | null => {
      if (count <= 1) return null;
      let index = from;
      for (let i = 0; i < count; i += 1) {
        index = (index + delta + count) % count;
        if (!isDisabled(index)) return index;
      }
      return null; // every item is disabled
    },
    [count, isDisabled],
  );

  const onKeyDown = useCallback(
    (event: KeyboardEvent) => {
      if (count <= 1) return;
      const forward = direction === 'horizontal' ? 'ArrowRight' : 'ArrowDown';
      const backward = direction === 'horizontal' ? 'ArrowLeft' : 'ArrowUp';
      let next: number | null = null;
      if (event.key === forward) next = step(activeIndex, 1);
      else if (event.key === backward) next = step(activeIndex, -1);
      else if (event.key === 'Home') {
        for (let i = 0; i < count; i += 1) {
          if (!isDisabled(i)) {
            next = i;
            break;
          }
        }
      } else if (event.key === 'End') {
        for (let i = count - 1; i >= 0; i -= 1) {
          if (!isDisabled(i)) {
            next = i;
            break;
          }
        }
      }
      if (next === null) return;
      event.preventDefault();
      onMove(next);
      focusItem(next);
      onSelect?.(next);
    },
    [count, direction, activeIndex, onMove, onSelect, step, focusItem, isDisabled],
  );

  return { setItemRef, onKeyDown };
}
