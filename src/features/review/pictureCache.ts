import { useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useServices } from '@/app/services.tsx';
import type { AuthProvider } from '@/shared/api/auth.ts';
import { fetchBlob } from '@/shared/api/blob.ts';

/** How many pictures the cache holds, and how many bytes of decoded pixels they may use. */
const MAX_PICTURES = 24;
const MAX_BYTES = 150 * 1024 * 1024;

/** A transparent pixel, for an environment that cannot make an object URL (the tests' happy-dom). */
export const BLANK = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';

export interface PictureDeps {
  baseUrl: string;
  auth: AuthProvider;
  fetch?: typeof fetch;
}

interface Entry {
  url: string;
  image: HTMLImageElement;
  bytes: number;
}

interface Flight {
  controller: AbortController;
  promise: Promise<HTMLImageElement>;
  /** A mounted view is waiting for this picture. */
  urgent: boolean;
  /** The bytes are still on their way (decoding does not use the network). */
  downloading: boolean;
}

/** A picture wanted when there is nothing better to fetch (a thumbnail). */
interface Idle {
  promise: Promise<HTMLImageElement>;
  resolve: (image: HTMLImageElement) => void;
  reject: (error: unknown) => void;
  wanted: number;
}

/** A thumbnail is this wide at most; it stays small however large the video is. */
const THUMB_WIDTH = 320;

/** Read a picture and hand back a decoded image. An environment without `decode` still gets one. */
async function decode(url: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = url;
  if (typeof image.decode === 'function') {
    try {
      await image.decode();
    } catch {
      // A browser may reject the decode of a picture it can still draw; trust what it decoded.
      if (!(image.complete && image.naturalWidth > 0)) throw new Error('The picture could not be decoded.');
    }
  }
  return image;
}

/**
 * The pictures the review and fix views show, held as decoded images: at most 24 of them, or 150 MB of
 * decoded pixels, least recently used first. A picture a mounted component is showing is pinned, so it is
 * never evicted, never revoked and does not count against the limits. One cache per query client, so two
 * tests do not share pictures.
 */
class PictureStore {
  private deps: PictureDeps;
  /** Ready pictures, in least-recently-used order. */
  private ready = new Map<string, Entry>();
  private pins = new Map<string, number>();
  private flights = new Map<string, Flight>();
  /** The pictures a prefetch asked for, in priority order: the first one matters most. */
  private prefetched: string[] = [];
  /**
   * Prefetched pictures already asked for under this list, so one that failed, or that the limits pushed out again,
   * is not fetched over and over.
   */
  private tried = new Set<string>();
  /** Pictures waiting for a quiet moment, in the order they were asked for. */
  private idle = new Map<string, Idle>();
  /** Small copies of pictures, as data URLs: they hold no full picture in memory. */
  private thumbs = new Map<string, string>();
  private tokens = new Map<string, number>();
  private listeners = new Set<() => void>();
  /** The pictures whose pixels count against the limits: everything that is not pinned. */
  private counted = new Set<string>();
  private unpinnedBytes = 0;
  private generation = 0;

  constructor(deps: PictureDeps) {
    this.deps = deps;
  }

  setDeps(deps: PictureDeps): void {
    this.deps = deps;
  }

  /** Changes whenever a picture enters or leaves the cache; a number, so React can compare it. */
  readonly version = (): number => this.generation;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private changed(): void {
    this.generation += 1;
    for (const listener of [...this.listeners]) listener();
  }

  /** A picture that is already decoded, or undefined. Touching it makes it the last to be evicted. */
  peek(path: string): HTMLImageElement | undefined {
    const entry = this.ready.get(path);
    if (entry) this.touch(path);
    return entry?.image;
  }

  /** The object URL of a ready picture, or undefined. */
  url(path: string): string | undefined {
    return this.ready.get(path)?.url;
  }

  /** How many times the picture at `path` has been dropped from the cache: it changes when a re-anchor rewrote it. */
  readonly tokenOf = (path: string): number => this.tokens.get(path) ?? 0;

  private touch(path: string): void {
    const entry = this.ready.get(path);
    if (!entry) return;
    this.ready.delete(path);
    this.ready.set(path, entry);
  }

