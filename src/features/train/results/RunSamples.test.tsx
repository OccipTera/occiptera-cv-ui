import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider } from '@tanstack/react-query';
import { beforeAll, describe, expect, it } from 'vitest';
import { createQueryClient } from '@/app/queryClient.ts';
import { ServicesProvider } from '@/app/services.tsx';
import { noAuth } from '@/shared/api/auth.ts';
import { createApi } from '@/shared/api/client.ts';
import contractFixture from '@/test/fixtures/training-contract.json';
import clsFixture from '@/test/fixtures/training-run-classification-complete.json';
import completeFixture from '@/test/fixtures/training-run-complete.json';
import { API_BASE } from '@/test/renderApp.tsx';
import { mockApi, type MockApi } from '@/test/mockApi.ts';
import { parseMetrics } from '../runs.ts';
import type { TrainingContract } from '../contract.ts';
import { RunResults } from './RunResults.tsx';

// The plot is a lazy chunk; load it once up front so a loaded machine does not time the first test out.
beforeAll(() => import('@/shared/charts/ChartImpl.tsx'));

const contract = contractFixture as unknown as TrainingContract;

/** A run whose metrics carry a sample-predictions document with six pictures, and the sample-masks document when given. */
const withSamples = (masks?: unknown) => ({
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

/** Six frames, each with a forklift at 0.92 and a person at 0.88. */
const masksDocument = () => ({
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

function panel(over: { fixture?: unknown; running?: boolean; mock?: MockApi } = {}) {
  const metrics = parseMetrics(over.fixture ?? completeFixture);
  const mock = over.mock ?? mockApi();
  const api = createApi({ baseUrl: API_BASE, fetch: mock.fetch as typeof fetch });
  const queryClient = createQueryClient();
  queryClient.setDefaultOptions({ queries: { retry: false, staleTime: 0 } });
  return render(
    <ServicesProvider services={{ api, config: { apiBaseUrl: API_BASE }, auth: noAuth, session: null }}>
      <QueryClientProvider client={queryClient}>
        <div className="run-content">
          <RunResults
            contract={contract}
            epochs={metrics.epochs}
            bestEpoch={metrics.bestEpoch}
            documents={metrics.documents}
            cropSummary={metrics.cropSummary}
            running={over.running ?? false}
            totalEpochs={25}
            family={metrics.family}
            samplePredictions={metrics.samplePredictions}
            sampleMasks={metrics.sampleMasks}
            sampleMasksListed={metrics.sampleMasksListed}
            sampleClasses={metrics.sampleClasses}
            sampleClassesListed={metrics.sampleClassesListed}
            runId="run-1"
          />
        </div>
      </QueryClientProvider>
    </ServicesProvider>,
  );
}

const dialog = () => screen.getByRole('dialog');
const dialogButton = (name: string) => within(dialog()).getByRole('button', { name });

describe('the run page sample row', () => {
  it('shows the six sample predictions in one row, and opens the clicked one large with Previous and Next', async () => {
    panel({ fixture: withSamples(), mock: linksMock() });
    const pictures = await screen.findAllByRole('img', { name: /Sample prediction \d of 6/ });
    expect(pictures).toHaveLength(6);
    // One row of six: the grid carries the six-column class the stylesheet lays out.
    expect(document.querySelector('ul.res-samples')).toBeInTheDocument();
    // Open the third picture: the dialog's accessible name carries the position.
    await userEvent.click(pictures[2]!.closest('button')!);
    expect(await screen.findByRole('dialog', { name: 'Sample prediction 3 of 6' })).toHaveAttribute('aria-modal', 'true');
    const previous = dialogButton('Previous');
    const next = dialogButton('Next');
    expect(previous).toBeEnabled();
    expect(next).toBeEnabled();
    // Next walks on and Previous walks back.
    await userEvent.click(next);
    expect(screen.getByRole('dialog', { name: 'Sample prediction 4 of 6' })).toBeInTheDocument();
    await userEvent.click(dialogButton('Previous'));
    expect(screen.getByRole('dialog', { name: 'Sample prediction 3 of 6' })).toBeInTheDocument();
    // The walk clamps at the ends: the first picture disables Previous, the last disables Next.
    await userEvent.click(pictures[0]!.closest('button')!);
    expect(dialogButton('Previous')).toBeDisabled();
    expect(dialogButton('Next')).toBeEnabled();
    await userEvent.keyboard('{Escape}');
    await userEvent.click(pictures[5]!.closest('button')!);
    expect(dialogButton('Next')).toBeDisabled();
    expect(dialogButton('Previous')).toBeEnabled();
  });

  it('walks the pictures with the arrow keys, clamped at the ends', async () => {
    panel({ fixture: withSamples(), mock: linksMock() });
    const pictures = await screen.findAllByRole('img', { name: /Sample prediction \d of 6/ });
    await userEvent.click(pictures[0]!.closest('button')!);
    await screen.findByRole('dialog', { name: 'Sample prediction 1 of 6' });
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('dialog', { name: 'Sample prediction 2 of 6' })).toBeInTheDocument();
    await userEvent.keyboard('{ArrowLeft}');
    expect(screen.getByRole('dialog', { name: 'Sample prediction 1 of 6' })).toBeInTheDocument();
    // The first picture stays put on ArrowLeft, and the last on ArrowRight.
    await userEvent.keyboard('{ArrowLeft}');
    expect(screen.getByRole('dialog', { name: 'Sample prediction 1 of 6' })).toBeInTheDocument();
    await userEvent.keyboard('{ArrowRight}{ArrowRight}{ArrowRight}{ArrowRight}{ArrowRight}');
    expect(screen.getByRole('dialog', { name: 'Sample prediction 6 of 6' })).toBeInTheDocument();
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('dialog', { name: 'Sample prediction 6 of 6' })).toBeInTheDocument();
  });

  it('traps the focus inside the dialog, and Escape closes it and returns focus to the picture that opened it', async () => {
    panel({ fixture: withSamples(), mock: linksMock() });
    const pictures = await screen.findAllByRole('img', { name: /Sample prediction \d of 6/ });
    await userEvent.click(pictures[2]!.closest('button')!);
    const opener = pictures[2]!.closest('button')!;
    // The focus starts inside the dialog, and Tab wraps at both ends.
    expect(dialog().contains(document.activeElement)).toBe(true);
    const close = dialogButton('Close dialog');
    const next = dialogButton('Next');
    // Tab from the last button wraps to the first, and Shift+Tab from the first wraps to the last.
    next.focus();
    fireEvent.keyDown(next, { key: 'Tab' });
    expect(document.activeElement).toBe(close);
    fireEvent.keyDown(close, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(next);
    // Escape closes the dialog and the focus returns to the picture that opened it.
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(document.activeElement).toBe(opener);
  });

  it('keeps the mask switches, the class legend and the overlay of a segmentation run', async () => {
    panel({ fixture: withSamples(masksDocument()), mock: linksMock() });
    const region = await screen.findByRole('region', { name: 'Sample predictions' });
    const group = screen.getByRole('group', { name: 'Show on the frames' });
    expect(within(group).getAllByRole('button').map((b) => b.textContent)).toEqual(['Masks', 'Boxes', 'Labels']);
    // The overlay is drawn over the frames, and the legend lists the classes that occur.
    expect(region.querySelectorAll('svg.res-overlay')).toHaveLength(6);
    expect(within(region).getAllByRole('list', { name: 'Classes' })[0]).toBeInTheDocument();
    // The switches hide the outlines through the card's attributes.
    await userEvent.click(within(group).getByRole('button', { name: 'Masks' }));
    expect(region).toHaveAttribute('data-masks', 'off');
    expect(within(group).getByRole('button', { name: 'Masks' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('keeps the captions of a classification run, with the wrong mark on the wrong top guess', async () => {
    panel({ fixture: clsFixture, mock: linksMock() });
    const region = await screen.findByRole('region', { name: 'Sample predictions' });
    const caps = [...region.querySelectorAll<HTMLElement>('.res-cap')];
    expect(caps).toHaveLength(6);
    expect(caps[0]!.querySelector('.res-cap-true')!.textContent).toBe('True: car');
    expect(caps[3]!.querySelector('.res-cap-wrong')!.textContent).toBe('Wrong');
    const buttons = within(region).getAllByRole('button');
    expect(buttons[3]).toHaveAttribute('data-wrong');
    expect(buttons[0]).not.toHaveAttribute('data-wrong');
  });

  it('shows no sample card for a run without the document, and none while the run is going', async () => {
    const mock = linksMock();
    const { unmount } = panel({ mock });
    await screen.findByRole('img', { name: /^Loss\./ });
    expect(screen.queryByRole('region', { name: 'Sample predictions' })).not.toBeInTheDocument();
    expect(mock.callsTo('/api/v1/training-runs/run-1/artifacts/predictions')).toHaveLength(0);
    unmount();
    const running = panel({ fixture: withSamples(), running: true, mock });
    await screen.findByRole('img', { name: /^Loss\./ });
    expect(screen.queryByRole('region', { name: 'Sample predictions' })).not.toBeInTheDocument();
    expect(mock.callsTo('/api/v1/training-runs/run-1/artifacts/predictions')).toHaveLength(0);
    running.unmount();
  });
});
