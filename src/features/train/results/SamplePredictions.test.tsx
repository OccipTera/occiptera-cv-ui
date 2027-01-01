import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider } from '@tanstack/react-query';
import { beforeAll, describe, expect, it } from 'vitest';
import { createQueryClient } from '@/app/queryClient.ts';
import { ServicesProvider } from '@/app/services.tsx';
import { noAuth } from '@/shared/api/auth.ts';
import { createApi } from '@/shared/api/client.ts';
import contractFixture from '@/test/fixtures/training-contract.json';
import completeFixture from '@/test/fixtures/training-run-complete.json';
import { API_BASE } from '@/test/renderApp.tsx';
import { mockApi, type MockApi } from '@/test/mockApi.ts';
import { parseMetrics } from '../runs.ts';
import type { TrainingContract } from '../contract.ts';
import { TrainingResults } from './TrainingResults.tsx';

// The plot is a lazy chunk; load it once up front so a loaded machine does not time the first test out.
beforeAll(() => import('@/shared/charts/ChartImpl.tsx'));

const contract = contractFixture as unknown as TrainingContract;

/** A run whose metrics carry a sample-predictions document with six pictures, and the sample-masks document when there is one. */
const withMasks = (masks?: unknown) => ({
  ...completeFixture,
  documents: {
    ...completeFixture.documents,
    'sample-predictions': {
      type: 'sample-predictions',
      version: 1,
      items: Array.from({ length: 6 }, (_, i) => ({ index: i + 1, file: `frame-${i + 1}.jpg` })),
    },
    ...(masks === undefined ? {} : { 'sample-masks': masks }),
  },
});

/** Six frames, each with a forklift at 0.92 (its box top in the top 5%) and a person at 0.88. */
const masksDocument = (over: Record<string, unknown> = {}) => ({
  type: 'sample-masks',
  version: 1,
  classes: ['person', 'forklift', 'pallet'],
  items: Array.from({ length: 6 }, (_, i) => ({
    index: i + 1,
    width: 1920,
    height: 1080,
    detections: [
      { classId: 1, confidence: 0.92, box: [0.1, 0.2, 0.5, 0.8], polygon: [[0.1, 0.2], [0.5, 0.2], [0.5, 0.8], [0.1, 0.8]] },
      { classId: 0, confidence: 0.88, box: [0.6, 0.02, 0.9, 0.4], polygon: [[0.6, 0.02], [0.9, 0.02], [0.9, 0.4], [0.6, 0.4]] },
    ],
  })),
  ...over,
});

/** The links endpoint: each call hands out pictures tagged with the call that made it. */
function linksMock(count = 6): MockApi {
  const mock = mockApi();
  let calls = 0;
  mock.on('GET', '/api/v1/training-runs/:id/artifacts/predictions', () => {
    calls += 1;
    return { items: Array.from({ length: count }, (_, i) => ({ index: i + 1, url: `https://img.test/set-${calls}/${i + 1}.png` })) };
  });
  return mock;
}

function panel(over: { fixture?: unknown; mock?: MockApi } = {}) {
  const metrics = parseMetrics(over.fixture ?? completeFixture);
  const mock = over.mock ?? mockApi();
  const api = createApi({ baseUrl: API_BASE, fetch: mock.fetch as typeof fetch });
  const queryClient = createQueryClient();
  queryClient.setDefaultOptions({ queries: { retry: false, staleTime: 0 } });
  return render(
    <ServicesProvider services={{ api, config: { apiBaseUrl: API_BASE }, auth: noAuth, session: null }}>
      <QueryClientProvider client={queryClient}>
        <TrainingResults
          contract={contract}
          epochs={metrics.epochs}
          bestEpoch={metrics.bestEpoch}
          documents={metrics.documents}
          running={false}
          totalEpochs={25}
          family={metrics.family}
          samplePredictions={metrics.samplePredictions}
          sampleMasks={metrics.sampleMasks}
          sampleMasksListed={metrics.sampleMasksListed}
          runId="run-1"
        />
      </QueryClientProvider>
    </ServicesProvider>,
  );
}

const card = () => screen.getByRole('region', { name: 'Sample predictions' });
const scopes = () => [...document.querySelectorAll<HTMLElement>('.res-scope')];

