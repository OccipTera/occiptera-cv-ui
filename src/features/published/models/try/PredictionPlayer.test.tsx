import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import predictionListFixture from '@/test/fixtures/prediction-list.json';
import { json, mockApi, type MockApi } from '@/test/mockApi.ts';
import { renderApp } from '@/test/renderApp.tsx';
import type { PredictionDocument } from './queries.ts';

const PATH = '/models/train-a/try';
const VIDEO = 'pr_1123456789abcdef';
/** The video's frames: 12 at 30 fps, in the 90 kHz ticks the browser reports. */
const FPS = 30;
const TABLE = { v: 1, timescale: 90000, firstPts: 0, count: 12, runs: [[12, 3000]], keyframes: [0], rotation: 0 };
const startOf = (frame: number) => frame / FPS;

/** A video document with a stride of 3: the items sit at frames 0, 3, 6 and 9, each with one detection of its own. */
function videoDoc(over: Partial<PredictionDocument> = {}): PredictionDocument {
  return {
    type: 'prediction',
    version: 1,
    predictionId: VIDEO,
    task: 'detect',
    source: 'video',
    classes: ['person', 'forklift'],
    width: 640,
    height: 480,
    frames: { total: 12, covered: 12, stride: 3 },
    settings: { minConfidence: 0.05, iou: 0.7, maxDetections: 100, imageSize: 640 },
    items: [
      { frame: 0, detections: [{ classId: 0, confidence: 0.25, box: [0.1, 0.1, 0.5, 0.5] }, { classId: 1, confidence: 0.9, box: [0.2, 0.2, 0.6, 0.6] }] },
      { frame: 3, detections: [{ classId: 0, confidence: 0.8, box: [0.1, 0.1, 0.4, 0.4] }] },
      { frame: 6, detections: [{ classId: 1, confidence: 0.7, box: [0.3, 0.3, 0.7, 0.7] }] },
      { frame: 9, detections: [{ classId: 0, confidence: 0.6, box: [0.4, 0.4, 0.8, 0.8] }] },
    ],
    ...over,
  };
}

const workspace = (over: Record<string, unknown> = {}) => ({
  job: { jobId: '1001', videoFile: 'aisle.mp4' },
  video: { fileName: 'aisle.mp4', width: 640, height: 480, fps: FPS, frameCount: 12 },
  media: { videoUrl: '/api/v1/jobs/1001/video', frameTableState: 'ready', frameTableUrl: '/api/v1/jobs/1001/video/frames?v=aisle.mp4', ...over },
});

interface ServerOpts {
  document?: unknown;
  workspace?: unknown;
}

function server(opts: ServerOpts = {}) {
  const mock = mockApi();
  const downloads: URL[] = [];
  mock.on('GET', '/api/v1/models/:id', () => ({ runId: 'train-a', modelId: 'yolo26n', status: 'COMPLETED', hasWeights: true, datasetId: 'ds_1', datasetName: 'Street', versionId: 'dsv_2', versionName: 'v2' }));
  mock.on('GET', '/api/v1/training-runs/:id/predictions', () => ({ runnable: true, reason: null, message: null, items: [] }));
  mock.on('GET', '/api/v1/training-runs/:id/predictions/:pid', () => predictionListFixture.items[1]);
  mock.on('GET', '/api/v1/training-runs/:id/predictions/:pid/document', () => opts.document ?? json({ code: 'http.404', detail: 'Not found.' }, 404));
  mock.on('GET', '/api/v1/training-runs/:id/predictions/:pid/download', (request) => {
    downloads.push(new URL(request.url));
    return new Response(new Blob(['{}']), { status: 200 });
  });
  mock.on('GET', '/api/v1/jobs/:id', () => opts.workspace ?? workspace());
  mock.on('GET', '/api/v1/jobs/:id/video/frames', () => TABLE);
  mock.on('POST', '/api/v1/jobs/:id/video-ticket', () => ({ ticket: 't1', expiresIn: 1800 }));
  return { mock: mock as MockApi, downloads };
}

