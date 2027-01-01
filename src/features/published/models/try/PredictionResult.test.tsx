import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import predictionDocumentImageFixture from '@/test/fixtures/prediction-document-image.json';
import predictionDocumentVideoFixture from '@/test/fixtures/prediction-document-video.json';
import predictionListFixture from '@/test/fixtures/prediction-list.json';
import { json, mockApi, type MockApi } from '@/test/mockApi.ts';
import { renderApp } from '@/test/renderApp.tsx';

const PATH = '/models/train-a/try';
const IMAGE = 'pr_0123456789abcdef';
const VIDEO = 'pr_1123456789abcdef';
const HOSTILE = '<img src=x onerror=alert(1)>';

interface ServerOpts {
  one?: Record<string, unknown>;
  document?: unknown;
  picture?: unknown;
  workspace?: unknown;
}

function server(opts: ServerOpts = {}) {
  const mock = mockApi();
  const downloads: URL[] = [];
  const deletes: string[] = [];
  mock.on('GET', '/api/v1/models/:id', () => ({ runId: 'train-a', modelId: 'yolo26n', status: 'COMPLETED', hasWeights: true, datasetId: 'ds_1', datasetName: 'Street', versionId: 'dsv_2', versionName: 'v2' }));
  mock.on('GET', '/api/v1/training-runs/:id/predictions', () => ({ runnable: true, reason: null, message: null, items: [] }));
  mock.on('GET', '/api/v1/training-runs/:id/predictions/:pid', () => opts.one ?? json({ code: 'http.404', detail: 'Not found.' }, 404));
  mock.on('GET', '/api/v1/training-runs/:id/predictions/:pid/document', () => opts.document ?? json({ code: 'http.404', detail: 'Not found.' }, 404));
  mock.on('GET', '/api/v1/training-runs/:id/predictions/:pid/picture', () => (typeof opts.picture === 'function' ? opts.picture() : opts.picture) ?? json({ code: 'http.404', detail: 'Not found.' }, 404));
  mock.on('GET', '/api/v1/training-runs/:id/predictions/:pid/download', (request) => {
    downloads.push(new URL(request.url));
    return new Response(new Blob(['{}']), { status: 200 });
  });
  mock.on('DELETE', '/api/v1/training-runs/:id/predictions/:pid', (_request, params) => {
    deletes.push(params.pid ?? '');
    return json({}, 200);
  });
  mock.on('GET', '/api/v1/jobs/:id', () => opts.workspace ?? json({ code: 'http.404', detail: 'Not found.' }, 404));
  return { mock: mock as MockApi, downloads, deletes };
}

const completed = (over: Record<string, unknown> = {}) => ({ ...predictionListFixture.items[0], ...over });

