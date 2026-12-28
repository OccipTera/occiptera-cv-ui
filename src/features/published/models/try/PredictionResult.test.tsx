import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import predictionDocumentImageFixture from '@/test/fixtures/prediction-document-image.json';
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
    // The label reads "<img src=x onerror=alert(1)> 0.90": the name is text, never an element.
    expect(await screen.findByText(/onerror=alert\(1\)/)).toBeInTheDocument();
    expect(document.querySelectorAll('img[onerror], img[src="x"]')).toHaveLength(0);
  });

  it('asks for the picture link once more when it has expired', async () => {
    let n = 0;
    const s = server({ one: completed(), document: predictionDocumentImageFixture, picture: () => ({ url: `http://img.test/p${(n += 1)}.png` }) });
    const view = await renderApp(`${PATH}?prediction=${IMAGE}`, s.mock);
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