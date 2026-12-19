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

  it('refetches the links when a picture fails, as today', async () => {
    const mock = linksMock();
    panel({ fixture: withMasks(masksDocument()), mock });
    const pictures = await screen.findAllByRole('img', { name: /Sample prediction \d of 6/ });
    expect(pictures).toHaveLength(6);
    fireEvent.error(pictures[0]!);
    await waitFor(() => expect(screen.getAllByRole('img', { name: /Sample prediction \d of 6/ })[0]).toHaveAttribute('src', 'https://img.test/set-2/1.png'));
  });
});