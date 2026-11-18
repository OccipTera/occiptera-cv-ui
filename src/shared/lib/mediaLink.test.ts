import { describe, it, expect, vi } from 'vitest';
import { MediaLinkKeeper, swapVideoSource, type SwappableVideo } from './mediaLink.ts';

const T0 = Date.parse('2026-11-14T10:00:00Z');
/** A ticketed API link that expires 15 minutes from T0. */
const link = (minutesFromT0 = 15) => ({ url: `/api/v1/jobs/1001/video?ticket=t${minutesFromT0}`, expiresAt: T0 + minutesFromT0 * 60_000 });

function fakeVideo(over: Partial<SwappableVideo> = {}) {
  const listeners: Array<() => void> = [];
  const video: SwappableVideo = {
    currentTime: 0, paused: true, playbackRate: 1, src: 'old',
    addEventListener: (_type, fn) => { listeners.push(fn); },
    play: vi.fn(async () => undefined),
    ...over,
  };
  return { video, loaded: () => listeners.splice(0).forEach((fn) => fn()) };
}

describe('swapVideoSource', () => {
  it('puts a playing video back at its position and keeps it playing', () => {
    const { video, loaded } = fakeVideo({ currentTime: 42.5, paused: false, playbackRate: 1.5 });
    swapVideoSource(video, 'new');
    expect(video.src).toBe('new');
    video.currentTime = 0; // the browser resets it while loading the new source
    loaded();
    expect(video.currentTime).toBe(42.5);
    expect(video.playbackRate).toBe(1.5);
    expect(video.play).toHaveBeenCalledTimes(1);
  });

  it('leaves a paused video paused', () => {
    const { video, loaded } = fakeVideo({ currentTime: 7, paused: true });
    swapVideoSource(video, 'new');
    video.currentTime = 0;
    loaded();
    expect(video.currentTime).toBe(7);
    expect(video.play).not.toHaveBeenCalled();
  });
});

function keeperHarness(mint: () => Promise<{ url: string; expiresAt: number | null }>) {
  let now = T0;
  const timers: Array<{ fn: () => void; ms: number; cleared: boolean }> = [];
  const fresh: string[] = [];
  const keeper = new MediaLinkKeeper({
    mint,
    onFresh: (url) => fresh.push(url),
    now: () => now,
    setTimer: (fn, ms) => { const t = { fn, ms, cleared: false }; timers.push(t); return t; },
    clearTimer: (h) => { (h as { cleared: boolean }).cleared = true; },
  });
  const fire = async () => {
    const t = timers.filter((x) => !x.cleared).at(-1)!;
    t.cleared = true;
    t.fn();
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  };
  return { keeper, timers, fresh, fire, setNow: (v: number) => { now = v; } };
}

describe('MediaLinkKeeper', () => {
  it('renews shortly before the ticket expires, swaps in the new one and keeps watching it', async () => {
    const h = keeperHarness(async () => link(30));
    h.keeper.start(link(15));
    // 15 minutes minus the 10 s lead.
    expect(h.timers[0]!.ms).toBe(14 * 60_000 + 50_000);
    await h.fire();
    expect(h.fresh).toEqual(['/api/v1/jobs/1001/video?ticket=t30']);
    const upcoming = h.timers.filter((t) => !t.cleared);
    expect(upcoming).toHaveLength(1);
    expect(upcoming[0]!.ms).toBe(29 * 60_000 + 50_000);
  });

  it('renews almost at once when the ticket is already about to expire', () => {
    const h = keeperHarness(async () => link(30));
    h.keeper.start({ url: 'x', expiresAt: T0 + 12_000 });
    expect(h.timers[0]!.ms).toBe(2_000); // the minimum delay
  });

  it('does nothing for links that never expire', () => {
    const h = keeperHarness(async () => ({ url: 'x', expiresAt: null }));
    h.keeper.start({ url: 'x', expiresAt: null });
    expect(h.timers).toHaveLength(0);
  });

  it('waits in shorter steps for a link that expires years from now, instead of renewing at once', async () => {
    const mint = vi.fn(async () => ({ url: 'x', expiresAt: null }));
    const h = keeperHarness(mint);
    h.keeper.start({ url: 'x', expiresAt: T0 + 365 * 24 * 3600_000 });
    expect(h.timers[0]!.ms).toBeLessThanOrEqual(2_000_000_000);
    await h.fire(); // the long wait ends; it only waits again
    expect(mint).not.toHaveBeenCalled();
    expect(h.timers.filter((t) => !t.cleared)).toHaveLength(1);
  });

  it('retries after a failed renewal', async () => {
    let calls = 0;
    const h = keeperHarness(async () => { calls += 1; if (calls === 1) throw new Error('offline'); return link(40); });
    h.keeper.start(link(15));
    await h.fire();
    expect(h.fresh).toEqual([]);
    expect(h.timers.filter((t) => !t.cleared).at(-1)!.ms).toBe(15_000);
    await h.fire();
    expect(h.fresh).toHaveLength(1);
  });

  it('ignores a renewal that finishes after it was stopped', async () => {
    let release!: (link: { url: string; expiresAt: number | null }) => void;
    const h = keeperHarness(() => new Promise((resolve) => { release = resolve; }));
    h.keeper.start(link(15));
    const pending = h.fire();
    h.keeper.stop();
    release(link(30));
    await pending;
    expect(h.fresh).toEqual([]);
  });

  it('renews right away when the player fails, but not more than once in a short time', async () => {
    const h = keeperHarness(async () => link(30));
    h.keeper.start(link(15));
    h.keeper.playerFailed();
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    expect(h.fresh).toHaveLength(1);
    h.keeper.playerFailed();
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    expect(h.fresh).toHaveLength(1);
    h.setNow(T0 + 31_000);
    h.keeper.playerFailed();
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    expect(h.fresh).toHaveLength(2);
  });
});