  /** Say a mounted component is showing this path: it is pinned until the returned function runs. */
  pin(path: string): () => void {
    this.pins.set(path, (this.pins.get(path) ?? 0) + 1);
    this.uncount(path); // a pinned picture does not count against the limits
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const left = (this.pins.get(path) ?? 1) - 1;
      if (left > 0) this.pins.set(path, left);
      else this.pins.delete(path);
      this.recount(path); // and once nothing shows it, it counts again
      this.enforce();
    };
  }

  private isPinned(path: string): boolean {
    return this.pins.has(path);
  }

  /** Put a ready picture's pixels in or out of the total the limits are measured against. */
  private count(path: string, entry: Entry, shouldCount: boolean): void {
    const counted = this.counted.has(path);
    if (shouldCount && !counted) {
      this.counted.add(path);
      this.unpinnedBytes += entry.bytes;
    } else if (!shouldCount && counted) {
      this.counted.delete(path);
      this.unpinnedBytes -= entry.bytes;
    }
  }

  /**
   * Load a picture a view is waiting for, from the cache when it is there. It starts at once, ahead of anything
   * speculative. A load that failed or was aborted is not kept, so it can be retried.
   */
  load(path: string): Promise<HTMLImageElement> {
    const entry = this.ready.get(path);
    if (entry) {
      this.touch(path);
      return Promise.resolve(entry.image);
    }
    // A jump to a picture nobody foresaw: it gets the whole line. One that was foreseen keeps its neighbours coming.
    if (!this.prefetched.includes(path)) this.yieldTo(path);
    const flight = this.flights.get(path);
    if (flight) {
      flight.urgent = true;
      return flight.promise;
    }
    return this.start(path, true);
  }

  /** Give up the speculative downloads, so the bandwidth goes to `path`. */
  private yieldTo(path: string): void {
    for (const [other, flight] of [...this.flights]) {
      if (other !== path && !flight.urgent && flight.downloading) {
        this.flights.delete(other);
        flight.controller.abort();
      }
    }
  }

  private start(path: string, urgent: boolean): Promise<HTMLImageElement> {
    const controller = new AbortController();
    const flight: Flight = { controller, urgent, downloading: true, promise: undefined as never };
    this.flights.set(path, flight);
    this.tried.add(path);
    const mine = () => this.flights.get(path) === flight;
    const downloaded = () => {
      flight.downloading = false;
      this.pump();
    };
    flight.promise = this.read(path, controller.signal, downloaded).then(
      (loaded) => {
        if (mine()) this.flights.delete(path);
        this.add(path, loaded);
        this.idle.get(path)?.resolve(loaded.image);
        this.idle.delete(path);
        this.pump();
        return loaded.image;
      },
      (error: unknown) => {
        if (mine()) this.flights.delete(path);
        // Given up on, not failed: whoever still wants it gets it later.
        if (controller.signal.aborted) this.tried.delete(path);
        else {
          this.idle.get(path)?.reject(error);
          this.idle.delete(path);
        }
        this.pump();
        throw error;
      },
    );
    // Nobody may be listening yet (a prefetch): an aborted or failed load must not surface as an unhandled rejection.
    flight.promise.catch(() => undefined);
    return flight.promise;
  }

  /** When nothing is downloading, fetch the next picture worth having: one at a time, so a wanted one is never crowded out. */
  private pump(): void {
    if ([...this.flights.values()].some((flight) => flight.downloading)) return;
    const wanted = (path: string) => !this.ready.has(path) && !this.flights.has(path);
    const next = this.prefetched.find((path) => wanted(path) && !this.tried.has(path)) ?? [...this.idle.keys()].find(wanted);
    if (next !== undefined) void this.start(next, false).catch(() => undefined);
  }

  /**
   * A small copy of the picture at `path`, fetched when nothing else is wanted. The full picture is not pinned: it
   * stays in the cache only within its limits. `cancel` says the copy is no longer needed.
   */
  thumbnail(path: string): { promise: Promise<string>; cancel: () => void } {
    const made = this.thumbs.get(path);
    if (made) return { promise: Promise.resolve(made), cancel: () => undefined };
    const entry = this.ready.get(path);
    let source: Promise<HTMLImageElement>;
    let cancel = () => undefined as void;
    if (entry) source = Promise.resolve(entry.image);
    else {
      let idle = this.idle.get(path);
      if (!idle) {
        let resolve!: Idle['resolve'];
        let reject!: Idle['reject'];
        const promise = new Promise<HTMLImageElement>((yes, no) => {
          resolve = yes;
          reject = no;
        });
        promise.catch(() => undefined);
        idle = { promise, resolve, reject, wanted: 0 };
        this.idle.set(path, idle);
      }
      idle.wanted += 1;
      source = idle.promise;
      const held = idle;
      cancel = () => {
        held.wanted -= 1;
        if (held.wanted === 0 && this.idle.get(path) === held) this.idle.delete(path);
      };
    }
    const promise = source.then((image) => {
      const small = shrink(image);
      if (small) this.thumbs.set(path, small);
      // Without a canvas (the tests' DOM) the full picture stands in.
      return small ?? this.ready.get(path)?.url ?? BLANK;
    });
    promise.catch(() => undefined);
    this.pump();
    return { promise, cancel };
  }

  private async read(path: string, signal: AbortSignal, downloaded: () => void): Promise<Entry> {
    const blob = await fetchBlob(path, {
      baseUrl: this.deps.baseUrl,
      auth: this.deps.auth,
      ...(this.deps.fetch ? { fetch: this.deps.fetch } : {}),
      signal,
    });
    downloaded();
    const url = typeof URL.createObjectURL === 'function' ? URL.createObjectURL(blob) : BLANK;
    try {
      const image = await decode(url);
      // A load that was given up on while the picture was decoded must not keep its object URL.
      if (signal.aborted) throw new DOMException('aborted', 'AbortError');
      return { url, image, bytes: image.naturalWidth * image.naturalHeight * 4 };
    } catch (error) {
      if (url !== BLANK && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(url);
      throw error;
    }
  }

  private add(path: string, entry: Entry): void {
    const existing = this.ready.get(path);
    if (existing) this.forget(path, existing);
    this.ready.set(path, entry);
    this.count(path, entry, !this.isPinned(path));
    this.changed();
    // Arrivals land in whatever order the network gives them: put the prefetched pictures back in
    // priority order (lowest priority first, so the highest ends up the most recently used) before
    // the limits bite, or a late low-priority picture can evict a high-priority one.
    for (let index = this.prefetched.length - 1; index >= 0; index -= 1) {
      const prefetched = this.prefetched[index]!;
      if (this.ready.has(prefetched)) this.touch(prefetched);
    }
    this.enforce();
  }

  private forget(path: string, entry: Entry): void {
    this.ready.delete(path);
    this.count(path, entry, false);
    if (entry.url && entry.url !== BLANK && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(entry.url);
  }

  /** A picture that is ready and not pinned counts against the limits. */
  private uncount(path: string): void {
    const entry = this.ready.get(path);
    if (entry) this.count(path, entry, false);
  }

  private recount(path: string): void {
    const entry = this.ready.get(path);
    if (entry) this.count(path, entry, !this.isPinned(path));
  }

  /** Drop the pictures at these paths, so a component showing one loads it again (a re-anchor rewrote them). */
  drop(paths: readonly string[]): void {
    for (const path of paths) {
      const entry = this.ready.get(path);
      if (entry) this.forget(path, entry);
      // A load still on its way would bring the old picture back.
      const flight = this.flights.get(path);
      if (flight) {
        this.flights.delete(path);
        flight.controller.abort();
      }
      this.thumbs.delete(path);
      this.tokens.set(path, (this.tokens.get(path) ?? 0) + 1);
    }
    this.changed();
    this.pump();
  }

  /**
   * Fetch the missing pictures one after another, in priority order: the first path matters most. The lowest
   * priority is the first to be evicted, and a load that is no longer wanted is aborted.
   */
  prefetch(paths: readonly string[]): void {
    this.prefetched = [...paths];
    this.tried.clear();
    // Lowest priority first, so the highest priority ends up the most recently used.
    for (let index = paths.length - 1; index >= 0; index -= 1) {
      const path = paths[index]!;
      this.touch(path);
    }
    this.abortUnwanted();
    this.pump();
  }

  private abortUnwanted(): void {
    for (const [path, flight] of [...this.flights]) {
      if (!this.isPinned(path) && !this.prefetched.includes(path)) {
        this.flights.delete(path);
        flight.controller.abort();
      }
    }
  }

  /** Keep the unpinned pictures within the two limits, the least recently used first. */
  private enforce(): void {
    while (this.counted.size > MAX_PICTURES || this.unpinnedBytes > MAX_BYTES) {
      const victim = [...this.ready.keys()].find((path) => !this.isPinned(path));
      if (victim === undefined) return; // everything left is pinned: the limits cannot be met without it
      const entry = this.ready.get(victim);
      if (entry) this.forget(victim, entry);
    }
  }
}

/** A small JPEG of a picture as a data URL, or null where there is no canvas. */
function shrink(image: HTMLImageElement): string | null {
  const scale = Math.min(1, THUMB_WIDTH / image.naturalWidth);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext?.('2d');
  if (!context) return null;
  try {
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.8);
  } catch {
    return null;
  }
}

