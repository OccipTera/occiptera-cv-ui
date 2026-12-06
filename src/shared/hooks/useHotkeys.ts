import { useEffect, type RefObject } from 'react';

export interface KeyEvent {
  key: string;
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
  target: EventTarget | null;
  /** True when the key is being held down and repeats. */
  repeat?: boolean;
}

/** Return true when the key was used (the browser's default is then prevented). */
export type KeyHandler = (event: KeyEvent) => boolean | void;

/** A text field owns its keys: typing a label name must never delete a box or toggle playback. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

/**
 * Keyboard shortcuts for one region of the page. They fire only while focus
 * is inside `ref`, never from a text field, and are removed when the region unmounts. The old
 * client listened on the whole document, so Delete or the arrow keys acted on whichever view
 * was open behind the one in use.
 */
export function useHotkeys(ref: RefObject<HTMLElement | null>, handler: KeyHandler): void {
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (isTypingTarget(event.target)) return;
      const used = handler({
        key: event.key,
        ctrl: event.ctrlKey || event.metaKey,
        shift: event.shiftKey,
        alt: event.altKey,
        target: event.target,
        repeat: event.repeat,
      });
      if (used) event.preventDefault();
    };
    element.addEventListener('keydown', onKeyDown);
    return () => element.removeEventListener('keydown', onKeyDown);
  }, [ref, handler]);
}
