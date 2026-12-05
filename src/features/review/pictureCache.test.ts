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
    this.naturalWidth = size.width;
    this.naturalHeight = size.height;
  }
  get src(): string {
    return this.source;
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
let revoked: string[] = [];
let made: string[] = [];

function fakeFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = String(input);
  const signal = init?.signal ?? new AbortController().signal;
  sent.push({ url, signal });
  const held = [...hold].some((path) => url.endsWith(path));
  return new Promise<Response>((resolve, reject) => {
    const abort = () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
    if (signal.aborted) return abort();
    signal.addEventListener('abort', abort, { once: true });
    if (held) return;
    queueMicrotask(() => {
      signal.removeEventListener('abort', abort);
      if (refuse?.(url)) return reject(Object.assign(new Error('not found'), { name: 'ApiError' }));
      resolve(new Response(new Blob([url], { type: 'image/jpeg' }), { status: 200 }));
    });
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
    hold = new Set(['b.jpg', 'c.jpg']); // these stay on their way until the cache gives up on them
    cache.prefetch(['a.jpg', 'b.jpg', 'c.jpg']);
    await tick();
    cache.prefetch(['a.jpg']);
    await tick();
    const signalOf = (url: string) => sent.filter((entry) => entry.url.endsWith(url)).at(-1)!.signal;
    expect(signalOf('a.jpg').aborted).toBe(false);
    expect(signalOf('b.jpg').aborted).toBe(true);
    expect(signalOf('c.jpg').aborted).toBe(true);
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
});