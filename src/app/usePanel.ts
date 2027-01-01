import { useCallback, useEffect, useState } from 'react';

const KEY = 'cvf.sidePanel';
/** Under this width the panel starts collapsed. */
export const NARROW_QUERY = '(max-width: 999px)';

/** Pages where the video needs the width: the panel starts collapsed there, without changing what is remembered. */
export function startsCollapsed(path: string): boolean {
  return /^\/jobs\/[^/]+\/(annotate|review|fix)(\/|$)/.test(path);
}

function readRemembered(): 'open' | 'collapsed' {
  try {
    return window.localStorage.getItem(KEY) === 'collapsed' ? 'collapsed' : 'open';
  } catch {
    return 'open';
  }
}

function isNarrow(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(NARROW_QUERY).matches;
}

/**
 * Whether the side panel is open. Open or collapsed is remembered (in localStorage; the saved preferences take it over later).
 * Annotate, Review and windows under 1000 px start collapsed; opening it there lasts until the page changes and is not remembered.
 */
export function usePanel(path: string): { open: boolean; toggle: () => void } {
  const [remembered, setRemembered] = useState<'open' | 'collapsed'>(readRemembered);
  const [narrow, setNarrow] = useState(isNarrow);
  const [here, setHere] = useState<{ path: string; state: 'open' | 'collapsed' | null }>({ path, state: null });

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia(NARROW_QUERY);
    const onChange = () => setNarrow(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  const forced = narrow || startsCollapsed(path);
  const temporary = here.path === path ? here.state : null;
  const state = forced ? (temporary ?? 'collapsed') : remembered;

  const toggle = useCallback(() => {
    const next = state === 'open' ? 'collapsed' : 'open';
    if (forced) {
      setHere({ path, state: next });
      return;
    }
    setRemembered(next);
    try {
      window.localStorage.setItem(KEY, next);
    } catch {
      /* not remembered */
    }
  }, [state, forced, path]);

  return { open: state === 'open', toggle };
}
