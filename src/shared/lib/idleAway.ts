/**
 * "Away": the tab has been hidden for a while and nothing is running. A forgotten tab must not keep the API awake, so while away the
 * app closes its live streams and sends nothing; it picks up where it left off when the tab is shown.
 */
import { useSyncExternalStore } from 'react';

export const awayTiming = {
  /** How long the tab has to be hidden, without a break. */
  hiddenMs: 5 * 60_000,
  /**
   * How long there has to have been nothing running, as far as the server says: after the last run ends in a hidden tab, its
   * notification arrives first and a follow-on run has time to appear. Also the wait before asking again after a failed read.
   */
  settleMs: 30_000,
  /** How long reads may keep failing before the tab goes away all the same: it must not keep asking for ever. */
  giveUpMs: 10 * 60_000,
  /** How long one read may take before it counts as failed. */
  readTimeoutMs: 30_000,
};

/** The server no longer knows who is asking: nothing can be found out, so there is nothing to stay for. */
export class SignedOut extends Error {}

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
  /** What is known here about running work, without asking. It may be out of date, so it only decides when to ask. */
  isBusy: () => boolean;
  /** Call `onChange` whenever the answer of `isBusy` may have changed. */
  subscribeBusy: (onChange: () => void) => () => void;
  /**
   * Ask the server whether anything is waiting or running. Rejects when that cannot be found out, with `SignedOut` when asking
   * again is no use. `dropped` aborts when the answer is no longer wanted (the tab was shown, or the watch stopped).
   */
  checkBusy: (dropped: AbortSignal) => Promise<boolean>;
}

/**
 * Watch the tab's visibility and the running work. Returns the function that stops watching (and ends being away).
 *
 * The app is away only when the server has said twice, `settleMs` apart, that nothing is running, the second time after the tab
 * has been hidden for `hiddenMs`. Runs start without this tab hearing of it, so what it knows by itself is never enough, and
 * "could not find out" counts as running. While something runs it asks again every `hiddenMs`, in case the news that it ended
 * got lost.
 *
 * It also goes away, once hidden for `hiddenMs`, when it is signed out or reads have failed for `giveUpMs` on end: showing the
 * tab opens everything again, so closing is safe.
 */
export function startAwayWatch({ isBusy, subscribeBusy, checkBusy }: AwayWatchOptions): () => void {
  let busy = isBusy();
  let hiddenSince: number | null = null;
  /** Since when nothing has been running, according to the server; null until it has said so. */
  let quietSince: number | null = null;
  /** Since when every read has failed; null while the last one worked. */
  let failingSince: number | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** The read being waited for. Aborted when the tab is hidden or shown, or the watch stops: its answer is then dropped. */
  let reading: AbortController | null = null;

  const cancel = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  // One timer at most, and none while an answer is awaited.
  const schedule = (at: number) => {
    cancel();
    if (away || reading || hiddenSince === null) return;
    timer = setTimeout(() => void check(), Math.max(0, at - Date.now()));
  };
  const plan = () => {
    if (hiddenSince === null) return;
    if (busy) schedule(Date.now() + awayTiming.hiddenMs);
    // The first question comes early enough for the second to fall on the moment the tab has been hidden long enough.
    else schedule(hiddenSince + awayTiming.hiddenMs - awayTiming.settleMs);
  };
  const learn = (now: boolean) => {
    if (now === busy) return false;
    busy = now;
    quietSince = null;
    return true;
  };

  const failed = (error: unknown) => {
    const now = Date.now();
    quietSince = null;
    failingSince ??= now;
    const signedOut = error instanceof SignedOut;
    const hiddenLongEnough = (hiddenSince ?? now) + awayTiming.hiddenMs;
    const at = Math.max(hiddenLongEnough, signedOut ? now : failingSince + awayTiming.giveUpMs);
    if (now >= at) setAway(true);
    else schedule(signedOut ? at : now + awayTiming.settleMs);
  };

  async function check(): Promise<void> {
    const asked = new AbortController();
    reading = asked;
    let answer: boolean;
    try {
      answer = await checkBusy(asked.signal);
    } catch (error) {
      if (asked.signal.aborted) return;
      reading = null;
      failed(error);
      return;
    }
    if (asked.signal.aborted) return;
    reading = null;
    failingSince = null;
    const now = Date.now();
    learn(answer);
    if (answer) {
      plan();
      return;
    }
    quietSince ??= now;
    const at = Math.max((hiddenSince ?? now) + awayTiming.hiddenMs, quietSince + awayTiming.settleMs);
    if (now >= at) setAway(true);
    else schedule(at);
  }

  const reset = () => {
    reading?.abort();
    reading = null;
    quietSince = null;
    failingSince = null;
    cancel();
  };
  const onVisibility = () => {
    if (document.visibilityState !== 'hidden') {
      hiddenSince = null;
      reset();
      setAway(false);
    } else if (hiddenSince === null) {
      reset();
      hiddenSince = Date.now();
      plan();
    }
  };
  const unsubscribeBusy = subscribeBusy(() => {
    if (learn(isBusy())) plan();
  });
  document.addEventListener('visibilitychange', onVisibility);
  onVisibility(); // the tab may be hidden already

  return () => {
    unsubscribeBusy();
    document.removeEventListener('visibilitychange', onVisibility);
    hiddenSince = null;
    reset();
    setAway(false);
  };
}
