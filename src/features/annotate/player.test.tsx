import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import annotated from '@/test/fixtures/job-workspace-annotated.json';
import { json, mockApi } from '@/test/mockApi.ts';
import { renderApp } from '@/test/renderApp.tsx';
import { frameTableRetry } from './useFrameTable.ts';
import { PACE_MS } from './useVideoFrame.ts';
import { videoRetry } from './useVideoLink.ts';

/**
 * The player with a frame table. The video element is made to behave like a browser's: it reports a time, seeks that finish
 * when the test says so, and presented frames. Frames start at 0, 1/30, 2/30, then a half-second stall, then 30 fps again:
 * the average rate would name another frame. The browser's timeline is 0.1 s later than the table's.
 */
const SHIFT = 0.1;
const TABLE = { v: 1, timescale: 90000, firstPts: 0, count: 60, runs: [[2, 3000], [1, 45000], [57, 3000]], keyframes: [0], rotation: 0 };
const startOf = (n: number) => (n <= 2 ? n * 3000 : 51000 + (n - 3) * 3000) / 90000 + SHIFT;

const media = (over: Record<string, unknown> = {}) => ({
  videoUrl: '/api/v1/jobs/1001/video',
  frameTableState: 'ready',
  frameTableUrl: '/api/v1/jobs/1001/video/frames?v=clip.mp4',
  ...over,
});

let currentTime = 0;
const targets: number[] = [];
let frameCallback: ((now: number, meta: { mediaTime: number }) => void) | null = null;
/** What the browser's load algorithm puts back as `playbackRate` when a new source is loaded. */
let defaultRate = 1;
let rate = 1;
/** How many times a source was assigned through the property, which runs the load algorithm. */
let loads = 0;
const proto = window.HTMLVideoElement.prototype;
const saved = new Map<string, PropertyDescriptor | undefined>();
function define(name: string, descriptor: PropertyDescriptor) {
  saved.set(name, Object.getOwnPropertyDescriptor(proto, name));
  Object.defineProperty(proto, name, { configurable: true, ...descriptor });
}

beforeEach(() => {
  currentTime = 0;
  targets.length = 0;
  frameCallback = null;
  defaultRate = 1;
  rate = 1;
  loads = 0;
  define('currentTime', { get: () => currentTime, set: (value: number) => { currentTime = value; targets.push(value); } });
  define('readyState', { get: () => 4 });
  define('duration', { get: () => 2.5 });
  define('paused', { get: () => true });
  define('seeking', { get: () => false });
  define('requestVideoFrameCallback', { value: (callback: typeof frameCallback) => { frameCallback = callback; return 1; } });
  define('cancelVideoFrameCallback', { value: () => undefined });
  define('defaultPlaybackRate', { get: () => defaultRate, set: (value: number) => { defaultRate = value; } });
  // A real browser's load algorithm puts `defaultPlaybackRate` back as `playbackRate` on every load; happy-dom does not, so the fake does.
  define('playbackRate', { get: () => rate, set: (value: number) => { rate = value; } });
  define('src', {
    get(this: HTMLVideoElement) {
      return this.getAttribute('src') ?? '';
    },
    set(this: HTMLVideoElement, value: string) {
      this.setAttribute('src', value);
    },
  });
  // The load algorithm runs for the property and for the attribute (React sets the attribute).
  define('setAttribute', {
    value(this: HTMLVideoElement, name: string, value: string) {
      window.Element.prototype.setAttribute.call(this, name, value);
      if (name !== 'src') return;
      loads += 1;
      rate = defaultRate; // the chosen speed survives only when the default carries it
    },
  });
});
afterEach(() => {
  for (const [name, descriptor] of saved) {
    if (descriptor) Object.defineProperty(proto, name, descriptor);
    else delete (proto as unknown as Record<string, unknown>)[name];
  }
  saved.clear();
  vi.useRealTimers();
});

const video = () => screen.getByLabelText('Video') as HTMLVideoElement;
/** The browser puts a picture on screen. */
const present = (mediaTime: number) => act(() => frameCallback?.(0, { mediaTime }));
const seeked = () => act(() => void fireEvent(video(), new Event('seeked')));