describe('the sample-masks overlay', () => {
  it('draws one polygon and one box per detection over each frame, with the labels and the class legend', async () => {
    panel({ fixture: withMasks(masksDocument()), mock: linksMock() });
    const region = await screen.findByRole('region', { name: 'Sample predictions' });
    // The help comes from the sample-masks contract entry when the run has one.
    expect(within(region).getByText('Frames the model did not train on, with the outlines it is at least 25% sure of.')).toBeInTheDocument();
    const pictures = within(region).getAllByRole('img');
    expect(pictures).toHaveLength(6);
    expect(pictures[0]).toHaveAttribute('alt', 'Sample prediction 1 of 6: forklift 0.92, person 0.88');
    // One overlay per frame, in normalised coordinates: two polygons and two boxes each.
    const overlays = region.querySelectorAll('svg.res-overlay');
    expect(overlays).toHaveLength(6);
    expect(overlays[0]!.querySelectorAll('polygon.res-mask')).toHaveLength(2);
    expect(overlays[0]!.querySelectorAll('rect.res-box')).toHaveLength(2);
    expect(overlays[0]!.querySelector('polygon.res-mask')).toHaveAttribute('points', '0.1000,0.2000 0.5000,0.2000 0.5000,0.8000 0.1000,0.8000');
    expect(overlays[0]!.querySelector('polygon.res-mask')).toHaveAttribute('vector-effect', 'non-scaling-stroke');
    // The labels: the class name and the confidence, and the one whose box top is in the top 5% sits inside.
    const labels = region.querySelectorAll('span.res-label');
    expect(labels).toHaveLength(12);
    expect(labels[0]).toHaveTextContent('forklift 0.92');
    expect(labels[1]).toHaveTextContent('person 0.88');
    expect(labels[1]).toHaveAttribute('data-inside');
    expect(labels[0]).not.toHaveAttribute('data-inside');
    // The legend lists the classes that occur in the shown items, in the document's order.
    const chips = within(region).getAllByRole('list', { name: 'Classes' })[0]!;
    expect(within(chips).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['person', 'forklift']);
  });

  it('hides the masks, the boxes and the labels with the three switches, on the card and in the dialog alike', async () => {
    panel({ fixture: withMasks(masksDocument()), mock: linksMock() });
    await screen.findByRole('region', { name: 'Sample predictions' });
    const group = screen.getByRole('group', { name: 'Show on the frames' });
    expect(within(group).getAllByRole('button').map((b) => b.textContent)).toEqual(['Masks', 'Boxes', 'Labels']);
    expect(within(group).getAllByRole('button').every((b) => b.getAttribute('aria-pressed') === 'true')).toBe(true);
    await userEvent.click(within(group).getByRole('button', { name: 'Masks' }));
    expect(scopes()[0]).toHaveAttribute('data-masks', 'off');
    expect(within(group).getByRole('button', { name: 'Masks' })).toHaveAttribute('aria-pressed', 'false');
    // The polygons stay in the DOM; the stylesheet hides them through the attribute.
    expect(card().querySelectorAll('polygon.res-mask').length).toBeGreaterThan(0);
    await userEvent.click(within(group).getByRole('button', { name: 'Boxes' }));
    expect(scopes()[0]).toHaveAttribute('data-boxes', 'off');
    await userEvent.click(within(group).getByRole('button', { name: 'Labels' }));
    expect(scopes()[0]).toHaveAttribute('data-labels', 'off');
    // The dialog carries the same choices, so a switch made there reaches the grid too.
    await userEvent.click(screen.getAllByRole('img', { name: /Sample prediction 1 of 6/ })[0]!.closest('button')!);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('group', { name: 'Show on the frames' })).toBeInTheDocument();
    expect(scopes()[1]).toHaveAttribute('data-masks', 'off');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Masks' }));
    expect(scopes()[0]).toHaveAttribute('data-masks', 'on');
    expect(scopes()[1]).toHaveAttribute('data-masks', 'on');
  });

  it('says the outlines could not be read and shows the frames without them when the document is broken', async () => {
    panel({ fixture: withMasks({ type: 'sample-masks', version: 1, classes: ['person'], items: [] }), mock: linksMock() });
    const region = await screen.findByRole('region', { name: 'Sample predictions' });
    expect(screen.getByRole('status')).toHaveTextContent('The outlines for this run could not be read, so the frames are shown without them.');
    expect(region.querySelectorAll('svg.res-overlay')).toHaveLength(0);
    expect(region.querySelectorAll('button.res-toggle')).toHaveLength(0);
    expect(region.querySelectorAll('span.res-label')).toHaveLength(0);
    // The frames are still there, plain, with today's alt text.
    expect(within(region).getAllByRole('img')).toHaveLength(6);
    expect(within(region).getAllByRole('img')[0]).toHaveAttribute('alt', 'Sample prediction 1 of 6');
  });

  it('renders a run without the document exactly as today: plain frames, no switches, no note', async () => {
    panel({ fixture: withMasks(), mock: linksMock() });
    const region = await screen.findByRole('region', { name: 'Sample predictions' });
    expect(region.querySelectorAll('.res-frame')).toHaveLength(0);
    expect(region.querySelectorAll('button.res-toggle')).toHaveLength(0);
    expect(region.querySelectorAll('svg.res-overlay')).toHaveLength(0);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(within(region).getAllByRole('img')[0]).toHaveAttribute('alt', 'Sample prediction 1 of 6');
    // The help comes from the sample-predictions contract entry.
    expect(within(region).getByText('Frames the model did not train on, with the boxes it is at least 25% sure of.')).toBeInTheDocument();
  });

  it('opens the clicked frame larger, with a hidden list of its detections', async () => {
    panel({ fixture: withMasks(masksDocument()), mock: linksMock() });
    const pictures = await screen.findAllByRole('img', { name: /Sample prediction \d of 6/ });
    await userEvent.click(pictures[1]!.closest('button')!);
    const dialog = await screen.findByRole('dialog', { name: 'Sample prediction 2 of 6: forklift 0.92, person 0.88' });
    const large = within(dialog).getByRole('img', { name: 'Sample prediction 2 of 6: forklift 0.92, person 0.88' });
    expect(large).toHaveAttribute('src', pictures[1]!.getAttribute('src')!);
    // The larger frame keeps the picture's ratio, and the detections are listed for a screen reader.
    expect(dialog.querySelector('.res-sample-large-wrap .res-frame')).toBeInTheDocument();
    const list = dialog.querySelector('ul.visually-hidden');
    expect(list).toBeInTheDocument();
    expect([...list!.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['forklift, confidence 0.92', 'person, confidence 0.88']);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close dialog' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('sizes the dialog box to the ratio of the opened picture, so the overlay lands on the picture', async () => {
    const doc = masksDocument();
    doc.items = doc.items.map((item, i) => (i === 1 ? { ...item, width: 540, height: 720 } : item));
    panel({ fixture: withMasks(doc), mock: linksMock() });
    // The grid frame of the portrait item keeps the picture's ratio.
    const portrait = (await screen.findAllByRole('img', { name: /Sample prediction 2 of 6/ }))[0]!;
    expect(portrait.closest('.res-frame')).toHaveStyle({ aspectRatio: '540 / 720' });
    await userEvent.click(portrait.closest('button')!);
    const dialog = await screen.findByRole('dialog');
    const wrap = dialog.querySelector<HTMLElement>('.res-sample-large-wrap')!;
    expect(wrap.style.getPropertyValue('--ratio')).toBe('0.75');
    expect(dialog.querySelector('.res-sample-large-wrap .res-frame')).toHaveStyle({ aspectRatio: '540 / 720' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close dialog' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('falls back to the 16:9 box when the opened picture is 1920x1080', async () => {
    panel({ fixture: withMasks(masksDocument()), mock: linksMock() });
    const pictures = await screen.findAllByRole('img', { name: /Sample prediction \d of 6/ });
    await userEvent.click(pictures[0]!.closest('button')!);
    const dialog = await screen.findByRole('dialog');
    const wrap = dialog.querySelector<HTMLElement>('.res-sample-large-wrap')!;
    expect(parseFloat(wrap.style.getPropertyValue('--ratio'))).toBeCloseTo(16 / 9, 4);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close dialog' }));
  });

  it('renders a class name that looks like markup as text only', async () => {
    panel({ fixture: withMasks(masksDocument({ classes: ['<img src=x onerror=alert(1)>', 'forklift', 'pallet'] })), mock: linksMock() });
    await screen.findByRole('region', { name: 'Sample predictions' });
    expect(screen.getAllByText('<img src=x onerror=alert(1)> 0.88')).toHaveLength(6);
    // Nothing was injected: the only pictures in the card are the six frames.
    expect(within(screen.getByRole('region', { name: 'Sample predictions' })).getAllByRole('img')).toHaveLength(6);
  });

  it('draws the outlines of an RF-DETR segmentation run, with numbers-only points and markup in a class name as text', async () => {
    const fixture = { ...withMasks(masksDocument({ classes: ['<b>x</b>', 'forklift', 'pallet'] })), family: 'rfdetr.segment' };
    panel({ fixture, mock: linksMock() });
    const region = await screen.findByRole('region', { name: 'Sample predictions' });
    const polygons = region.querySelectorAll('svg.res-overlay polygon.res-mask');
    expect(polygons).toHaveLength(12);
    for (const polygon of polygons) expect(polygon.getAttribute('points')).toMatch(/^[0-9.,\s]+$/);
    expect(within(region).getAllByText('<b>x</b> 0.88')).toHaveLength(6);
    expect(region.querySelector('b')).toBeNull();
  });

  it('refetches the links when a picture fails, as today', async () => {
    const mock = linksMock();
    panel({ fixture: withMasks(masksDocument()), mock });
    const pictures = await screen.findAllByRole('img', { name: /Sample prediction \d of 6/ });
    expect(pictures).toHaveLength(6);
    fireEvent.error(pictures[0]!);
    await waitFor(() => expect(screen.getAllByRole('img', { name: /Sample prediction \d of 6/ })[0]).toHaveAttribute('src', 'https://img.test/set-2/1.png'));
  });
});

describe('the sample-classes captions of a classification run (#241)', () => {
  /** A run whose metrics carry a sample-classes document with six items, the fourth one a wrong top guess. */
  const withClasses = (classes: unknown) => ({
    ...completeFixture,
    family: 'timm.classify',
    documents: {
      ...completeFixture.documents,
      'sample-predictions': {
        type: 'sample-predictions',
        version: 1,
        items: Array.from({ length: 6 }, (_, i) => ({ index: i + 1, file: `frame-${i + 1}.jpg` })),
      },
      'sample-classes': classes,
    },
  });

  const classesDocument = (over: Record<string, unknown> = {}) => ({
    type: 'sample-classes',
    version: 1,
    classes: ['car', 'bus', 'truck'],
    items: [
      { index: 1, trueClassId: 0, top: [{ classId: 0, confidence: 0.94 }, { classId: 1, confidence: 0.04 }, { classId: 2, confidence: 0.02 }] },
      { index: 2, trueClassId: 1, top: [{ classId: 1, confidence: 0.97 }, { classId: 0, confidence: 0.02 }, { classId: 2, confidence: 0.01 }] },
      { index: 3, trueClassId: 0, top: [{ classId: 0, confidence: 0.89 }, { classId: 1, confidence: 0.07 }, { classId: 2, confidence: 0.04 }] },
      { index: 4, trueClassId: 1, top: [{ classId: 0, confidence: 0.52 }, { classId: 1, confidence: 0.44 }, { classId: 2, confidence: 0.04 }] },
      { index: 5, trueClassId: 1, top: [{ classId: 1, confidence: 0.88 }, { classId: 2, confidence: 0.08 }, { classId: 0, confidence: 0.04 }] },
      { index: 6, trueClassId: 0, top: [{ classId: 0, confidence: 0.96 }, { classId: 2, confidence: 0.03 }, { classId: 1, confidence: 0.01 }] },
    ],
    ...over,
  });

  function clsPanel(fixture: unknown, mock: MockApi = mockApi()) {
    const metrics = parseMetrics(fixture);
    const api = createApi({ baseUrl: API_BASE, fetch: mock.fetch as typeof fetch });
    const queryClient = createQueryClient();
    queryClient.setDefaultOptions({ queries: { retry: false, staleTime: 0 } });
    return render(
      <ServicesProvider services={{ api, config: { apiBaseUrl: API_BASE }, auth: noAuth, session: null }}>
        <QueryClientProvider client={queryClient}>
          <TrainingResults
            contract={contract}
            epochs={metrics.epochs}
            bestEpoch={metrics.bestEpoch}
            documents={metrics.documents}
            running={false}
            totalEpochs={25}
            family={metrics.family}
            samplePredictions={metrics.samplePredictions}
            sampleClasses={metrics.sampleClasses}
            sampleClassesListed={metrics.sampleClassesListed}
            runId="run-1"
          />
        </QueryClientProvider>
      </ServicesProvider>,
    );
  }

  const captions = (region: HTMLElement) => [...region.querySelectorAll<HTMLElement>('.res-cap')];
  const trueLine = (cap: HTMLElement) => cap.querySelector<HTMLElement>('.res-cap-true')!.textContent;
  const topLine = (cap: HTMLElement) => cap.querySelector<HTMLElement>('.res-cap-top')!.textContent;

  it('captions each picture with the true class and the best guesses, and marks the wrong top guess', async () => {
    clsPanel(withClasses(classesDocument()), linksMock());
    const region = await screen.findByRole('region', { name: 'Sample predictions' });
    const caps = captions(region);
    expect(caps).toHaveLength(6);
    // The right ones: the true class on the first line, the three guesses separated by " · " on the second.
    expect(trueLine(caps[0]!)).toBe('True: car');
    expect(topLine(caps[0]!)).toBe('car 94% · bus 4% · truck 2%');
    expect(trueLine(caps[1]!)).toBe('True: bus');
    expect(topLine(caps[1]!)).toBe('bus 97% · car 2% · truck 1%');
    // The wrong one: the mark sits with the word, never colour alone, and the button carries data-wrong.
    expect(trueLine(caps[3]!)).toContain('True: bus');
    expect(caps[3]!.querySelector('.res-cap-wrong')).not.toBeNull();
    expect(caps[3]!.querySelector('.res-cap-wrong')!.textContent).toBe('Wrong');
    expect(topLine(caps[3]!)).toBe('car 52% · bus 44% · truck 4%');
    const buttons = within(region).getAllByRole('button');
    expect(buttons[3]).toHaveAttribute('data-wrong');
    expect(buttons[0]).not.toHaveAttribute('data-wrong');
    // The alt text says the true class and the top guess.
    const pictures = within(region).getAllByRole('img');
    expect(pictures[0]).toHaveAttribute('alt', 'Sample 1 of 6: true class car, top guess car 94%');
    expect(pictures[3]).toHaveAttribute('alt', 'Sample 4 of 6: true class bus, top guess car 52%');
  });

  it('renders a class name that looks like markup as text only', async () => {
    clsPanel(withClasses(classesDocument({ classes: ['<i>x</i>', 'bus', 'truck'] })), linksMock());
    const region = await screen.findByRole('region', { name: 'Sample predictions' });
    expect(trueLine(captions(region)[0]!)).toBe('True: <i>x</i>');
    // Nothing was injected: no <i> element exists in the card.
    expect(region.querySelector('i')).toBeNull();
  });

  it('ignores an item whose picture link is missing', async () => {
    clsPanel(withClasses(classesDocument()), linksMock(5));
    const region = await screen.findByRole('region', { name: 'Sample predictions' });
    expect(captions(region)).toHaveLength(5);
  });

  it('says the captions could not be read and shows the pictures plain when the document is broken', async () => {
    clsPanel(withClasses({ type: 'sample-classes', version: 1, classes: ['car'], items: [] }), linksMock());
    const region = await screen.findByRole('region', { name: 'Sample predictions' });
    expect(within(region).getByRole('status')).toHaveTextContent('The captions for this run could not be read, so the pictures are shown without them.');
    expect(captions(region)).toHaveLength(0);
    // The frames are still there, plain, with today's alt text.
    expect(within(region).getAllByRole('img')[0]).toHaveAttribute('alt', 'Sample prediction 1 of 6');
  });

  it('opens the clicked picture larger with the same alt text and the caption', async () => {
    clsPanel(withClasses(classesDocument()), linksMock());
    const pictures = await screen.findAllByRole('img', { name: /Sample \d of 6: true class/ });
    await userEvent.click(pictures[3]!.closest('button')!);
    const dialog = await screen.findByRole('dialog', { name: 'Sample 4 of 6: true class bus, top guess car 52%' });
    expect(within(dialog).getByRole('img', { name: 'Sample 4 of 6: true class bus, top guess car 52%' })).toBeInTheDocument();
    expect(dialog.querySelector('.res-cap .res-cap-true')!.textContent).toContain('True: bus');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close dialog' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});