import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import annotated from '@/test/fixtures/job-workspace-annotated.json';
import { json, mockApi } from '@/test/mockApi.ts';
import { renderApp } from '@/test/renderApp.tsx';
import { detailTiming } from './useSourceDetail.ts';
import { forgetTickets, videoRetry } from './useVideoLink.ts';

/**
 * The player on the smooth copy, and the original's full resolution when a frame is paused. Every video element behaves like a
 * browser's, one by one: it has its own time, its own frame callback and its own link. Frames are 1/30 s apart. The original's
 * timeline starts 0.1 s late, the copy's 0.3 s late: the frame table is lined up to each separately.
 */
const ORIGINAL_SHIFT = 0.1;
const COPY_SHIFT = 0.3;
const TABLE = { v: 1, timescale: 90000, firstPts: 0, count: 60, runs: [[60, 3000]], keyframes: [0], rotation: 0 };
const startOf = (n: number, shift: number) => (n * 3000) / 90000 + shift;
const midOf = (n: number, shift: number) => startOf(n, shift) + 1 / 60;

interface Fake {
  time: number;
  callback: ((now: number, meta: { mediaTime: number }) => void) | null;
  targets: number[];
  loads: number;
  plays: number;
  pauses: number;
}
const fakes = new WeakMap<HTMLVideoElement, Fake>();
const fake = (element: HTMLVideoElement): Fake => {
  let state = fakes.get(element);
  if (!state) {
    state = { time: 0, callback: null, targets: [], loads: 0, plays: 0, pauses: 0 };
    fakes.set(element, state);
  }
  return state;
};
let mainPlaying = false;
/** The element whose `seeking` is true. */
let seekingEl: HTMLVideoElement | null = null;
const proto = window.HTMLVideoElement.prototype;
const saved = new Map<string, PropertyDescriptor | undefined>();
function define(name: string, descriptor: PropertyDescriptor) {
  saved.set(name, Object.getOwnPropertyDescriptor(proto, name));
  Object.defineProperty(proto, name, { configurable: true, ...descriptor });
}

beforeEach(() => {
  mainPlaying = false;
  seekingEl = null;
  forgetTickets();
  window.localStorage.clear();
  define('currentTime', {
    get(this: HTMLVideoElement) {
      return fake(this).time;
    },
    set(this: HTMLVideoElement, value: number) {
      fake(this).time = value;
      fake(this).targets.push(value);
    },
  });
  define('readyState', { get: () => 4 });
  define('duration', { get: () => 2.5 });
  define('paused', { get: () => !mainPlaying });
  define('seeking', { get(this: HTMLVideoElement) { return this === seekingEl; } });
  define('requestVideoFrameCallback', {
    value(this: HTMLVideoElement, callback: Fake['callback']) {
      fake(this).callback = callback;
      return 1;
    },
  });
  define('cancelVideoFrameCallback', { value: () => undefined });
  define('play', {
    value(this: HTMLVideoElement) {
      fake(this).plays += 1;
      return Promise.resolve();
    },
  });
  define('pause', {
    value(this: HTMLVideoElement) {
      fake(this).pauses += 1;
    },
  });
  define('load', {
    value(this: HTMLVideoElement) {
      fake(this).loads += 1;
    },
  });
});
afterEach(() => {
  for (const [name, descriptor] of saved) {
    if (descriptor) Object.defineProperty(proto, name, descriptor);
    else delete (proto as unknown as Record<string, unknown>)[name];
  }
  saved.clear();
  vi.restoreAllMocks();
  vi.useRealTimers();
  window.localStorage.clear();
});

const main = () => screen.getByLabelText('Video') as HTMLVideoElement;
const second = () => document.querySelector('video[preload="none"]') as HTMLVideoElement;
const present = (element: HTMLVideoElement, mediaTime: number) => act(() => fake(element).callback?.(0, { mediaTime }));
const seeked = (element: HTMLVideoElement) => act(() => void fireEvent(element, new Event('seeked')));
const frameLabel = (text: string) => screen.getByText(text, { selector: '.video-time' });

