import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { awayTiming, isAway, SignedOut, startAwayWatch, whenBack } from './idleAway.ts';

const MINUTE = 60_000;
let visibility: DocumentVisibilityState = 'visible';
let stop: (() => void) | null = null;

function show(next: DocumentVisibilityState): void {
  visibility = next;
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
}
const hide = () => show('hidden');
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

/** A watch over work the test controls: what the server would answer, and what the tab has heard of by itself. */
function watch(initiallyBusy = false) {
  let known = initiallyBusy;
  const server = { busy: initiallyBusy, failing: false, signedOut: false };
  const listeners = new Set<() => void>();
  const hear = (next: boolean) => {
    known = next;
    for (const listener of listeners) listener();
  };
  const checkBusy = vi.fn(async () => {
    if (server.signedOut) throw new SignedOut();
    if (server.failing) throw new Error('unreachable');
    const answer = server.busy;
    hear(answer);
    return answer;
  });
  stop = startAwayWatch({
    isBusy: () => known,
    subscribeBusy: (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    checkBusy,
  });
  /** Work starts or ends and the tab hears of it. */
  const setBusy = (next: boolean) => {
    server.busy = next;
    hear(next);
  };
  return { setBusy, hear, server, checkBusy, listeners };
}

beforeEach(() => {
  vi.useFakeTimers();
  visibility = 'visible';
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
});

afterEach(() => {
  stop?.();
  stop = null;
  vi.useRealTimers();
  Reflect.deleteProperty(document, 'visibilityState');
});

describe('being away', () => {
  it('begins when the tab has been hidden for five minutes with nothing running, and not before', async () => {
    watch();
    hide();
    await wait(5 * MINUTE - 1);
    expect(isAway()).toBe(false);
    await wait(1);
    expect(isAway()).toBe(true);
  });

  it('is cancelled by showing the tab, and hiding again needs a new five minutes', async () => {
    watch();
    hide();
    await wait(4 * MINUTE);
    show('visible');
    await wait(10 * MINUTE);
    expect(isAway()).toBe(false);
    hide();
    await wait(5 * MINUTE - 1);
    expect(isAway()).toBe(false);
    await wait(1);
    expect(isAway()).toBe(true);
  });

  it('never begins while something is running', async () => {
    watch(true);
    hide();
    await wait(60 * MINUTE);
    expect(isAway()).toBe(false);
  });

  it('waits a little after work that ends in a hidden tab, so its notification arrives', async () => {
    const { setBusy } = watch(true);
    hide();
    await wait(10 * MINUTE);
    setBusy(false);
    await wait(awayTiming.settleMs - 1);
    expect(isAway()).toBe(false);
    await wait(1);
    expect(isAway()).toBe(true);
  });

  it('waits the same when the work ends just before the five minutes are up', async () => {
    const { setBusy } = watch(true);
    hide();
    await wait(5 * MINUTE - 1000);
    setBusy(false);
    await wait(awayTiming.settleMs - 1);
    expect(isAway()).toBe(false);
    await wait(1);
    expect(isAway()).toBe(true);
  });

  it('does not begin when follow-on work appears in that time', async () => {
    const { setBusy } = watch(true);
    hide();
    await wait(10 * MINUTE);
    setBusy(false);
    await wait(awayTiming.settleMs / 2);
    setBusy(true);
    await wait(60 * MINUTE);
    expect(isAway()).toBe(false);
  });

  it('is not put off by news that does not change whether something is running', async () => {
    const { setBusy } = watch();
    hide();
    await wait(4 * MINUTE);
    setBusy(false);
    await wait(MINUTE);
    expect(isAway()).toBe(true);
  });

  it('lasts until the tab is shown, whatever starts meanwhile', async () => {
    const { setBusy } = watch();
    hide();
    await wait(5 * MINUTE);
    setBusy(true);
    expect(isAway()).toBe(true);
    show('visible');
    expect(isAway()).toBe(false);
  });

  it('counts from the start in a tab that is already hidden', async () => {
    visibility = 'hidden';
    watch();
    await wait(5 * MINUTE);
    expect(isAway()).toBe(true);
  });

  it('keeps one timer however often the tab is hidden and shown', async () => {
    watch();
    for (let i = 0; i < 5; i += 1) {
      hide();
      hide();
      expect(vi.getTimerCount()).toBe(1);
      show('visible');
      expect(vi.getTimerCount()).toBe(0);
    }
  });

  it('leaves no timer or listener behind when the watch stops', async () => {
    const { listeners } = watch();
    hide();
    stop!();
    expect(vi.getTimerCount()).toBe(0);
    expect(listeners.size).toBe(0);
    show('visible');
    hide();
    expect(vi.getTimerCount()).toBe(0);
    await wait(10 * MINUTE);
    expect(isAway()).toBe(false);
  });

  it('lets whoever waits carry on when the tab is shown', async () => {
    watch();
    await whenBack(); // not away: at once
    hide();
    await wait(5 * MINUTE);
    let back = false;
    void whenBack().then(() => (back = true));
    await vi.advanceTimersByTimeAsync(60 * MINUTE);
    expect(back).toBe(false);
    show('visible');
    await vi.advanceTimersByTimeAsync(0);
    expect(back).toBe(true);
  });

  it('asks the server before closing, and stays when something it never heard of is running', async () => {
    const { server, checkBusy } = watch();
    server.busy = true; // started without the tab hearing of it
    hide();
    await wait(60 * MINUTE);
    expect(isAway()).toBe(false);
    expect(checkBusy).toHaveBeenCalled();
  });

  it('stays when follow-on work the tab did not hear of appears after a run ends', async () => {
    const { setBusy, server } = watch(true);
    hide();
    await wait(10 * MINUTE);
    setBusy(false);
    await wait(awayTiming.settleMs / 2);
    server.busy = true;
    await wait(60 * MINUTE);
    expect(isAway()).toBe(false);
  });

  it('counts "could not find out" as running, and asks again', async () => {
    const { server, checkBusy } = watch();
    server.failing = true;
    hide();
    await wait(8 * MINUTE);
    expect(isAway()).toBe(false);
    expect(checkBusy.mock.calls.length).toBeGreaterThan(2);
    server.failing = false;
    await wait(2 * awayTiming.settleMs);
    expect(isAway()).toBe(true);
  });

  it('gives up after ten minutes of reads that all fail, and asks no more', async () => {
    const { server, checkBusy } = watch();
    server.failing = true;
    hide();
    const firstRead = 5 * MINUTE - awayTiming.settleMs;
    await wait(firstRead + 10 * MINUTE - 1);
    expect(isAway()).toBe(false);
    await wait(1);
    expect(isAway()).toBe(true);
    const asked = checkBusy.mock.calls.length;
    await wait(60 * MINUTE);
    expect(checkBusy).toHaveBeenCalledTimes(asked);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('counts the ten minutes anew after a read that works, and after the tab was shown', async () => {
    const { server } = watch(true);
    hide();
    server.failing = true;
    await wait(12 * MINUTE); // failing since the first read, at 5 minutes
    server.failing = false;
    await wait(awayTiming.settleMs); // one read works: still running
    server.failing = true;
    await wait(12 * MINUTE);
    expect(isAway()).toBe(false);
    show('visible');
    hide();
    await wait(12 * MINUTE);
    expect(isAway()).toBe(false);
  });

  it('goes away without asking again when signed out, once hidden for five minutes', async () => {
    const { server, checkBusy } = watch();
    server.signedOut = true;
    hide();
    await wait(5 * MINUTE - 1);
    expect(isAway()).toBe(false);
    await wait(1);
    expect(isAway()).toBe(true);
    await wait(60 * MINUTE);
    expect(checkBusy).toHaveBeenCalledTimes(2);
  });

  it('goes away at once when signed out in a tab hidden long ago', async () => {
    const { server } = watch(true);
    hide();
    await wait(7 * MINUTE);
    server.signedOut = true;
    await wait(3 * MINUTE); // the next read of a busy tab, at 10 minutes
    expect(isAway()).toBe(true);
  });

  it('still closes when the news that the work ended never arrived', async () => {
    const { server } = watch(true);
    hide();
    await wait(7 * MINUTE);
    server.busy = false;
    await wait(5 * MINUTE + awayTiming.settleMs);
    expect(isAway()).toBe(true);
  });

  it('drops an answer that arrives after the tab was shown again', async () => {
    let answer: (busy: boolean) => void = () => undefined;
    let dropped: AbortSignal | undefined;
    const checkBusy = vi.fn((signal: AbortSignal) => {
      dropped = signal;
      return new Promise<boolean>((resolve) => (answer = resolve));
    });
    stop = startAwayWatch({ isBusy: () => false, subscribeBusy: () => () => undefined, checkBusy });
    hide();
    await wait(5 * MINUTE);
    expect(checkBusy).toHaveBeenCalledTimes(1);
    expect(dropped!.aborted).toBe(false);
    show('visible');
    expect(dropped!.aborted).toBe(true);
    answer(false);
    await wait(60 * MINUTE);
    expect(isAway()).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });
});