// The video element is made to behave like a browser's, as `annotate/player.test.tsx` does: it reports a time, seeks that
// the test completes, and presented frames.
let currentTime = 0;
const targets: number[] = [];
let frameCallback: ((now: number, meta: { mediaTime: number }) => void) | null = null;
let paused = true;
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
  paused = true;
  define('currentTime', { get: () => currentTime, set: (value: number) => { currentTime = value; targets.push(value); } });
  define('readyState', { get: () => 4 });
  define('duration', { get: () => 12 / FPS });
  define('paused', { get: () => paused });
  define('seeking', { get: () => false });
  define('requestVideoFrameCallback', { value: (callback: typeof frameCallback) => { frameCallback = callback; return 1; } });
  define('cancelVideoFrameCallback', { value: () => undefined });
  define('play', {
    value: () => {
      paused = false;
      act(() => void fireEvent(screen.queryByLabelText('Video') ?? document.createElement('video'), new Event('play')));
      return Promise.resolve();
    },
  });
  define('pause', {
    value: () => {
      paused = true;
      act(() => void fireEvent(screen.queryByLabelText('Video') ?? document.createElement('video'), new Event('pause')));
    },
  });
  define('src', {
    get(this: HTMLVideoElement) {
      return this.getAttribute('src') ?? '';
    },
    set(this: HTMLVideoElement, value: string) {
      this.setAttribute('src', value);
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
});

const video = () => screen.getByLabelText('Video') as HTMLVideoElement;
/** The browser puts a picture on screen. */
const present = (mediaTime: number) => act(() => frameCallback?.(0, { mediaTime }));
const seeked = () => act(() => void fireEvent(video(), new Event('seeked')));
const countText = () => screen.getByText(/Frame \d+ of \d+/);

/** Open the result of a video try-out with the frame table loaded and the first picture seen. */
async function open(opts: ServerOpts = {}) {
  const s = server(opts);
  const view = await renderApp(`${PATH}?prediction=${VIDEO}`, s.mock);
  await screen.findByTestId('prediction-player');
  await waitFor(() => expect(frameCallback).not.toBeNull());
  await present(startOf(0));
  return { ...view, ...s };
}

describe('the video player of a try-out', () => {
  it('draws the detections of the predicted frame: frame 7 shows frame 6\'s, frame 9 those of frame 9', async () => {
    await open({ document: videoDoc() });
    expect(screen.getByText('forklift 0.90')).toBeInTheDocument();
    present(startOf(7));
    expect(screen.getByText('forklift 0.70')).toBeInTheDocument();
    expect(screen.queryByText('person 0.25')).not.toBeInTheDocument();
    present(startOf(9));
    expect(screen.getByText('person 0.60')).toBeInTheDocument();
    expect(countText()).toHaveTextContent('Frame 9 of 12');
  });

  it('steps between the predicted frames with the previous and next buttons', async () => {
    await open({ document: videoDoc() });
    expect(countText()).toHaveTextContent('Frame 0 of 12');
    await userEvent.click(screen.getByRole('button', { name: 'Next predicted frame' }));
    // A seek aims at the middle of the frame it wants.
    expect(targets.at(-1)).toBeCloseTo((startOf(3) + startOf(4)) / 2, 6);
    await seeked();
    await present(startOf(3));
    expect(countText()).toHaveTextContent('Frame 3 of 12');
    expect(screen.getByText('person 0.80')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Next predicted frame' }));
    await seeked();
    await present(startOf(6));
    expect(screen.getByText('forklift 0.70')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Previous predicted frame' }));
    await seeked();
    await present(startOf(3));
    expect(countText()).toHaveTextContent('Frame 3 of 12');
  });

  it('draws nothing past the last covered frame', async () => {
    await open({ document: videoDoc({ frames: { total: 12, covered: 9, stride: 3 } }) });
    expect(screen.getByText('forklift 0.90')).toBeInTheDocument();
    present(startOf(9));
    expect(screen.getByText('No boxes are drawn after frame 9.')).toBeInTheDocument();
    await waitFor(() => expect(document.querySelectorAll('.res-box')).toHaveLength(0));
  });

  it('hides a box at once when the threshold rises', async () => {
    await open({ document: videoDoc() });
    // Frame 0 holds a 0.25 and a 0.90 detection: at 25% both are drawn, at 26% the weak one is gone at once.
    await waitFor(() => expect(document.querySelectorAll('.res-box')).toHaveLength(2));
    screen.getByRole('slider', { name: 'Confidence' }).focus();
    await userEvent.keyboard('{ArrowRight}');
    await waitFor(() => expect(document.querySelectorAll('.res-box')).toHaveLength(1));
    expect(screen.getByText('26%')).toBeInTheDocument();
  });

  it('says the frame positions are approximate when the frame table is missing', async () => {
    await open({ document: videoDoc(), workspace: workspace({ frameTableState: 'failed', frameTableUrl: undefined }) });
    expect(await screen.findByText('Frame positions are approximate for this video.')).toBeInTheDocument();
  });

  it('says the video is no longer available when the job is gone, and keeps the downloads', async () => {
    const s = await open({ document: videoDoc(), workspace: json({ code: 'http.404', detail: 'Not found.' }, 404) });
    // The job route answers 404 by default: the stage says so and the controls stop.
    expect(screen.getByText('The video is no longer available.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Play' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'COCO JSON' })).toBeEnabled();
    await userEvent.click(screen.getByRole('button', { name: 'COCO JSON' }));
    await waitFor(() => expect(s.downloads).toHaveLength(1));
  });

  it('plays with Space, and not while the timeline has focus', async () => {
    await open({ document: videoDoc() });
    const region = screen.getByTestId('prediction-player');
    fireEvent.keyDown(region, { key: ' ' });
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
    fireEvent.keyDown(region, { key: ' ' });
    expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
    const timeline = screen.getByRole('slider', { name: 'Timeline' });
    timeline.focus();
    fireEvent.keyDown(timeline, { key: ' ' });
    expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
  });

  it('scrubs the timeline to the frame it points at', async () => {
    await open({ document: videoDoc() });
    const timeline = screen.getByRole('slider', { name: 'Timeline' });
    timeline.focus();
    // Each press seeks to the middle of the frame the thumb points at; the thumb follows the picture once it is shown.
    await userEvent.keyboard('{ArrowRight}');
    await seeked();
    expect(targets.at(-1)).toBeCloseTo((startOf(1) + startOf(2)) / 2, 6);
    await present(startOf(1));
    expect(countText()).toHaveTextContent('Frame 1 of 12');
    await userEvent.keyboard('{ArrowRight}');
    await seeked();
    expect(targets.at(-1)).toBeCloseTo((startOf(2) + startOf(3)) / 2, 6);
    await present(startOf(2));
    expect(countText()).toHaveTextContent('Frame 2 of 12');
  });
});