const baseMedia = { videoUrl: '/api/v1/jobs/1001/video', frameTableState: 'ready', frameTableUrl: '/api/v1/jobs/1001/video/frames?v=clip.mp4', displayWidth: 3840, displayHeight: 2160 };
const copy = (state: string, extra: Record<string, unknown> = {}) => ({ ...baseMedia, playback: { state, height: 1080, ...extra } });

type TicketCall = { rendition?: string };
async function open(media: Record<string, unknown>, options: { ticket?: (call: TicketCall) => Response | object } = {}) {
  const mock = mockApi();
  const state = { media };
  const tickets: TicketCall[] = [];
  mock.on('GET', '/api/v1/jobs/:id', () => ({
    ...annotated,
    workflow: { steps: { annotate: 'done', track: 'available' }, unlockedUpTo: 'track' },
    video: { fileName: 'clip.mp4', width: 3840, height: 2160, fps: 30, frameCount: 60 },
    media: state.media,
  }));
  mock.on('GET', '/api/v1/jobs/:id/video/frames', () => TABLE);
  mock.on('POST', '/api/v1/jobs/:id/video-ticket', async (request) => {
    const body = (await request.json()) as TicketCall;
    tickets.push(body);
    return options.ticket?.(body) ?? { ticket: `t-${body.rendition}`, expiresIn: 1800, rendition: body.rendition };
  });
  const view = await renderApp('/jobs/1001/annotate', mock);
  await screen.findByRole('toolbar', { name: 'Tools' });
  await waitFor(() => expect(fake(main()).callback).not.toBeNull());
  return { ...view, mock, state, tickets };
}

/** Open on the smooth copy and see its first picture. */
async function onCopy() {
  const view = await open(copy('ready'));
  await waitFor(() => expect(main().getAttribute('src')).toContain('ticket=t-playback'));
  await present(main(), COPY_SHIFT);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Draw box' })).toBeEnabled());
  return view;
}

describe('which file plays', () => {
  it.each([['ready', 'playback'], ['pending', 'source'], ['failed', 'source'], ['skipped', 'source'], ['none', 'source']])(
    'with the copy %s plays the %s',
    async (state, rendition) => {
      const { tickets } = await open(copy(state));
      await waitFor(() => expect(main().getAttribute('src')).toContain(`ticket=t-${rendition}`));
      expect(tickets.map((t) => t.rendition)).toEqual([rendition]);
    },
  );

  it('plays the original for a workspace that says nothing of a copy', async () => {
    const { tickets } = await open(baseMedia);
    await waitFor(() => expect(main().getAttribute('src')).toContain('ticket=t-source'));
    expect(tickets.map((t) => t.rendition)).toEqual(['source']);
    expect(screen.queryByRole('button', { name: /Smooth copy/ })).toBeNull();
  });

  it('plays the original when the server says the copy is not ready after all', async () => {
    const { tickets } = await open(copy('ready'), {
      ticket: (call) => (call.rendition === 'playback' ? json({ code: 'video.playback_not_ready', title: 'Not ready' }, 409) : { ticket: 't-source', expiresIn: 1800, rendition: 'source' }),
    });
    await waitFor(() => expect(main().getAttribute('src')).toContain('ticket=t-source'));
    expect(tickets.map((t) => t.rendition)).toEqual(['playback', 'source']);
    expect(screen.queryByRole('button', { name: /Smooth copy/ })).toBeNull();
    expect(screen.getByText('Showing the original video; the smoother copy could not be loaded.')).toBeInTheDocument();
  });

  it('moves to the copy at the next pause, on the same frame, when it turns ready during the session', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { state } = await open(copy('pending'));
    await waitFor(() => expect(main().getAttribute('src')).toContain('ticket=t-source'));
    await present(main(), ORIGINAL_SHIFT);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Draw box' })).toBeEnabled());
    await userEvent.click(screen.getByRole('button', { name: 'Next frame' }));
    await seeked(main());
    await present(main(), startOf(1, ORIGINAL_SHIFT));
    await userEvent.click(screen.getByRole('button', { name: 'Next frame' }));
    await seeked(main());
    await present(main(), startOf(2, ORIGINAL_SHIFT));
    expect(frameLabel('Frame 2')).toBeInTheDocument();

    // Playing: the copy waits.
    mainPlaying = true;
    act(() => void fireEvent(main(), new Event('play')));
    state.media = copy('ready');
    await act(() => vi.advanceTimersByTimeAsync(16_000));
    await waitFor(() => expect(screen.queryByText(/is being prepared/)).toBeNull());
    expect(main().getAttribute('src')).toContain('ticket=t-source');

    // Paused: it takes over, and the frame that was on screen is put back by the copy's own times.
    mainPlaying = false;
    act(() => void fireEvent(main(), new Event('pause')));
    await waitFor(() => expect(main().getAttribute('src')).toContain('ticket=t-playback'));
    await present(main(), COPY_SHIFT); // the copy's first picture: its own offset
    await waitFor(() => expect(fake(main()).targets.at(-1)).toBeCloseTo(midOf(2, COPY_SHIFT), 6));
    await seeked(main());
    await present(main(), startOf(2, COPY_SHIFT));
    expect(frameLabel('Frame 2')).toBeInTheDocument();
  });
});

