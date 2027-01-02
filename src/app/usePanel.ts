import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { preferencesOptions, useUpdatePreferences } from '@/features/settings/preferences.ts';

/** Where this browser kept the choice before it moved to the saved preferences (`sidePanel`). Read once, then removed. */
const LEGACY_KEY = 'cvf.sidePanel';
/** Under this width the panel starts collapsed. */
export const NARROW_QUERY = '(max-width: 999px)';

export type PanelChoice = 'open' | 'collapsed';

/** Pages where the video needs the width: the panel starts collapsed there, without changing what is remembered. */
export function startsCollapsed(path: string): boolean {
  return /^\/jobs\/[^/]+\/(annotate|review|fix)(\/|$)/.test(path);
}

function readLegacy(): PanelChoice | null {
  try {
    const value = window.localStorage.getItem(LEGACY_KEY);
    return value === 'collapsed' || value === 'open' ? value : null;
  } catch {
    return null;
  }
}

function clearLegacy() {
  try {
    window.localStorage.removeItem(LEGACY_KEY);
  } catch {
    /* nothing to remove */
  }
}

function isNarrow(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(NARROW_QUERY).matches;
}

/**
 * The remembered choice of the side panel, open or collapsed: the saved preference `sidePanel`. Until the server has one, what
 * this browser kept before is used. With `moveOnce` (the frame does, once) that is sent to the server and then removed from the browser.
 * With neither, it is open.
 */
export function useRememberedPanel(moveOnce = false): { choice: PanelChoice; set: (next: PanelChoice) => void } {
  const api = useApi();
  const query = useQuery(preferencesOptions(api));
  const { mutate } = useUpdatePreferences();
  const [legacy, setLegacy] = useState<PanelChoice | null>(readLegacy);
  const moved = useRef(false);
  const fromServer = query.data?.sidePanel;

  useEffect(() => {
    if (!moveOnce || moved.current || legacy === null || !query.isSuccess) return;
    moved.current = true;
    if (fromServer !== undefined) {
      // The server already has a choice; the browser's copy is not needed.
      clearLegacy();
      return;
    }
    mutate(
      { sidePanel: legacy },
      {
        onSuccess: () => {
          clearLegacy();
          setLegacy(null);
        },
      },
    );
  }, [moveOnce, legacy, query.isSuccess, fromServer, mutate]);

  const set = useCallback((next: PanelChoice) => mutate({ sidePanel: next }), [mutate]);
  return { choice: fromServer ?? legacy ?? 'open', set };
}

/**
 * Whether the side panel is open. The remembered choice is a saved preference (see `useRememberedPanel`).
 * Annotate, Review and windows under 1000 px start collapsed; opening it there lasts until the page changes and is not remembered.
 */
export function usePanel(path: string): { open: boolean; toggle: () => void } {
  const { choice, set } = useRememberedPanel(true);
  const [narrow, setNarrow] = useState(isNarrow);
  const [here, setHere] = useState<{ path: string; state: PanelChoice | null }>({ path, state: null });

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia(NARROW_QUERY);
    const onChange = () => setNarrow(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  const forced = narrow || startsCollapsed(path);
  const temporary = here.path === path ? here.state : null;
  const state = forced ? (temporary ?? 'collapsed') : choice;

  const toggle = useCallback(() => {
    const next = state === 'open' ? 'collapsed' : 'open';
    if (forced) {
      setHere({ path, state: next });
      return;
    }
    set(next);
  }, [state, forced, path, set]);

  return { open: state === 'open', toggle };
}