// The download hands the file to the browser through an object URL and an anchor click; happy-dom has neither.
beforeEach(() => {
  Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('an image result', () => {
  it('draws the picture with the model\'s boxes, outlines and labels over it', async () => {
    const s = server({ one: completed(), document: predictionDocumentImageFixture, picture: { url: 'http://img.test/p.png' } });
    const view = await renderApp(`${PATH}?prediction=${IMAGE}`, s.mock);
    const img = await screen.findByAltText('The picture the model was run on');
    expect(img).toHaveAttribute('src', 'http://img.test/p.png');
    // The six detections of the fixture: five at or above 25%, and the outline of the first one.
    await waitFor(() => expect(view.container.querySelectorAll('.res-box')).toHaveLength(5));
    expect(view.container.querySelectorAll('.res-mask')).toHaveLength(1);
    expect(view.container.textContent).toContain('person 0.87');
    expect(view.container.textContent).toContain('pallet 0.42');
  });

  it('draws a class name that holds markup as text only', async () => {
    const doc = {
      type: 'prediction',
      version: 1,
      predictionId: IMAGE,
      task: 'detect',
      source: 'image',
      classes: [HOSTILE, 'forklift'],
      width: 1600,
      height: 900,
      frames: { total: 1, covered: 1, stride: 1 },
      settings: { minConfidence: 0.05, iou: 0.7, maxDetections: 100, imageSize: 640 },
      items: [{ frame: 0, detections: [{ classId: 0, confidence: 0.9, box: [0.1, 0.1, 0.5, 0.5] }] }],
    };
    const s = server({ one: completed(), document: doc, picture: { url: 'http://img.test/p.png' } });
    await renderApp(`${PATH}?prediction=${IMAGE}`, s.mock);
    // The name is text in the class list and in the label ("... 0.90"), never an element.
    expect(await screen.findByText(HOSTILE)).toBeInTheDocument();
    expect(document.querySelectorAll('img[onerror], img[src="x"]')).toHaveLength(0);
  });

  it('asks for the picture link once more when it has expired', async () => {
    let n = 0;
    const s = server({ one: completed(), document: predictionDocumentImageFixture, picture: () => ({ url: `http://img.test/p${(n += 1)}.png` }) });
    await renderApp(`${PATH}?prediction=${IMAGE}`, s.mock);
    const img = await screen.findByAltText('The picture the model was run on');
    expect(img).toHaveAttribute('src', 'http://img.test/p1.png');
    fireEvent.error(img);
    await waitFor(() => expect(screen.getByAltText('The picture the model was run on')).toHaveAttribute('src', 'http://img.test/p2.png'));
    fireEvent.error(screen.getByAltText('The picture the model was run on'));
    await waitFor(() => expect(s.mock.callsTo('/api/v1/training-runs/train-a/predictions/pr_0123456789abcdef/picture')).toHaveLength(2));
    expect(screen.getByAltText('The picture the model was run on')).toHaveAttribute('src', 'http://img.test/p2.png');
  });

  it('says a document that cannot be read could not be read, and still offers Delete', async () => {
    const s = server({ one: completed(), document: { type: 'evaluation', version: 1 } });
    await renderApp(`${PATH}?prediction=${IMAGE}`, s.mock);
    expect(await screen.findByText('This result could not be read.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeEnabled();
  });

  it('says the same for a document the API refuses with 404', async () => {
    const s = server({ one: completed() });
    await renderApp(`${PATH}?prediction=${IMAGE}`, s.mock);
    expect(await screen.findByText('This result could not be read.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeEnabled();
  });
});

describe('the side column', () => {
  it('hides a box at once when the threshold rises, and the downloads carry the slider', async () => {
    const s = server({ one: completed(), document: predictionDocumentImageFixture, picture: { url: 'http://img.test/p.png' } });
    const view = await renderApp(`${PATH}?prediction=${IMAGE}`, s.mock);
    await waitFor(() => expect(view.container.querySelectorAll('.res-box')).toHaveLength(5));
    expect(screen.getByText('25%')).toBeInTheDocument();
    screen.getByRole('slider', { name: 'Confidence' }).focus();
    await userEvent.keyboard('{ArrowRight}');
    // 26%: the 0.24 detection is gone from the overlay at once.
    await waitFor(() => expect(view.container.querySelectorAll('.res-box')).toHaveLength(4));
    expect(screen.getByText('26%')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'COCO JSON' }));
    await waitFor(() => expect(s.downloads).toHaveLength(1));
    expect(s.downloads[0]!.searchParams.get('format')).toBe('coco');
    expect(s.downloads[0]!.searchParams.get('confidence')).toBe('0.26');
    await userEvent.click(screen.getByRole('button', { name: 'YOLO labels' }));
    await waitFor(() => expect(s.downloads).toHaveLength(2));
    expect(s.downloads[1]!.searchParams.get('format')).toBe('yolo');
    expect(s.downloads[1]!.searchParams.get('confidence')).toBe('0.26');
  });

  it('counts the classes of the picture in the document class order, zero included', async () => {
    const s = server({ one: completed(), document: predictionDocumentImageFixture, picture: { url: 'http://img.test/p.png' } });
    await renderApp(`${PATH}?prediction=${IMAGE}`, s.mock);
    const box = await screen.findByRole('region', { name: 'In this picture' });
    await waitFor(() => expect(within(box).getAllByRole('listitem')).toHaveLength(3));
    // The mock's order: the document's own class order, not the count's.
    expect(within(box).getAllByRole('listitem').map((row) => row.textContent)).toEqual(['person2', 'forklift1', 'pallet2']);
  });

  it('keeps the downloads enabled when nothing is found at the threshold', async () => {
    const doc = {
      type: 'prediction',
      version: 1,
      predictionId: IMAGE,
      task: 'detect',
      source: 'image',
      classes: ['person'],
      width: 1600,
      height: 900,
      frames: { total: 1, covered: 1, stride: 1 },
      settings: { minConfidence: 0.05, iou: 0.7, maxDetections: 100, imageSize: 640 },
      items: [{ frame: 0, detections: [{ classId: 0, confidence: 0.1, box: [0.1, 0.1, 0.5, 0.5] }] }],
    };
    const s = server({ one: completed(), document: doc, picture: { url: 'http://img.test/p.png' } });
    await renderApp(`${PATH}?prediction=${IMAGE}`, s.mock);
    expect(await screen.findByText('Nothing found at 25% confidence. Lower the slider to see weaker matches.')).toBeInTheDocument();
    const coco = screen.getByRole('button', { name: 'COCO JSON' });
    expect(coco).toBeEnabled();
    await userEvent.click(coco);
    await waitFor(() => expect(s.downloads).toHaveLength(1));
    expect(s.downloads[0]!.searchParams.get('confidence')).toBe('0.25');
  });

  it('says the floor is the lowest the slider goes when nothing is found at the minimum', async () => {
    // The document's own floor is 90%, so the slider starts and ends at 90: there is nothing below to lower to.
    const doc = {
      type: 'prediction',
      version: 1,
      predictionId: IMAGE,
      task: 'detect',
      source: 'image',
      classes: ['person'],
      width: 1600,
      height: 900,
      frames: { total: 1, covered: 1, stride: 1 },
      settings: { minConfidence: 0.9, iou: 0.7, maxDetections: 100, imageSize: 640 },
      items: [{ frame: 0, detections: [{ classId: 0, confidence: 0.1, box: [0.1, 0.1, 0.5, 0.5] }] }],
    };
    const s = server({ one: completed(), document: doc, picture: { url: 'http://img.test/p.png' } });
    await renderApp(`${PATH}?prediction=${IMAGE}`, s.mock);
    expect(await screen.findByText('Nothing found at 90% confidence, the lowest the slider goes.')).toBeInTheDocument();
  });

  it('asks before deleting and returns to the start part', async () => {
    const s = server({ one: completed(), document: predictionDocumentImageFixture, picture: { url: 'http://img.test/p.png' } });
    await renderApp(`${PATH}?prediction=${IMAGE}`, s.mock);
    await userEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('The result will be removed.')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(s.deletes).toEqual([IMAGE]));
    expect(await screen.findByRole('button', { name: 'Run the model' })).toBeInTheDocument();
    expect(screen.queryByRole('slider', { name: 'Confidence' })).not.toBeInTheDocument();
  });
});

describe('a video result', () => {
  const videoOne = () => predictionListFixture.items[1];
  const workspace = { job: { jobId: '1001', videoFile: 'aisle.mp4' }, media: { videoUrl: '/api/v1/jobs/1001/video', frameTableState: 'ready' } };

  it('shows the player slot and the notes the document dictates', async () => {
    const s = server({ one: videoOne(), document: predictionDocumentVideoFixture, workspace });
    await renderApp(`${PATH}?prediction=${VIDEO}`, s.mock);
    expect(await screen.findByTestId('prediction-player')).toBeInTheDocument();
    expect(screen.getByText('Predicted on every 3rd frame. Boxes stay until the next predicted frame.')).toBeInTheDocument();
    expect(screen.getByText('The first 18,000 of 43,200 frames were used.')).toBeInTheDocument();
    expect(screen.queryByText('The video is no longer available.')).not.toBeInTheDocument();
    const box = screen.getByRole('region', { name: 'In this frame' });
    await waitFor(() => expect(within(box).getAllByRole('listitem')).toHaveLength(3));
    // Frame 0 of the fixture: one of each class, all at or above 25%; the document's own class order.
    expect(within(box).getAllByRole('listitem').map((row) => row.textContent)).toEqual(['person1', 'forklift1', 'pallet1']);
  });

  it('says the video is no longer available when the job is gone, and keeps the downloads', async () => {
    const s = server({ one: videoOne(), document: predictionDocumentVideoFixture });
    await renderApp(`${PATH}?prediction=${VIDEO}`, s.mock);
    expect(await screen.findByText('The video is no longer available.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'COCO JSON' })).toBeEnabled();
  });

  it('adds the past-covered note when the document covers nothing', async () => {
    const s = server({ one: videoOne(), document: { ...predictionDocumentVideoFixture, frames: { total: 43200, covered: 0, stride: 3 } }, workspace });
    await renderApp(`${PATH}?prediction=${VIDEO}`, s.mock);
    expect(await screen.findByText('No boxes are drawn after frame 0.')).toBeInTheDocument();
    expect(screen.getByText('The first 0 of 43,200 frames were used.')).toBeInTheDocument();
  });
});

describe('the waiting lines while the document is on its way', () => {
  it('explains the wait, warns after five seconds, and goes quiet when the document arrives', async () => {
    // React's scheduler runs on the faked timers, so the query answers only reach the page once the
    // fake clock is advanced; settle() advances it (by nothing, so the component's own five-second
    // timer stays put) until the page stops changing.
    const settle = async () => {
      let last: string | null = null;
      for (let i = 0; i < 20; i++) {
        await act(async () => {
          await vi.advanceTimersByTimeAsync(0);
        });
        const now = document.body.textContent ?? '';
        if (now === last) return;
        last = now;
      }
    };
    vi.useFakeTimers();
    try {
      let resolveDoc: (value: unknown) => void = () => {};
      const pendingDoc = new Promise<unknown>((resolve) => {
        resolveDoc = resolve;
      });
      const s = server({ one: completed(), document: pendingDoc });
      await renderApp(`${PATH}?prediction=${IMAGE}`, s.mock);
      await settle();
      expect(screen.getByText('Opening the result…')).toBeInTheDocument();
      expect(screen.queryByText('A long video\'s result can take a little longer.')).not.toBeInTheDocument();
      act(() => void vi.advanceTimersByTime(5000));
      await settle();
      expect(screen.getByText('A long video\'s result can take a little longer.')).toBeInTheDocument();
      await act(async () => {
        resolveDoc(predictionDocumentImageFixture);
      });
      await settle();
      expect(screen.queryByText('Opening the result…')).not.toBeInTheDocument();
      expect(screen.queryByText('A long video\'s result can take a little longer.')).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});