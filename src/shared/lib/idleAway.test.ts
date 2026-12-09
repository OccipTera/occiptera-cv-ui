import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { awayTiming, isAway, startAwayWatch, whenBack } from './idleAway.ts';

const MINUTE = 60_000;
let visibility: DocumentVisibilityState = 'visible';
let stop: (() => void) | null = null;

function show(next: DocumentVisibilityState): void {
  visibility = next;
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
}
const hide = () => show('hidden');
const wait = (ms: number) => vi.advanceTimersByTime(ms);

/** A watch whose "is anything running" the test sets. */
function watch(initiallyBusy = false) {
  let busy = initiallyBusy;
  const listeners = new Set<() => void>();
  stop = startAwayWatch({
    isBusy: () => busy,
    subscribeBusy: (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
  });
  const setBusy = (next: boolean) => {
    busy = next;
    for (const listener of listeners) listener();
  };
  return { setBusy, listeners };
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
  it('begins when the tab has been hidden for five minutes with nothing running, and not before', () => {
    watch();
    hide();
    wait(5 * MINUTE - 1);
    expect(isAway()).toBe(false);
    wait(1);
    expect(isAway()).toBe(true);
  });

  it('is cancelled by showing the tab, and hiding again needs a new five minutes', () => {
    watch();
    hide();
    wait(4 * MINUTE);
    show('visible');
    wait(10 * MINUTE);
    expect(isAway()).toBe(false);
    hide();
    wait(5 * MINUTE - 1);
    expect(isAway()).toBe(false);
    wait(1);
    expect(isAway()).toBe(true);
  });

  it('never begins while something is running', () => {
    watch(true);
    hide();
    wait(60 * MINUTE);
    expect(isAway()).toBe(false);
  });

  it('waits a little after work that ends in a hidden tab, so its notification arrives', () => {
    const { setBusy } = watch(true);
    hide();
    wait(10 * MINUTE);
    setBusy(false);
    wait(awayTiming.settleMs - 1);
    expect(isAway()).toBe(false);
    wait(1);
    expect(isAway()).toBe(true);
  });

  it('waits the same when the work ends just before the five minutes are up', () => {
    const { setBusy } = watch(true);
    hide();
    wait(5 * MINUTE - 1000);
    setBusy(false);
    wait(awayTiming.settleMs - 1);
    expect(isAway()).toBe(false);
    wait(1);
    expect(isAway()).toBe(true);
  });

  it('does not begin when follow-on work appears in that time', () => {
    const { setBusy } = watch(true);
    hide();
    wait(10 * MINUTE);
    setBusy(false);
    wait(awayTiming.settleMs / 2);
    setBusy(true);
    wait(60 * MINUTE);
    expect(isAway()).toBe(false);
  });

  it('is not put off by news that does not change whether something is running', () => {
    const { setBusy } = watch();
    hide();
    wait(4 * MINUTE);
    setBusy(false);
    wait(MINUTE);
    expect(isAway()).toBe(true);
  });

  it('lasts until the tab is shown, whatever starts meanwhile', () => {
    const { setBusy } = watch();
    hide();
    wait(5 * MINUTE);
    setBusy(true);
    expect(isAway()).toBe(true);
    show('visible');
    expect(isAway()).toBe(false);
  });

  it('counts from the start in a tab that is already hidden', () => {
    visibility = 'hidden';
    watch();
    wait(5 * MINUTE);
    expect(isAway()).toBe(true);
  });

  it('keeps one timer however often the tab is hidden and shown', () => {
    watch();
    for (let i = 0; i < 5; i += 1) {
      hide();
      hide();
      expect(vi.getTimerCount()).toBe(1);
      show('visible');
      expect(vi.getTimerCount()).toBe(0);
    }
  });

  it('leaves no timer or listener behind when the watch stops', () => {
    const { listeners } = watch();
    hide();
    stop!();
    expect(vi.getTimerCount()).toBe(0);
    expect(listeners.size).toBe(0);
    show('visible');
    hide();
    expect(vi.getTimerCount()).toBe(0);
    wait(10 * MINUTE);
    expect(isAway()).toBe(false);
  });

  it('lets whoever waits carry on when the tab is shown', async () => {
    watch();
    await whenBack(); // not away: at once
    hide();
    wait(5 * MINUTE);
    let back = false;
    void whenBack().then(() => (back = true));
    await vi.advanceTimersByTimeAsync(60 * MINUTE);
    expect(back).toBe(false);
    show('visible');
    await vi.advanceTimersByTimeAsync(0);
    expect(back).toBe(true);
  });
});