describe('a copy that cannot be had or kept', () => {
  const failed = () => act(() => void fireEvent(main(), new Event('error')));

  it('is given up after it fails to load three times, and the original shows the frame that was on screen', async () => {
    const saved = videoRetry.delays;
    videoRetry.delays = [5, 5];
    try {
      const { tickets } = await onCopy();
      await userEvent.click(screen.getByRole('button', { name: 'Next frame' }));
      await seeked(main());
      await present(main(), startOf(1, COPY_SHIFT));
      await userEvent.click(screen.getByRole('button', { name: 'Next frame' }));
      await seeked(main());
      await present(main(), startOf(2, COPY_SHIFT));
      expect(frameLabel('Frame 2')).toBeInTheDocument();
      await failed();
      await failed();
      expect(main().getAttribute('src')).toContain('ticket=t-playback');
      await failed();
      await waitFor(() => expect(main().getAttribute('src')).toContain('ticket=t-source'));
      expect(tickets.map((t) => t.rendition)).toContain('source');
      fake(main()).time = 0; // a new file starts at its beginning
      await present(main(), ORIGINAL_SHIFT); // the original's own first picture
      await waitFor(() => expect(fake(main()).targets.at(-1)).toBeCloseTo(midOf(2, ORIGINAL_SHIFT), 6));
      await seeked(main());
      await present(main(), startOf(2, ORIGINAL_SHIFT));
      expect(frameLabel('Frame 2')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Smooth copy/ })).toBeNull();
    } finally {
      videoRetry.delays = saved;
    }
  });

  it('draws nothing on the original again until that element shows its first picture', async () => {
    const saved = videoRetry.delays;
    videoRetry.delays = [5, 5];
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      // The original's first-frame time is known from the start, then the copy takes over, then fails.
      const { state } = await open(copy('pending'));
      await waitFor(() => expect(main().getAttribute('src')).toContain('ticket=t-source'));
      await present(main(), ORIGINAL_SHIFT);
      await waitFor(() => expect(screen.getByRole('button', { name: 'Draw box' })).toBeEnabled());
      state.media = copy('ready');
      await act(() => vi.advanceTimersByTimeAsync(16_000));
      await waitFor(() => expect(screen.queryByText(/is being prepared/)).toBeNull());
      await act(() => vi.advanceTimersByTimeAsync(100));
      await waitFor(() => expect(main().getAttribute('src')).toContain('ticket=t-playback'));
      fake(main()).time = 0;
      await present(main(), COPY_SHIFT);
      await failed();
      await failed();
      await failed();
      await waitFor(() => expect(main().getAttribute('src')).toContain('ticket=t-source'));
      // Its time is known, so it is lined up at once, but nothing is on the element yet.
      expect(screen.getByRole('button', { name: 'Draw box' })).toBeDisabled();
      fake(main()).time = 0;
      await present(main(), ORIGINAL_SHIFT);
      await waitFor(() => expect(screen.getByRole('button', { name: 'Draw box' })).toBeEnabled());
    } finally {
      videoRetry.delays = saved;
    }
  });

  it('asks again for the copy after a failed ask that was not a refusal, and stops asking once it is ready or failed', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let calls = 0;
    const { state, mock } = await open(copy('pending'), {
      ticket: (call) => (call.rendition === 'playback' && (calls += 1) === 1 ? json({ code: 'http.503' }, 503) : { ticket: `t-${call.rendition}`, expiresIn: 1800, rendition: call.rendition }),
    });
    const reads = () => mock.callsTo('/api/v1/jobs/1001').length;
    await waitFor(() => expect(main().getAttribute('src')).toContain('ticket=t-source'));
    // The workspace is read again every 15 s while the copy is being made.
    const before = reads();
    await act(() => vi.advanceTimersByTimeAsync(31_000));
    expect(reads()).toBeGreaterThanOrEqual(before + 2);
    state.media = copy('ready');
    await act(() => vi.advanceTimersByTimeAsync(16_000));
    // The first ask failed with a 503; it is made again later.
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    await waitFor(() => expect(calls).toBeGreaterThanOrEqual(2));
    const settled = reads();
    await act(() => vi.advanceTimersByTimeAsync(120_000));
    expect(reads()).toBe(settled);
  });

  it('renews the copy link before it runs out, as it does the original\'s', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let n = 0;
    const { tickets } = await open(copy('ready'), { ticket: (call) => ({ ticket: `t-${call.rendition}-${(n += 1)}`, expiresIn: 90, rendition: call.rendition }) });
    await waitFor(() => expect(main().getAttribute('src')).toContain('ticket=t-playback-1'));
    await act(() => vi.advanceTimersByTimeAsync(81_000));
    await waitFor(() => expect(main().getAttribute('src')).toMatch(/ticket=t-playback-\d+/));
    expect(main().getAttribute('src')).not.toContain('ticket=t-playback-1');
    expect(tickets.filter((t) => t.rendition === 'playback').length).toBeGreaterThanOrEqual(2);
  });
});

