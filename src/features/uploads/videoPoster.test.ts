import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readVideoPoster } from './videoPoster.ts';

/** The video element the reader builds: a test controls when its metadata arrives, the seek, or that it fails. */
let created: HTMLVideoElement[] = [];
let mode: 'poster' | 'error' | 'silent' | 'no-context' = 'poster';
let revoked: string[] = [];
let made: string[] = [];
let seeks: number[] = [];
let canvases: HTMLCanvasElement[] = [];
let draws: unknown[][] = [];

class FakeVideo {
  preload = '';
  muted = false;
  playsInline = false;
  onloadedmetadata: (() => void) | null = null;
  onseeked: (() => void) | null = null;
  onerror: (() => void) | null = null;
  private source = '';
  set src(value: string) {
    this.source = value;
    // The metadata arrives on a later turn, like a real browser.
    queueMicrotask(() => {
      if (mode === 'error') this.onerror?.();
      else if (mode !== 'silent') this.onloadedmetadata?.();
      // 'silent': nothing ever fires; the five-second timeout decides.
    });
  }
  get src(): string {
    return this.source;
  }
  set currentTime(value: number) {
    seeks.push(value);
    queueMicrotask(() => this.onseeked?.());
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

class FakeCanvas {
  width = 0;
  height = 0;
  getContext(kind: string): CanvasRenderingContext2D | null {
    if (kind !== '2d' || mode === 'no-context') return null;
    return {
      drawImage: (...args: unknown[]) => {
        draws.push(args);
      },
    } as unknown as CanvasRenderingContext2D;
  }
  toDataURL(): string {
    return 'data:image/jpeg;base64,POSTER';
  }
}

beforeEach(() => {
  created = [];
  mode = 'poster';
  revoked = [];
  made = [];
  seeks = [];
  canvases = [];
  draws = [];
  vi.stubGlobal('HTMLVideoElement', FakeVideo);
  const realCreate = document.createElement.bind(document);
  vi.spyOn(document, 'createElement').mockImplementation((name: string) => {
    const element =
      name === 'video' ? (new FakeVideo() as unknown as HTMLVideoElement)
        : name === 'canvas' ? (new FakeCanvas() as unknown as HTMLCanvasElement)
          : realCreate(name);
    if (name === 'video') created.push(element as HTMLVideoElement);
    if (name === 'canvas') canvases.push(element as HTMLCanvasElement);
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

describe('reading a video\'s poster frame', () => {
  it('resolves the frame once it is drawn, keeping the aspect', async () => {
    const poster = await readVideoPoster(new File(['x'], 'clip.mp4', { type: 'video/mp4' }));
    expect(poster).toBe('data:image/jpeg;base64,POSTER');
    expect(created).toHaveLength(1);
    expect(created[0]!.preload).toBe('metadata');
    expect(created[0]!.muted).toBe(true);
    expect(created[0]!.playsInline).toBe(true);
    // The seek lands on min(1, duration/2): one second of the 7200 s video.
    expect(seeks).toEqual([1]);
    // The canvas is 160 px wide, keeping the 3840x2160 aspect: 160x90.
    expect(canvases).toHaveLength(1);
    expect(canvases[0]!.width).toBe(160);
    expect(canvases[0]!.height).toBe(90);
    expect(draws).toHaveLength(1);
    expect(revoked).toEqual(['blob:video-0']); // the object URL is always freed
  });

  it('resolves null when the video cannot be read', async () => {
    mode = 'error';
    const poster = await readVideoPoster(new File(['x'], 'clip.mp4', { type: 'video/mp4' }));
    expect(poster).toBeNull();
    expect(revoked).toEqual(['blob:video-0']);
  });

  it('resolves null when the canvas has no 2d context', async () => {
    mode = 'no-context';
    const poster = await readVideoPoster(new File(['x'], 'clip.mp4', { type: 'video/mp4' }));
    expect(poster).toBeNull();
    expect(revoked).toEqual(['blob:video-0']);
  });

  it('resolves null after five seconds when no frame ever arrives', async () => {
    vi.useFakeTimers();
    try {
      mode = 'silent';
      const poster = readVideoPoster(new File(['x'], 'clip.mp4', { type: 'video/mp4' }));
      vi.advanceTimersByTime(5000);
      await expect(poster).resolves.toBeNull();
      expect(revoked).toEqual(['blob:video-0']);
    } finally {
      vi.useRealTimers();
    }
  });
});