async function open(mediaPart: unknown = media(), table: () => unknown = () => TABLE) {
  const mock = mockApi();
  const state = { media: mediaPart };
  mock.on('GET', '/api/v1/jobs/:id', () => ({
    ...annotated,
    workflow: { steps: { annotate: 'done', track: 'available' }, unlockedUpTo: 'track' },
    video: { fileName: 'clip.mp4', width: 1280, height: 720, fps: 24, frameCount: 60 },
    media: state.media,
  }));
  mock.on('GET', '/api/v1/jobs/:id/video/frames', table);
  mock.on('POST', '/api/v1/jobs/:id/video-ticket', () => ({ ticket: 't1', expiresIn: 1800 }));
  const view = await renderApp('/jobs/1001/annotate', mock);
  await screen.findByRole('toolbar', { name: 'Tools' });
  await waitFor(() => expect(frameCallback).not.toBeNull());
  return { ...view, mock, state };
}

/** Open with the table loaded and the first picture seen. */
async function ready(mediaPart?: unknown) {
  const view = await open(mediaPart ?? media());
  await present(SHIFT);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Draw box' })).toBeEnabled());
  return view;
}

const frameLabel = (text: string) => screen.getByText(text, { selector: '.video-time' });

describe('the player with a frame table', () => {
  it('names the frame the browser presented, not the one asked for', async () => {
    await ready();
    expect(frameLabel('Frame 0')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Next frame' }));
    // Half way through frame 1, on the browser's timeline.
    expect(targets.at(-1)).toBeCloseTo((startOf(1) + startOf(2)) / 2, 6);
    expect(frameLabel('Frame 0')).toBeInTheDocument(); // nothing new is on screen yet
    await seeked();
    await present(startOf(2)); // the browser shows another frame than asked
    expect(frameLabel('Frame 2')).toBeInTheDocument();
  });

  it('turns a point of the timeline into the frame that is on screen then', async () => {
    await ready();
    fireEvent.change(screen.getByLabelText('Video timeline'), { target: { value: '0.5' } }); // in the stall
    expect(targets.at(-1)).toBeCloseTo((startOf(2) + startOf(3)) / 2, 6);
    await seeked();
    await present(startOf(2));
    expect(frameLabel('Frame 2')).toBeInTheDocument();
  });

  it('keeps one seek in flight while dragging, and the latest target wins', async () => {
    await ready();
    const timeline = screen.getByLabelText('Video timeline');
    fireEvent.pointerDown(timeline, { pointerId: 1 });
    expect(screen.getByRole('progressbar', { name: 'Seeking' })).toBeInTheDocument();
    for (const value of ['1', '1.5', '2']) fireEvent.change(timeline, { target: { value } });
    expect(targets).toHaveLength(1);
    expect(timeline).toHaveValue('2'); // the thumb follows the pointer, not the picture
    await seeked();
    expect(targets).toHaveLength(1); // the next point waits its turn: the server is not asked for every one
    await waitFor(() => expect(targets).toHaveLength(2)); // 1.5 was passed over
    await seeked();
    expect(targets).toHaveLength(2);
    act(() => void fireEvent.pointerUp(window));
    await seeked();
    expect(screen.queryByRole('progressbar', { name: 'Seeking' })).toBeNull();
    // The last target is 2 s on the browser's timeline.
    const last = targets.at(-1)!;
    expect(last).toBeGreaterThan(1.9);
    expect(last).toBeLessThan(2.05);
  });

  it('steps at most one frame for each picture shown, however often the key repeats', async () => {
    await ready();
    const region = screen.getByRole('region', { name: 'Annotation editor' });
    fireEvent.keyDown(region, { key: 'ArrowRight' });
    for (let i = 0; i < 4; i += 1) fireEvent.keyDown(region, { key: 'ArrowRight', repeat: true });
    expect(targets).toHaveLength(1);
    await seeked();
    await present(startOf(1));
    fireEvent.keyDown(region, { key: 'ArrowRight' });
    expect(targets).toHaveLength(2);
    expect(targets[1]).toBeCloseTo((startOf(2) + startOf(3)) / 2, 6);
  });

  it('paces a held key in approximate mode the same as in exact mode', async () => {
    // An injected clock: the pacing rule reads `performance.now`, and the test moves it by hand.
    let clock = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    await open(media({ frameTableState: 'failed', frameTableUrl: undefined }));
    const region = screen.getByRole('region', { name: 'Annotation editor' });
    fireEvent.keyDown(region, { key: 'ArrowRight' }); // a single press is never delayed
    expect(targets).toHaveLength(1);
    // Each repeat that gets through is a seek the browser completes: without pacing, every one reaches the server.
    for (let i = 0; i < 20; i += 1) {
      fireEvent.keyDown(region, { key: 'ArrowRight', repeat: true });
      await seeked();
    }
    expect(targets).toHaveLength(2); // the press and the first repeat; the rest are paced
    clock += PACE_MS;
    fireEvent.keyDown(region, { key: 'ArrowRight', repeat: true });
    expect(targets).toHaveLength(3); // the pace has run out: the next repeat goes
    vi.restoreAllMocks();
  });

  it('paces a held navigation key on the slider and seeks its last position on key up', async () => {
    // An injected clock: the pacing reads `performance.now`, and the test moves it by hand.
    const clock = { now: 0 };
    vi.spyOn(performance, 'now').mockImplementation(() => clock.now);
    await ready();
    const timeline = screen.getByLabelText('Video timeline');
    fireEvent.keyDown(timeline, { key: 'ArrowRight' });
    fireEvent.change(timeline, { target: { value: '1' } });
    expect(targets).toHaveLength(1); // a single press seeks at once
    await seeked(); // the browser caught up: the next seek would go through without pacing
    fireEvent.keyDown(timeline, { key: 'ArrowRight', repeat: true });
    fireEvent.change(timeline, { target: { value: '2' } });
    fireEvent.keyDown(timeline, { key: 'ArrowRight', repeat: true });
    fireEvent.change(timeline, { target: { value: '3' } });
    expect(targets).toHaveLength(1); // the held repeats are paced: the server is not asked for every one
    fireEvent.keyUp(timeline, { key: 'ArrowRight' });
    expect(targets).toHaveLength(2); // the last position is sought when the key is let go
    expect(targets[1]).toBeGreaterThan(startOf(59) - 0.5);
    vi.restoreAllMocks();
  });

  it('lets go of a dragged point the moment the thumb is released', async () => {
    await ready();
    const timeline = screen.getByLabelText('Video timeline');
    fireEvent.pointerDown(timeline, { pointerId: 1 });
    fireEvent.change(timeline, { target: { value: '1' } });
    await seeked();
    fireEvent.change(timeline, { target: { value: '2' } });
    expect(targets).toHaveLength(1);
    act(() => void fireEvent.pointerUp(window));
    expect(targets).toHaveLength(2);
    expect(targets[1]).toBeGreaterThan(1.9);
  });

  it('loses no click made while a step is on its way', async () => {
    await ready();
    const next = screen.getByRole('button', { name: 'Next frame' });
    await userEvent.click(next);
    await userEvent.click(next);
    await userEvent.click(next);
    expect(targets).toHaveLength(1);
    await seeked();
    await present(startOf(1));
    await waitFor(() => expect(targets).toHaveLength(2));
    expect(targets[1]).toBeCloseTo((startOf(3) + startOf(4)) / 2, 6); // both waiting presses at once
  });

  it('is ready for the next step at once when the picture came before `seeked`', async () => {
    await ready();
    await userEvent.click(screen.getByRole('button', { name: 'Next frame' }));
    await present(startOf(1));
    await seeked();
    expect(video().dataset.settling).toBeUndefined();
  });

  it('plays up to the last frame when a seek to it falls short', async () => {
    await ready();
    await userEvent.click(screen.getByRole('button', { name: 'Next frame' }));
    await seeked();
    await present(startOf(0));
    await waitFor(() => expect(targets).toHaveLength(2)); // goes back to play up to it
    expect(targets[1]).toBeLessThan(startOf(1));
  });

  it('draws on the frame on screen, in displayed pixels', async () => {
    await ready(media({ displayWidth: 720, displayHeight: 1280 }));
    await present(startOf(7));
    await userEvent.click(screen.getByRole('button', { name: 'Draw box' }));
    const svg = screen.getByRole('group', { name: 'Boxes on the current frame' });
    expect(svg).toHaveAttribute('viewBox', '0 0 720 1280');
    svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 360, height: 640, right: 360, bottom: 640, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    fireEvent.pointerDown(svg, { clientX: 10, clientY: 20, pointerId: 1 });
    fireEvent.pointerMove(svg, { clientX: 110, clientY: 220, pointerId: 1 });
    fireEvent.pointerUp(svg, { clientX: 110, clientY: 220, pointerId: 1 });
    const box = screen.getByRole('button', { name: 'car box' });
    expect(box).toHaveAttribute('x', '20');
    expect(box).toHaveAttribute('width', '200');
    expect(within(screen.getByRole('list', { name: 'Objects' })).getByRole('button', { name: /#2 car/ })).toHaveTextContent('7');
  });

  it('seeks to the start to see the first frame when the user had already moved, then goes back', async () => {
    currentTime = 1.2;
    await open();
    await waitFor(() => expect(targets).toEqual([0]), { timeout: 2000 });
    await seeked();
    await present(SHIFT);
    expect(targets).toEqual([0, 1.2]);
  });

  it('lines up a video that opens at its first frame time rather than at zero', async () => {
    currentTime = SHIFT;
    await open();
    await present(SHIFT);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Draw box' })).toBeEnabled());
    expect(frameLabel('Frame 0')).toBeInTheDocument();
    expect(targets).toEqual([]);
  });

  it('lets the timeline reach inside the last frame when the file reports a shorter length', async () => {
    define('duration', { get: () => 1 });
    await ready();
    expect(Number(screen.getByLabelText('Video timeline').getAttribute('max'))).toBeGreaterThan(startOf(59));
  });

  it('asks for the timeline preview only once the video has shown its first picture', async () => {
    const view = await open(media({ scrubUrl: '/api/v1/jobs/1001/scrub' }));
    const asked = () => view.mock.callsTo('/api/v1/jobs/1001/scrub').length;
    await present(SHIFT);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Draw box' })).toBeEnabled());
    expect(asked()).toBe(0);
    await act(async () => void fireEvent(video(), new Event('loadeddata')));
    await waitFor(() => expect(asked()).toBeGreaterThan(0));
  });

  it('loads only the metadata up front', async () => {
    await ready();
    expect(video()).toHaveAttribute('preload', 'metadata');
  });
});

describe('a video that stops loading', () => {
  const failed = () => act(() => void fireEvent(video(), new Event('error')));
  const reload = () => act(() => void fireEvent(video(), new Event('loadedmetadata')));
  beforeEach(() => {
    videoRetry.delays = [20, 40];
  });
  afterEach(() => {
    videoRetry.delays = [500, 1000, 2000, 4000, 8000, 15_000, 30_000];
  });

  it('says so, stops drawing, loads again and goes back to where it was', async () => {
    const { mock } = await ready();
    currentTime = 1.2;
    act(() => void fireEvent(video(), new Event('timeupdate')));
    await userEvent.click(screen.getByRole('button', { name: 'Draw box' }));
    const tickets = () => mock.callsTo('/api/v1/jobs/1001/video-ticket').length;
    const before = tickets();
    currentTime = 0; // what a dead player may report
    await failed();
    expect(screen.getByText('The video stopped loading. Trying again…')).toBeInTheDocument();
    for (const name of ['Draw box', 'Next frame', 'Previous frame', 'Play']) expect(screen.getByRole('button', { name })).toBeDisabled();
    expect(screen.getByLabelText('Video timeline')).toBeDisabled();
    expect(frameLabel('Frame —')).toBeInTheDocument();
    expect(screen.queryByText('Preparing frame-exact positions…')).toBeNull();
    await waitFor(() => expect(tickets()).toBeGreaterThan(before));
    await reload();
    expect(currentTime).toBe(1.2);
    await seeked();
    expect(screen.queryByText(/The video stopped loading/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Draw box' })).toBeEnabled();
  });

  it('keeps trying while it keeps failing', async () => {
    const { mock } = await ready();
    const tickets = () => mock.callsTo('/api/v1/jobs/1001/video-ticket').length;
    const before = tickets();
    for (let i = 1; i <= 3; i += 1) {
      await failed();
      await waitFor(() => expect(tickets()).toBeGreaterThanOrEqual(before + i));
    }
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(tickets()).toBeGreaterThan(before + 3));
  });

  it('keeps the chosen playback speed after the player reloads', async () => {
    await ready();
    await userEvent.click(screen.getByRole('combobox', { name: 'Playback speed' }));
    await userEvent.click(await screen.findByRole('option', { name: '2x' }));
    expect(video().defaultPlaybackRate).toBe(2);
    expect(video().playbackRate).toBe(2);
    const before = loads;
    await failed();
    await vi.waitFor(() => expect(loads).toBeGreaterThan(before), { timeout: 2000 }); // the source was loaded again
    await reload();
    // The browser's load algorithm put the default rate back as the playback rate: the chosen speed survived.
    expect(video().defaultPlaybackRate).toBe(2);
    expect(video().playbackRate).toBe(2);
  });
});

describe('without a frame table', () => {
  it('lets the video play and scrub, but not draw or step, while it is being prepared', async () => {
    const { state } = await open(media({ frameTableState: 'pending', frameTableUrl: undefined }));
    expect(screen.getByText('Preparing frame-exact positions…')).toBeInTheDocument();
    for (const name of ['Draw box', 'Previous frame', 'Next frame']) expect(screen.getByRole('button', { name })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Play' })).toBeEnabled();
    expect(screen.getByRole('button', { name: /Continue to Tracking/ })).toBeEnabled();
    expect(frameLabel('Frame —')).toBeInTheDocument();
    await present(0);
    const region = screen.getByRole('region', { name: 'Annotation editor' });
    for (const key of ['ArrowRight', 'b']) fireEvent.keyDown(region, { key });
    expect(targets).toEqual([]);
    expect(screen.getByRole('button', { name: 'Draw box' })).toHaveAttribute('aria-pressed', 'false');
    fireEvent.change(screen.getByLabelText('Video timeline'), { target: { value: '1' } });
    expect(targets).toEqual([1]);
    expect(frameLabel('Frame —')).toBeInTheDocument();
    // The workspace is read again until the table is there.
    state.media = media();
    await waitFor(() => expect(screen.queryByText('Preparing frame-exact positions…')).toBeNull(), { timeout: 6000 });
  }, 10_000);

  it('stays preparing while the table cannot be fetched', async () => {
    const { mock } = await open(media(), () => json({ code: 'http.500' }, 500));
    await waitFor(() => expect(mock.callsTo('/api/v1/jobs/1001/video/frames').length).toBeGreaterThan(0));
    expect(screen.getByRole('button', { name: 'Draw box' })).toBeDisabled();
    expect(screen.queryByText(/Frame positions are approximate/)).toBeNull();
  });

  it('reads the workspace again when the table is gone', async () => {
    const { mock } = await open(media(), () => json({ code: 'video.frame_table_missing' }, 404));
    await waitFor(() => expect(mock.callsTo('/api/v1/jobs/1001').length).toBeGreaterThan(1));
  });

  it.each([
    ['the table could not be built', media({ frameTableState: 'failed', frameTableUrl: undefined }), () => TABLE],
    ['the table cannot be read', media(), () => ({ v: 9 })],
  ])('warns that positions are approximate and uses the frame rate when %s', async (_name, part, table) => {
    await open(part, table);
    expect(await screen.findByText('Frame positions are approximate for this video; check boxes on the Review step')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Next frame' }));
    expect(targets.at(-1)).toBeCloseTo(1.5 / 24, 6);
    expect(frameLabel('Frame 1')).toBeInTheDocument();
  });
});

describe('the first video link', () => {
  it('is renewed before it runs out', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const mock = mockApi();
    let n = 0;
    mock.on('GET', '/api/v1/jobs/:id', () => ({
      ...annotated,
      workflow: { steps: { annotate: 'available' }, unlockedUpTo: 'annotate' },
      job: { ...annotated.job },
      video: { fileName: 'renew.mp4', width: 1280, height: 720, fps: 30, frameCount: 60 },
      media: { videoUrl: '/api/v1/jobs/1001/video/renew', frameTableState: 'failed' },
    }));
    mock.on('POST', '/api/v1/jobs/:id/video-ticket', () => ({ ticket: `t${(n += 1)}`, expiresIn: 90 }));
    await renderApp('/jobs/1001/annotate', mock);
    const element = (await screen.findByLabelText('Video')) as HTMLVideoElement;
    await waitFor(() => expect(element.getAttribute('src')).toContain('ticket=t1'));
    await act(() => vi.advanceTimersByTimeAsync(81_000));
    await waitFor(() => expect(element.getAttribute('src')).toContain('ticket=t2'));
  });
});

describe('a frame the browser cannot seek to (B-frames before a keyframe)', () => {
  // A keyframe at 10: seeking to 8 or 9 shows frame 10.
  const KEYED = { ...TABLE, keyframes: [0, 10] };
  const middle = (n: number) => (startOf(n) + startOf(n + 1)) / 2;
  let paused = true;
  const play = vi.fn(() => {
    paused = false;
    return Promise.resolve();
  });
  const pause = vi.fn(() => {
    paused = true;
  });

  beforeEach(() => {
    paused = true;
    rate = 1;
    play.mockClear();
    pause.mockClear();
    define('paused', { get: () => paused });
    define('play', { value: play });
    define('pause', { value: pause });
  });

  async function atKeyframe() {
    await open(media(), () => KEYED);
    await present(SHIFT);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Draw box' })).toBeEnabled());
    await present(startOf(10));
    targets.length = 0;
  }
  const previous = () => userEvent.click(screen.getByRole('button', { name: 'Previous frame' }));
  const settled = () => waitFor(() => expect(video().dataset.settling).toBeUndefined(), { timeout: 2000 });

  it.each([
    ['the keyframe is presented again', true],
    ['the seek presents nothing new', false],
  ])('steps back by seeking earlier and playing up to it, when %s', async (_name, presents) => {
    await atKeyframe();
    await previous();
    expect(targets).toHaveLength(1);
    expect(targets[0]).toBeCloseTo(middle(9), 6);
    await seeked();
    if (presents) await present(startOf(10));
    await waitFor(() => expect(targets).toHaveLength(2));
    expect(targets[1]).toBeCloseTo(middle(6), 6); // four frames before the keyframe
    await seeked();
    expect(play).toHaveBeenCalled();
    expect(rate).toBe(0.0625);
    expect(defaultRate).toBe(1); // the run-up rate never becomes the default
    for (const n of [7, 8]) await present(startOf(n));
    expect(frameLabel('Frame 8')).toBeInTheDocument(); // the label is always the picture on screen
    expect(paused).toBe(false);
    await present(startOf(9));
    expect(paused).toBe(true);
    await settled();
    expect(rate).toBe(1);
    expect(frameLabel('Frame 9')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
    // And the next step is taken.
    await previous();
    expect(targets.at(-1)).toBeCloseTo(middle(8), 6);
  });

  it('still moves back when the frame cannot be reached at all, and says which frame is shown', async () => {
    play.mockImplementation(() => Promise.reject(new Error('not allowed')));
    await atKeyframe();
    await previous();
    for (let i = 0; i < 5; i += 1) {
      const sent = targets.length;
      await seeked();
      await present(startOf(10));
      await waitFor(() => expect(targets.length).toBeGreaterThan(sent), { timeout: 2000 });
    }
    expect(video().dataset.settling).toBeUndefined();
    expect(targets.at(-1)).toBeLessThan(startOf(9));
    await seeked();
    await present(targets.at(-1)!);
    expect(frameLabel('Frame 0')).toBeInTheDocument();
    play.mockImplementation(() => {
      paused = false;
      return Promise.resolve();
    });
  });
});

describe('a frame table that keeps failing', () => {
  beforeEach(() => {
    frameTableRetry.ms = 20;
    frameTableRetry.maxMs = 10_000;
  });
  afterEach(() => {
    frameTableRetry.ms = 5000;
    frameTableRetry.maxMs = 60_000;
  });

  it('says so with Try again, keeps drawing off, backs off, and recovers', async () => {
    let fail = true;
    const { mock } = await open(media(), () => (fail ? json({ code: 'http.500' }, 500) : TABLE));
    const alert = await screen.findByText('Frame positions could not be loaded', undefined, { timeout: 3000 });
    expect(screen.queryByText('Preparing frame-exact positions…')).toBeNull();
    expect(screen.getByRole('button', { name: 'Draw box' })).toBeDisabled();
    // Backing off: after waits of 20 and 40 ms the third is 80, the fourth 160: only a few tries in this time.
    const calls = () => mock.callsTo('/api/v1/jobs/1001/video/frames').length;
    const before = calls();
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(calls() - before).toBeLessThanOrEqual(3);
    expect(alert).toBeInTheDocument();
    fail = false;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.queryByText('Frame positions could not be loaded')).toBeNull());
    await present(SHIFT);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Draw box' })).toBeEnabled());
  });
});
