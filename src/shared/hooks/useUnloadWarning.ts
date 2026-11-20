import { useEffect } from 'react';

/**
 * While `active`, closing or reloading the tab asks the person to confirm, because work that lives in this browser
 * (a video still being sent) would be lost. Does nothing when not active.
 */
export function useUnloadWarning(active: boolean): void {
  useEffect(() => {
    if (!active) return undefined;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [active]);
}
