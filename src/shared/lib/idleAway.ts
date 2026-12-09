/**
 * "Away": the tab has been hidden for a while and nothing is running. A forgotten tab must not keep the API awake, so while away the
 * app closes its live streams and sends nothing; it picks up where it left off when the tab is shown.
 */
import { useSyncExternalStore } from 'react';

export const awayTiming = {
  /** How long the tab has to be hidden, without a break. */
  hiddenMs: 5 * 60_000,
  /** How long after the last run ends in a hidden tab: its notification arrives first, and a follow-on run has time to appear. */
  settleMs: 30_000,
};

let away = false;
const listeners = new Set<() => void>();

function setAway(next: boolean): void {
  if (away === next) return;
  away = next;
  for (const listener of [...listeners]) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function isAway(): boolean {
  return away;
}

export function useAway(): boolean {
  return useSyncExternalStore(subscribe, isAway);
}

/** Resolves once the app is not away (at once when it is not away now). */
export function whenBack(): Promise<void> {
  if (!away) return Promise.resolve();
  return new Promise((resolve) => {
    const unsubscribe = subscribe(() => {
      if (away) return;
      unsubscribe();
      resolve();
    });
  });
}

interface AwayWatchOptions {
  /** Whether anything is waiting or running. While it is, the app is never away. */
  isBusy: () => boolean;
  /** Call `onChange` whenever the answer of `isBusy` may have changed. */
  subscribeBusy: (onChange: () => void) => () => void;
}

/** Watch the tab's visibility and the running work. Returns the function that stops watching (and ends being away). */
export function startAwayWatch({ isBusy, subscribeBusy }: AwayWatchOptions): () => void {
  let busy = isBusy();
  let hiddenSince: number | null = null;
  let idleSince = Number.NEGATIVE_INFINITY;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const cancel = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  // One timer at most: for the later of "hidden long enough" and "idle long enough".
  const plan = () => {
    cancel();
    if (away || busy || hiddenSince === null) return;
    const at = Math.max(hiddenSince + awayTiming.hiddenMs, idleSince + awayTiming.settleMs);
    timer = setTimeout(() => setAway(true), Math.max(0, at - Date.now()));
  };
  const onVisibility = () => {
    if (document.visibilityState !== 'hidden') {
      hiddenSince = null;
      cancel();
      setAway(false);
    } else if (hiddenSince === null) {
      hiddenSince = Date.now();
      plan();
    }
  };
  const unsubscribeBusy = subscribeBusy(() => {
    const now = isBusy();
    if (now === busy) return;
    busy = now;
    if (!busy) idleSince = Date.now();
    plan();
  });
  document.addEventListener('visibilitychange', onVisibility);
  onVisibility(); // the tab may be hidden already

  return () => {
    unsubscribeBusy();
    document.removeEventListener('visibilitychange', onVisibility);
    hiddenSince = null;
    cancel();
    setAway(false);
  };
}
