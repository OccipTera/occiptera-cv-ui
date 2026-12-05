import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readVideoFacts } from './videoFacts.ts';

/** The video element the reader builds: a test controls when its metadata arrives, or that it fails. */
let created: HTMLVideoElement[] = [];
let mode: 'metadata' | 'error' | 'silent' = 'metadata';
let revoked: string[] = [];
let made: string[] = [];

class FakeVideo {
  preload = '';
  onloadedmetadata: (() => void) | null = null;
  onerror: (() => void) | null = null;
  private source = '';
  set src(value: string) {
    this.source = value;
    // The metadata arrives on a later turn, like a real browser.
    queueMicrotask(() => {
      if (mode === 'error') this.onerror?.();
      else if (mode === 'metadata') this.onloadedmetadata?.();
      // 'silent': nothing ever fires; the five-second timeout decides.
    });
  }
  get src(): string {
    return this.source;
  }
  get duration(): number {
    return 7200;
  }
  get videoWidth(): number {
    return 3840;
  }
  get videoHeight(): number {
    return 2160;
  }
  removeAttribute(): void {}
  load(): void {}
}

beforeEach(() => {
  created = [];
  mode = 'metadata';
  revoked = [];
  made = [];
  vi.stubGlobal('HTMLVideoElement', FakeVideo);
  const realCreate = document.createElement.bind(document);
  vi.spyOn(document, 'createElement').mockImplementation((name: string) => {
    const element = name === 'video' ? (new FakeVideo() as unknown as HTMLVideoElement) : realCreate(name);
    if (name === 'video') created.push(element as HTMLVideoElement);
    return element;
  });
  vi.stubGlobal('URL', Object.assign(Object.create(URL) as URL, {
    createObjectURL: (_blob: Blob) => {
      const url = `blob:video-${made.length}`;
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
  vi.restoreAllMocks();
});

describe('reading a video\'s facts', () => {
  it('reports the length and the pixel size once the metadata arrives', async () => {
    const facts = await readVideoFacts(new File(['x'], 'clip.mp4', { type: 'video/mp4' }));
    expect(facts).toEqual({ duration: 7200, width: 3840, height: 2160 });
    expect(created).toHaveLength(1);
    expect(created[0]!.preload).toBe('metadata');
    expect(revoked).toEqual(['blob:video-0']); // the object URL is always freed
  });

  it('resolves null when the video cannot be read', async () => {
    mode = 'error';
    const facts = await readVideoFacts(new File(['x'], 'clip.mp4', { type: 'video/mp4' }));
    expect(facts).toBeNull();
    expect(revoked).toEqual(['blob:video-0']);
  });

  it('resolves null after five seconds when no metadata ever arrives', async () => {
    vi.useFakeTimers();
    try {
      mode = 'silent';
      const facts = readVideoFacts(new File(['x'], 'clip.mp4', { type: 'video/mp4' }));
      vi.advanceTimersByTime(5000);
      await expect(facts).resolves.toBeNull();
      expect(revoked).toEqual(['blob:video-0']);
    } finally {
      vi.useRealTimers();
    }
  });
});