describe('the notes and the chip', () => {
  it('says the copy is being prepared, and lets the person dismiss it', async () => {
    await open(copy('pending'));
    expect(await screen.findByText(/Showing the original video\. A smoother copy for this 4K video is being prepared/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByText(/is being prepared/)).toBeNull();
  });

  it('says the original is playing when the copy could not be made', async () => {
    await open(copy('failed'));
    expect(await screen.findByText('Showing the original video; the smoother copy could not be made.')).toBeInTheDocument();
  });

  it('names the copy and its height', async () => {
    await onCopy();
    expect(screen.getByRole('button', { name: 'Smooth copy · 1080p' })).toBeInTheDocument();
  });
});

describe('full resolution when paused', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });

  /** Paused on frame 0 of the copy, the picture still for `ms`. */
  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  it('asks for the original 400 ms after a pause and shows it when it reports the same frame', async () => {
    const { tickets } = await onCopy();
    expect(detailTiming.delayMs).toBe(400);
    // (The fake clock also runs with the real one, so a margin is left on each side of the 400 ms.)
    await wait(300);
    expect(tickets.map((t) => t.rendition)).toEqual(['playback']);
    expect(second().getAttribute('src')).toBeNull();
    await wait(150);
    await waitFor(() => expect(tickets.map((t) => t.rendition)).toEqual(['playback', 'source']));
    await waitFor(() => expect(second().getAttribute('src')).toContain('ticket=t-source'));
    expect(screen.getByRole('button', { name: 'Loading full resolution…' })).toBeInTheDocument();
    expect(second().getAttribute('data-shown')).toBe('false');
    // Its first picture says where its times start; then it is sent to the frame on screen.
    await present(second(), ORIGINAL_SHIFT);
    expect(fake(second()).targets.at(-1)).toBeCloseTo(midOf(0, ORIGINAL_SHIFT), 6);
    await seeked(second());
    await present(second(), startOf(0, ORIGINAL_SHIFT));
    expect(second().getAttribute('data-shown')).toBe('true');
    expect(screen.getByRole('button', { name: 'Full resolution · 3840 × 2160' })).toBeInTheDocument();
  });

  it('never shows a picture of another frame', async () => {
    await onCopy();
    await wait(400);
    await waitFor(() => expect(second().getAttribute('src')).toContain('ticket=t-source'));
    await present(second(), ORIGINAL_SHIFT);
    await seeked(second());
    await present(second(), startOf(1, ORIGINAL_SHIFT)); // the neighbour
    expect(second().getAttribute('data-shown')).toBe('false');
    await present(second(), startOf(0, ORIGINAL_SHIFT));
    expect(second().getAttribute('data-shown')).toBe('true');
  });

  async function showDetail() {
    const view = await onCopy();
    await wait(400);
    await waitFor(() => expect(second().getAttribute('src')).toContain('ticket=t-source'));
    await present(second(), ORIGINAL_SHIFT);
    await seeked(second());
    await present(second(), startOf(0, ORIGINAL_SHIFT));
    expect(second().getAttribute('data-shown')).toBe('true');
    return view;
  }

  it('hides it the moment the video plays or a seek begins', async () => {
    await showDetail();
    mainPlaying = true;
    act(() => void fireEvent(main(), new Event('play')));
    expect(second().getAttribute('data-shown')).toBe('false');
    expect(screen.getByRole('button', { name: 'Smooth copy · 1080p' })).toBeInTheDocument();
    mainPlaying = false;
    act(() => void fireEvent(main(), new Event('pause')));
    await present(main(), startOf(0, COPY_SHIFT));
    await wait(400);
    await seeked(second());
    await present(second(), startOf(0, ORIGINAL_SHIFT));
    expect(second().getAttribute('data-shown')).toBe('true');
    act(() => void fireEvent(main(), new Event('seeking')));
    expect(second().getAttribute('data-shown')).toBe('false');
  });

  it('reaches a frame the original cannot be sought to (before a keyframe) by playing slowly up to it', async () => {
    await onCopy();
    for (let n = 1; n <= 5; n += 1) {
      await userEvent.click(screen.getByRole('button', { name: 'Next frame' }));
      await seeked(main());
      await present(main(), startOf(n, COPY_SHIFT));
    }
    expect(frameLabel('Frame 5')).toBeInTheDocument();
    await wait(400);
    await waitFor(() => expect(second().getAttribute('src')).toContain('ticket=t-source'));
    await present(second(), ORIGINAL_SHIFT);
    expect(fake(second()).targets.at(-1)).toBeCloseTo(midOf(5, ORIGINAL_SHIFT), 6);
    await seeked(second());
    await present(second(), startOf(6, ORIGINAL_SHIFT)); // the seek fell one frame past
    expect(second().getAttribute('data-shown')).toBe('false');
    // Back four frames, and slowly up to the one wanted.
    expect(fake(second()).targets.at(-1)).toBeCloseTo(midOf(1, ORIGINAL_SHIFT), 6);
    expect(second().playbackRate).toBeCloseTo(0.0625, 6);
    await seeked(second());
    expect(fake(second()).plays).toBe(1);
    for (const n of [1, 2, 3, 4]) {
      await present(second(), startOf(n, ORIGINAL_SHIFT));
      expect(second().getAttribute('data-shown')).toBe('false');
    }
    await present(second(), startOf(5, ORIGINAL_SHIFT));
    expect(second().getAttribute('data-shown')).toBe('true');
    expect(fake(second()).pauses).toBeGreaterThanOrEqual(1);
    expect(second().playbackRate).toBe(1);
  });

  /** Paused on `wanted` of the copy, the original's seek fell one frame past it, and its slow run-up is playing. */
  async function playingRunUp(wanted: number) {
    const view = await onCopy();
    for (let n = 1; n <= wanted; n += 1) {
      await userEvent.click(screen.getByRole('button', { name: 'Next frame' }));
      await seeked(main());
      await present(main(), startOf(n, COPY_SHIFT));
    }
    await wait(400);
    await waitFor(() => expect(second().getAttribute('src')).toContain('ticket=t-source'));
    await present(second(), ORIGINAL_SHIFT);
    await seeked(second());
    await present(second(), startOf(wanted + 1, ORIGINAL_SHIFT));
    await seeked(second());
    expect(fake(second()).plays).toBe(1);
    expect(second().playbackRate).toBeCloseTo(0.0625, 6);
    return view;
  }

  it('tries again from 8 frames back when the first run-up skips the frame, and puts the element right when time runs out', async () => {
    await playingRunUp(12);
    expect(fake(second()).targets.at(-1)).toBeCloseTo(midOf(8, ORIGINAL_SHIFT), 6);
    await present(second(), startOf(13, ORIGINAL_SHIFT)); // skipped frame 12
    expect(second().getAttribute('data-shown')).toBe('false');
    expect(fake(second()).targets.at(-1)).toBeCloseTo(midOf(4, ORIGINAL_SHIFT), 6); // 12 - 8
    await seeked(second());
    expect(fake(second()).plays).toBe(2);
    const pauses = fake(second()).pauses;
    await wait(5100);
    expect(screen.getByRole('button', { name: 'Smooth copy · 1080p' })).toBeInTheDocument();
    expect(second().getAttribute('data-shown')).toBe('false');
    expect(fake(second()).pauses).toBeGreaterThan(pauses);
    expect(second().playbackRate).toBe(1);
  });

  it('gives up at once when a second run-up skips the frame too', async () => {
    await playingRunUp(12);
    await present(second(), startOf(13, ORIGINAL_SHIFT));
    await seeked(second());
    await present(second(), startOf(13, ORIGINAL_SHIFT));
    expect(screen.getByRole('button', { name: 'Smooth copy · 1080p' })).toBeInTheDocument();
    expect(second().getAttribute('data-shown')).toBe('false');
    expect(second().playbackRate).toBe(1);
  });

  it('does not take the pause that ends one attempt for a failure of the next', async () => {
    await playingRunUp(12);
    const plays = vi.spyOn(proto, 'play').mockImplementationOnce(() => Promise.reject(Object.assign(new Error('interrupted'), { name: 'AbortError' })));
    await present(second(), startOf(13, ORIGINAL_SHIFT)); // second attempt
    await seeked(second()); // its play() is rejected as an interrupted one
    expect(plays).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Loading full resolution…' })).toBeInTheDocument();
  });

  describe('a run-up that is still playing when', () => {
    it('the frame is stepped, the element is paused and back at its normal rate', async () => {
      await playingRunUp(5);
      const pauses = fake(second()).pauses;
      await userEvent.click(screen.getByRole('button', { name: 'Next frame' }));
      expect(fake(second()).pauses).toBeGreaterThan(pauses);
      expect(second().playbackRate).toBe(1);
      expect(second().getAttribute('data-shown')).toBe('false');
    });

    it('the main video plays, the element is paused and back at its normal rate', async () => {
      await playingRunUp(5);
      const pauses = fake(second()).pauses;
      mainPlaying = true;
      act(() => void fireEvent(main(), new Event('play')));
      expect(fake(second()).pauses).toBeGreaterThan(pauses);
      expect(second().playbackRate).toBe(1);
    });

    it('the page is left, the element is paused and back at its normal rate', async () => {
      const { unmount } = await playingRunUp(5);
      const element = second();
      const pauses = fake(element).pauses;
      unmount();
      expect(fake(element).pauses).toBeGreaterThan(pauses);
      expect(element.playbackRate).toBe(1);
    });
  });

  it('hides it on a step and shows the next frame the same way', async () => {
    await showDetail();
    await userEvent.click(screen.getByRole('button', { name: 'Next frame' }));
    expect(second().getAttribute('data-shown')).toBe('false');
    await seeked(main());
    await present(main(), startOf(1, COPY_SHIFT));
    expect(frameLabel('Frame 1')).toBeInTheDocument();
    await wait(400);
    // The original is already loaded and lined up: it only seeks.
    await waitFor(() => expect(fake(second()).targets.at(-1)).toBeCloseTo(midOf(1, ORIGINAL_SHIFT), 6));
    await seeked(second());
    await present(second(), startOf(1, ORIGINAL_SHIFT));
    expect(second().getAttribute('data-shown')).toBe('true');
  });

  it('leaves the boxes where they are when the full resolution takes over', async () => {
    await onCopy();
    const stage = () => screen.getByRole('group', { name: 'Boxes on the current frame' });
    const before = stage().innerHTML;
    expect(stage().getAttribute('viewBox')).toBe('0 0 3840 2160');
    await wait(400);
    await waitFor(() => expect(second().getAttribute('src')).toContain('ticket=t-source'));
    await present(second(), ORIGINAL_SHIFT);
    await seeked(second());
    await present(second(), startOf(0, ORIGINAL_SHIFT));
    expect(second().getAttribute('data-shown')).toBe('true');
    expect(stage().getAttribute('viewBox')).toBe('0 0 3840 2160');
    expect(stage().innerHTML).toBe(before);
  });

  it('shows nothing while the original is still seeking, even for the frame wanted', async () => {
    await onCopy();
    await wait(400);
    await waitFor(() => expect(second().getAttribute('src')).toContain('ticket=t-source'));
    await present(second(), ORIGINAL_SHIFT);
    seekingEl = second();
    await present(second(), startOf(0, ORIGINAL_SHIFT));
    expect(second().getAttribute('data-shown')).toBe('false');
    seekingEl = null;
    await present(second(), startOf(0, ORIGINAL_SHIFT));
    expect(second().getAttribute('data-shown')).toBe('true');
  });

  it('stays on the copy and shows nothing new when the original has not come within 5 s', async () => {
    await onCopy();
    expect(detailTiming.timeoutMs).toBe(5000);
    await wait(400);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Loading full resolution…' })).toBeInTheDocument());
    await wait(4500);
    expect(screen.getByRole('button', { name: 'Loading full resolution…' })).toBeInTheDocument();
    await wait(700);
    expect(screen.getByRole('button', { name: 'Smooth copy · 1080p' })).toBeInTheDocument();
    // A late picture changes nothing.
    await present(second(), ORIGINAL_SHIFT);
    await seeked(second());
    await present(second(), startOf(0, ORIGINAL_SHIFT));
    expect(second().getAttribute('data-shown')).toBe('false');
  });

  it('stays on the copy when the original cannot be had', async () => {
    await open(copy('ready'), {
      ticket: (call) => (call.rendition === 'source' ? json({ code: 'http.500' }, 500) : { ticket: 't-playback', expiresIn: 1800, rendition: 'playback' }),
    });
    await waitFor(() => expect(main().getAttribute('src')).toContain('ticket=t-playback'));
    await present(main(), COPY_SHIFT);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Draw box' })).toBeEnabled());
    await wait(400);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Smooth copy · 1080p' })).toBeInTheDocument());
    expect(second().getAttribute('data-shown')).toBe('false');
  });

  describe('the setting', () => {
    it('is on until turned off, remembered, and asks for nothing when off', async () => {
      const { tickets, unmount } = await onCopy();
      await userEvent.click(screen.getByRole('button', { name: 'Smooth copy · 1080p' }));
      const toggle = screen.getByRole('switch', { name: 'Show full resolution when paused' });
      expect(toggle).toBeChecked();
      await userEvent.click(toggle);
      expect(toggle).not.toBeChecked();
      expect(window.localStorage.getItem('cvf.annotate.fullResolutionWhenPaused')).toBe('off');
      await wait(2000);
      expect(tickets.map((t) => t.rendition)).toEqual(['playback']);
      unmount();

      // The next visit starts with it off.
      const next = await onCopy();
      await wait(2000);
      expect(next.tickets.map((t) => t.rendition)).not.toContain('source');
      await userEvent.click(screen.getByRole('button', { name: 'Smooth copy · 1080p' }));
      expect(screen.getByRole('switch', { name: 'Show full resolution when paused' })).not.toBeChecked();
    });

    it('works for the visit when the browser will not store it', async () => {
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new Error('blocked');
      });
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('blocked');
      });
      const { tickets } = await onCopy();
      await userEvent.click(screen.getByRole('button', { name: 'Smooth copy · 1080p' }));
      const toggle = screen.getByRole('switch', { name: 'Show full resolution when paused' });
      expect(toggle).toBeChecked(); // the default
      await userEvent.click(toggle);
      expect(toggle).not.toBeChecked();
      await wait(2000);
      expect(tickets.map((t) => t.rendition)).toEqual(['playback']);
    });
  });
});