const caches = new WeakMap<object, PictureStore>();

/** The one cache for this query client: tests get their own, so they do not share pictures. */
export function pictureCacheFor(queryClient: object, deps: PictureDeps): PictureStore {
  const existing = caches.get(queryClient);
  if (existing) {
    existing.setDeps(deps);
    return existing;
  }
  const store = new PictureStore(deps);
  caches.set(queryClient, store);
  return store;
}

/** The cache for the query client the app is running on. */
export function usePictureCache(): PictureStore {
  const queryClient = useQueryClient();
  const { config, auth, streamFetch } = useServices();
  return pictureCacheFor(queryClient, { baseUrl: config.apiBaseUrl, auth, ...(streamFetch ? { fetch: streamFetch } : {}) });
}

/** A small copy of the picture at `path` (see `thumbnail`), or undefined while it is on its way or when `path` is null. */
export function useThumbnail(path: string | null | undefined): string | undefined {
  const cache = usePictureCache();
  useSyncExternalStore(cache.subscribe, cache.version, cache.version);
  const token = cache.tokenOf(path ?? '');
  const [made, setMade] = useState<{ path: string; token: number; url: string } | null>(null);
  useEffect(() => {
    if (!path) return;
    let live = true;
    const { promise, cancel } = cache.thumbnail(path);
    promise.then(
      (url) => {
        if (live) setMade({ path, token, url });
      },
      () => undefined,
    );
    return () => {
      live = false;
      cancel();
    };
  }, [cache, path, token]);
  return made && made.path === path && made.token === token ? made.url : undefined;
}

