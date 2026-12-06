import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { noAuth } from '@/shared/api/auth.ts';
import { pictureCacheFor } from './pictureCache.ts';

/** What the fake pictures report as their size, so the byte limit can be reached with a few of them. */
const size = { width: 1, height: 1 };

class FakeImage {
  naturalWidth = 0;
  naturalHeight = 0;
  complete = true;
  private source = '';
  set src(value: string) {
    this.source = value;
    this.naturalWidth = decodeFails ? 0 : size.width;
    this.naturalHeight = decodeFails ? 0 : size.height;
  }
  get src(): string {
    return this.source;
  }
  decode(): Promise<void> {
    if (decodeGate) return decodeGate;
    return decodeFails ? Promise.reject(new Error('The picture could not be decoded.')) : Promise.resolve();
  }
}

interface Sent {
  url: string;
  signal: AbortSignal;
}

/** The pictures the cache asks for, in order, and whether each one was refused. */
let sent: Sent[] = [];
let refuse: ((url: string) => boolean) | null = null;
/** Picture paths whose answer is held back, so a prefetch can be aborted while it is on its way. */
let hold = new Set<string>();
/** Picture paths whose answer waits on a gate the test releases, so arrivals can land out of order. */
let gates = new Map<string, Promise<void>>();
/** When set, every picture reports no pixels and its decode rejects. */
let decodeFails = false;
/** When set, every decode waits on this promise. */
let decodeGate: Promise<void> | null = null;
let revoked: string[] = [];
let made: string[] = [];

function fakeFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = String(input);
  const signal = init?.signal ?? new AbortController().signal;
  sent.push({ url, signal });
  const held = [...hold].some((path) => url.endsWith(path));
  const gate = [...gates.entries()].find(([path]) => url.endsWith(path))?.[1];
  return new Promise<Response>((resolve, reject) => {
    const abort = () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
    if (signal.aborted) return abort();
    signal.addEventListener('abort', abort, { once: true });
    if (held) return;
    const answer = () => {
      signal.removeEventListener('abort', abort);
      if (refuse?.(url)) return reject(Object.assign(new Error('not found'), { name: 'ApiError' }));
      resolve(new Response(new Blob([url], { type: 'image/jpeg' }), { status: 200 }));
    };
    if (gate) void gate.then(answer);
    else queueMicrotask(answer);
  });
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function store() {
  return pictureCacheFor({} as object, { baseUrl: 'http://api.test', auth: noAuth, fetch: fakeFetch as unknown as typeof fetch });
}

