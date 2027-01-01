import { useEffect, useRef } from 'react';
import { useRouterState } from '@tanstack/react-router';

/**
 * After a client-side route change, move focus to the new page so a screen reader announces it.
 * The first page load is skipped (the browser already has focus), and the focus is set without a
 * scroll jump. The page's main heading is preferred; a `tabindex="-1"` container is the fallback.
 */
export function useFocusOnNavigation(): void {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    // Defer to the next frame so the newly rendered page's heading is in the DOM.
    const id = requestAnimationFrame(() => {
      const target =
        document.querySelector<HTMLElement>('.app-header h1, .view-slot h1, .view-slot h2') ??
        document.querySelector<HTMLElement>('.view-slot [tabindex="-1"]');
      target?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(id);
  }, [pathname]);
}