export interface Picture {
  /** The object URL of the picture at `path`, or undefined while it is on its way or when it failed. */
  url: string | undefined;
  /** The load failed; call `retry` to try again. */
  failed: boolean;
  /** Load the picture again, after a failure. */
  retry: () => void;
}

/**
 * The picture at `path`, loaded through the cache. `path` is the picture's API path exactly as the server
 * sent it (it carries the preview's ETag as `v=`), so a re-anchor's new picture is a new key.
 */
export function usePicture(path: string | null | undefined): Picture {
  const cache = usePictureCache();
  // A change in the cache (a picture arrived, or a re-anchor dropped one) must re-render the component.
  useSyncExternalStore(cache.subscribe, cache.version, cache.version);
  // A drop (a re-anchor rewrote the picture) must make a mounted component load it again.
  const token = cache.tokenOf(path ?? '');
  const [attempt, setAttempt] = useState(0);
  const [failure, setFailure] = useState<{ path: string; attempt: number } | null>(null);
  const failed = Boolean(path) && failure?.path === path && failure?.attempt === attempt;

  useEffect(() => {
    if (!path) return;
    const release = cache.pin(path);
    let live = true;
    cache
      .load(path)
      .then(
        () => {
          if (live) setFailure(null);
        },
        () => {
          // A load given up because the picture was dropped is not a failure: it is asked for again.
          if (live && cache.tokenOf(path) === token) setFailure({ path, attempt });
        },
      );
    return () => {
      live = false;
      release();
    };
  }, [cache, path, token, attempt]);

  return { url: path ? cache.url(path) : undefined, failed, retry: () => setAttempt((n) => n + 1) };
}
