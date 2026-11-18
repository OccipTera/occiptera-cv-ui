/**
 * Keeps a short-lived video link working during playback (Q26).
 *
 * The video plays from the API with a short-lived ticket in the query string
 * (the `<video>` element cannot send a bearer token). A long session outlives
 * the ticket, so a fresh one is asked for shortly before it runs out and the
 * new link is swapped into the player without losing the position or the
 * paused state. If the player reports an error anyway (a ticket that expired
 * while the tab slept), one immediate renewal is attempted.
 */

const DEFAULT_LEAD_MS = 10_000;
const MIN_DELAY_MS = 2_000;
const RETRY_DELAY_MS = 15_000;
const ERROR_COOLDOWN_MS = 30_000;
/** Timers longer than about 24 days overflow and fire at once; wait in shorter steps instead. */
const MAX_TIMER_MS = 2_000_000_000;

/** The slice of an HTMLVideoElement the swap needs. */
export interface SwappableVideo {
  currentTime: number;
  paused: boolean;
  playbackRate: number;
  src: string;
  addEventListener(type: 'loadedmetadata', listener: () => void, options?: { once?: boolean }): void;
  play(): Promise<void> | void;
}

/** Point the player at a new link and put it back where it was. */
export function swapVideoSource(video: SwappableVideo, url: string): void {
  const position = video.currentTime;
  const wasPaused = video.paused;
  const rate = video.playbackRate;
  video.addEventListener('loadedmetadata', () => {
    video.currentTime = position;
    video.playbackRate = rate;
    if (!wasPaused) {
      try {
        void Promise.resolve(video.play()).catch((): void => undefined);
      } catch {
        // Autoplay can be refused; the user can press play again.
      }
    }
  }, { once: true });
  video.src = url;
}

interface MintedLink {
  url: string;
  /** When the link stops working (ms since the epoch), or null if it does not expire. */
  expiresAt: number | null;
}

interface MediaLinkOptions {
  /** Ask the server for a fresh link (and when it expires). */
  mint(): Promise<MintedLink>;
  /** Called with each fresh link (swap it into the player). */
  onFresh(url: string): void;
  leadMs?: number;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

export class MediaLinkKeeper {
  private timer: unknown = null;
  private generation = 0;
  private lastErrorRefresh = -Infinity;
  private readonly lead: number;
  private readonly now: () => number;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (handle: unknown) => void;

  private readonly options: MediaLinkOptions;

  constructor(options: MediaLinkOptions) {
    this.options = options;
    this.lead = options.leadMs ?? DEFAULT_LEAD_MS;
    this.now = options.now ?? Date.now;
    this.setTimer = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = options.clearTimer ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));
  }

  /** Start watching a link. Links that never expire are left alone. */
  start(link: MintedLink): void {
    this.stop();
    const expiry = link.expiresAt;
    if (expiry === null) return;
    const generation = this.generation;
    const wait = () => {
      const delay = Math.max(MIN_DELAY_MS, expiry - this.lead - this.now());
      if (delay > MAX_TIMER_MS) {
        this.timer = this.setTimer(() => { if (generation === this.generation) wait(); }, MAX_TIMER_MS);
        return;
      }
      this.timer = this.setTimer(() => { void this.refresh(generation); }, delay);
    };
    wait();
  }

  stop(): void {
    this.generation += 1;
    if (this.timer !== null) this.clearTimer(this.timer);
    this.timer = null;
  }

  /** The player failed: renew now (at most once per cooldown). */
  playerFailed(): void {
    const t = this.now();
    if (t - this.lastErrorRefresh < ERROR_COOLDOWN_MS) return;
    this.lastErrorRefresh = t;
    const generation = this.generation;
    void this.refresh(generation);
  }

  private async refresh(generation: number): Promise<void> {
    if (generation !== this.generation) return;
    try {
      const link = await this.options.mint();
      if (generation !== this.generation || !link.url) return;
      this.options.onFresh(link.url);
      this.start(link);
    } catch {
      if (generation !== this.generation) return;
      this.timer = this.setTimer(() => { void this.refresh(generation); }, RETRY_DELAY_MS);
    }
  }
}