beforeEach(() => {
  size.width = 1;
  size.height = 1;
  sent = [];
  refuse = null;
  hold = new Set();
  gates = new Map();
  decodeFails = false;
  decodeGate = null;
  revoked = [];
  made = [];
  vi.stubGlobal('Image', FakeImage);
  vi.stubGlobal('URL', Object.assign(Object.create(URL) as URL, {
    createObjectURL: (_blob: Blob) => {
      const url = `blob:picture-${made.length}`;
      made.push(url);
      return url;
    },
    revokeObjectURL: (url: string) => {
      revoked.push(url);
    },
  }));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the picture cache', () => {
  it('holds at most 24 pictures and evicts the least recently used one, freeing its object URL', async () => {
    const cache = store();
    const paths = Array.from({ length: 25 }, (_, n) => `previews/${String(n).padStart(6, '0')}.jpg`);
    for (const path of paths) await cache.load(path);
    expect(cache.peek(paths[0]!)).toBeUndefined(); // the first one asked for is gone
    expect(cache.peek(paths[24]!)).toBeDefined(); // the last one asked for is kept
    expect(revoked).toEqual(['blob:picture-0']);
    expect(cache.url(paths[24]!)).toBe('blob:picture-24');
  });

  it('evicts on the byte limit too, least recently used first', async () => {
    // 5000 x 3900 pixels is 78 MB of decoded pixels: two of them fit in the 150 MB limit, three do not.
    size.width = 5000;
    size.height = 3900;
    const cache = store();
    await cache.load('a.jpg');
    await cache.load('b.jpg');
    await cache.load('c.jpg');
    expect(cache.peek('a.jpg')).toBeUndefined(); // the first one asked for is gone
    expect(cache.peek('b.jpg')).toBeDefined();
    expect(cache.peek('c.jpg')).toBeDefined();
    expect(revoked).toEqual(['blob:picture-0']);
  });

  it('keeps a picture a component is showing, however many are asked for after it', async () => {
    const cache = store();
    const release = cache.pin('pinned.jpg');
    await cache.load('pinned.jpg');
    for (let n = 0; n < 40; n += 1) await cache.load(`previews/${n}.jpg`);
    expect(cache.url('pinned.jpg')).toBe('blob:picture-0'); // kept, while 40 more were asked for
    expect(revoked).not.toContain('blob:picture-0');
    release();
    // Once nothing shows it, it counts against the limits like any other: it is the oldest, so it goes first.
    expect(cache.url('pinned.jpg')).toBeUndefined();
    expect(revoked).toContain('blob:picture-0');
  });

  it('aborts the prefetches that fell out of the list', async () => {
    const cache = store();
    hold = new Set(['b.jpg']); // stays on its way until the cache gives up on it
    cache.prefetch(['a.jpg', 'b.jpg', 'c.jpg']);
    await tick();
    cache.prefetch(['a.jpg']);
    await tick();
    const signalOf = (url: string) => sent.filter((entry) => entry.url.endsWith(url)).at(-1)!.signal;
    expect(signalOf('a.jpg').aborted).toBe(false);
    expect(signalOf('b.jpg').aborted).toBe(true);
    expect(sent.some((entry) => entry.url.endsWith('c.jpg'))).toBe(false); // never started
  });

  const asked = () => sent.map((entry) => entry.url.split('api.test').at(-1)!);
  const signalOf = (url: string) => sent.filter((entry) => entry.url.endsWith(url)).at(-1)!.signal;

  it('fetches ahead one picture at a time, and none while a view is waiting for one', async () => {
    let release!: () => void;
    gates.set('now.jpg', new Promise<void>((resolve) => {
      release = resolve;
    }));
    const cache = store();
    void cache.load('now.jpg');
    cache.prefetch(['now.jpg', 'b.jpg', 'c.jpg']);
    await tick();
    expect(asked()).toEqual(['now.jpg']);
    hold = new Set(['b.jpg']);
    release();
    await tick();
    expect(asked()).toEqual(['now.jpg', 'b.jpg']);
  });

  it('keeps the download of the picture wanted next, and gives a jump the whole line', async () => {
    hold = new Set(['b.jpg']);
    const cache = store();
    cache.prefetch(['a.jpg', 'b.jpg']);
    await tick();
    void cache.load('b.jpg').catch(() => undefined); // stepping onto it: carried on, not started again
    expect(asked()).toEqual(['a.jpg', 'b.jpg']);
    expect(signalOf('b.jpg').aborted).toBe(false);

    const other = store();
    sent = [];
    other.prefetch(['b.jpg']);
    await tick();
    await other.load('far.jpg');
    expect(sent.find((entry) => entry.url.endsWith('b.jpg'))!.signal.aborted).toBe(true);
  });

  it('makes thumbnails after everything else, without keeping the full picture pinned', async () => {
    size.width = 5000;
    size.height = 3900; // 78 MB decoded: two fit
    const cache = store();
    const made = [cache.thumbnail('t1.jpg'), cache.thumbnail('t2.jpg'), cache.thumbnail('t3.jpg')];
    await Promise.all(made.map((thumb) => thumb.promise));
    expect(['t1.jpg', 't2.jpg', 't3.jpg'].filter((path) => cache.peek(path))).toHaveLength(2);
  });

  it('does not fetch a thumbnail nobody wants any more', async () => {
    hold = new Set(['a.jpg']);
    const cache = store();
    cache.prefetch(['a.jpg']);
    const thumb = cache.thumbnail('t.jpg');
    thumb.cancel();
    cache.prefetch([]);
    await tick();
    expect(asked()).toEqual(['a.jpg']);
  });

  it('does not keep a picture that failed to load, so it can be asked for again', async () => {
    refuse = () => true;
    const cache = store();
    await expect(cache.load('broken.jpg')).rejects.toThrow();
    refuse = null;
    await cache.load('broken.jpg');
    expect(cache.peek('broken.jpg')).toBeDefined();
    expect(sent.filter((entry) => entry.url.endsWith('broken.jpg'))).toHaveLength(2);
  });

  it('a picture already in the cache is not asked for again', async () => {
    const cache = store();
    await cache.load('a.jpg');
    await cache.load('a.jpg');
    expect(sent.filter((entry) => entry.url.endsWith('a.jpg'))).toHaveLength(1);
  });

  it('evicts the lowest-priority prefetch first, however the arrivals land', async () => {
    // 5000 x 3900 pixels is 78 MB of decoded pixels: two of them fit in the 150 MB limit, three do not.
    size.width = 5000;
    size.height = 3900;
    const cache = store();
    // Hold the highest-priority picture so it arrives last: the arrival order is not the priority order.
    let release!: () => void;
    gates.set('a.jpg', new Promise<void>((resolve) => {
      release = resolve;
    }));
    cache.prefetch(['a.jpg', 'b.jpg', 'c.jpg']);
    await tick(); // b and c have arrived; a is held back
    release();
    await tick();
    expect(cache.peek('c.jpg')).toBeUndefined(); // the lowest priority (last in the list) goes first
    expect(cache.peek('a.jpg')).toBeDefined();
    expect(cache.peek('b.jpg')).toBeDefined();
  });

  it('frees the object URL when the picture could not be decoded', async () => {
    decodeFails = true;
    const cache = store();
    await expect(cache.load('broken.jpg')).rejects.toThrow();
    decodeFails = false;
    expect(made).toEqual(['blob:picture-0']);
    expect(revoked).toEqual(['blob:picture-0']);
    // The failure is not kept, so the picture can be asked for again.
    await cache.load('broken.jpg');
    expect(cache.peek('broken.jpg')).toBeDefined();
  });

  it('frees the object URL when the load was aborted after the URL was made', async () => {
    let releaseDecode!: () => void;
    decodeGate = new Promise<void>((resolve) => {
      releaseDecode = resolve;
    });
    const cache = store();
    cache.prefetch(['a.jpg']);
    await tick();
    await tick();
    expect(made).toEqual(['blob:picture-0']); // the fetch answered: the object URL exists, the decode is held
    cache.prefetch([]); // given up on: the load is aborted while the decode is held
    releaseDecode();
    await tick();
    expect(revoked).toEqual(['blob:picture-0']);
  });
});

describe('dropping a picture that is still loading', () => {
  it('gives the load up, so the old picture cannot come back, and the next load asks again', async () => {
    const cache = store();
    hold.add('/p/a.jpg');
    const first = cache.load('/p/a.jpg');
    await tick();
    cache.drop(['/p/a.jpg']);
    await expect(first).rejects.toThrow();
    expect(sent[0]!.signal.aborted).toBe(true);
    hold.clear();
    await cache.load('/p/a.jpg');
    expect(sent).toHaveLength(2);
  });
});
