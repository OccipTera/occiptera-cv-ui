import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useApi } from '@/app/services.tsx';
import { preferencesOptions, useUpdatePreferences } from '@/features/settings/preferences.ts';
import type { ToolId } from './registry.ts';

/** At most three tools sit under the Tools line of the side panel. */
export const MAX_PINS = 3;

/** Nobody has chosen yet (null or missing): Train is pinned. An empty list means the person unpinned everything. */
export const DEFAULT_PINS: readonly ToolId[] = ['train'];

/** The reason a fourth pin does not change anything. */
export const PIN_REFUSAL = 'Three tools are pinned. Unpin one to pin another.';

export interface PinnedTools {
  /** The saved pins, or the default while they load. */
  pinned: ToolId[];
  isPinned: (id: ToolId) => boolean;
  pin: (id: ToolId) => void;
  unpin: (id: ToolId) => void;
  atLimit: boolean;
  /** The tool whose pin was just refused, so the page can say why next to its card. */
  refusal: ToolId | undefined;
  /** True while the last save failed; the mutation rolls the pins back. */
  saveFailed: boolean;
  /** True until the saved pins have arrived; pinning waits, so a saved choice is never overwritten by the default. */
  loading: boolean;
}

/** The pins, saved in the person's preferences; optimistic, rolled back when the server refuses. */
export function usePinnedTools(): PinnedTools {
  const query = useQuery(preferencesOptions(useApi()));
  const prefs = query.data ?? {};
  const loading = !query.isSuccess;
  const update = useUpdatePreferences();
  const [refusal, setRefusal] = useState<ToolId | undefined>(undefined);
  const saved = prefs.pinnedTools;
  const pinned: ToolId[] = saved === undefined || saved === null ? [...DEFAULT_PINS] : saved;
  const atLimit = pinned.length >= MAX_PINS;

  const pin = (id: ToolId) => {
    if (loading || pinned.includes(id)) return;
    if (atLimit) {
      setRefusal(id);
      return;
    }
    setRefusal(undefined);
    update.mutate({ pinnedTools: [...pinned, id] });
  };

  const unpin = (id: ToolId) => {
    if (loading) return;
    setRefusal(undefined);
    update.mutate({ pinnedTools: pinned.filter((one) => one !== id) });
  };

  return { pinned, isPinned: (id) => pinned.includes(id), pin, unpin, atLimit, refusal, saveFailed: update.isError, loading };
}