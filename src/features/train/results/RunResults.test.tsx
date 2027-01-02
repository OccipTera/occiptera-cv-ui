import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider } from '@tanstack/react-query';
import { beforeAll, describe, expect, it } from 'vitest';
import { createQueryClient } from '@/app/queryClient.ts';
import { ServicesProvider } from '@/app/services.tsx';
import { noAuth } from '@/shared/api/auth.ts';
import { createApi } from '@/shared/api/client.ts';
import { formatTick } from '@/shared/charts/format.ts';
import contractFixture from '@/test/fixtures/training-contract.json';
import completeFixture from '@/test/fixtures/training-run-complete.json';
import { API_BASE } from '@/test/renderApp.tsx';
import { mockApi, type MockApi } from '@/test/mockApi.ts';
import { parseMetrics } from '../runs.ts';
import type { TrainingContract } from '../contract.ts';
import { RunResults } from './RunResults.tsx';

// The plot is a lazy chunk; load it once up front so a loaded machine does not time the first test out.
beforeAll(() => import('@/shared/charts/ChartImpl.tsx'));

const contract = contractFixture as unknown as TrainingContract;

/** A segmentation run: the mask metrics join the points, so the contract's fourth chart draws. */
const segFixture = {
  ...completeFixture,
  family: 'ultralytics.segment',
  epochs: completeFixture.epochs.map((p) => ({ ...p, maskMap50: 0.9 - p.epoch / 100, maskMap5095: 0.6 - p.epoch / 100, trainSegLoss: 1.5 - p.epoch / 50, valSegLoss: 1.6 - p.epoch / 50 })),
};

function panel(over: { contract?: TrainingContract; fixture?: unknown; running?: boolean; totalEpochs?: number; mock?: MockApi } = {}) {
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
            contract={over.contract ?? contract}
            epochs={metrics.epochs}
            bestEpoch={metrics.bestEpoch}
            documents={metrics.documents}
            cropSummary={metrics.cropSummary}
            running={over.running ?? false}
            totalEpochs={over.totalEpochs ?? 25}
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

/** The chart grid's cards, in order. */
const cards = () => Array.from(document.querySelectorAll<HTMLElement>('.run-content .res-grid > .res-card'));
/** The read-out row's epoch word of every chart card, in order. */
const epochWords = () => Array.from(document.querySelectorAll('.run-epoch-row .run-epoch-at')).map((el) => el.textContent);

describe('the run page results', () => {
  it('shows the score tiles of the best epoch and the note that says the dotted line marks it', async () => {
    panel();
    const tiles = await screen.findByRole('list', { name: 'Scores' });
    expect(within(tiles).getAllByRole('listitem')).toHaveLength(4);
    expect(screen.getByText('Scores are from the best epoch, 20. The dotted line marks it.')).toBeInTheDocument();
  });

  it('fills the chart grid so an odd number of cards leaves no hole: three and five take the last card whole, four do not', async () => {
    // A contract without a confusion-matrix document leaves three cards: the third takes the whole row.
    const noMatrix = { ...contract, documents: contract.documents?.filter((doc) => doc.id !== 'confusion-matrix') } as TrainingContract;
    const three = panel({ contract: noMatrix, fixture: { ...completeFixture, documents: {} } });
    await waitFor(() => expect(screen.getByRole('img', { name: /^Loss\./ })).toBeInTheDocument());
    expect(cards()).toHaveLength(3);
    expect(document.querySelectorAll('.run-content .res-grid > .res-card:nth-child(3):last-child')).toHaveLength(1);
    three.unmount();

    const four = panel();
    await waitFor(() => expect(screen.getByRole('img', { name: /^Loss\./ })).toBeInTheDocument());
    expect(cards()).toHaveLength(4);
    expect(document.querySelectorAll('.run-content .res-grid > .res-card:nth-child(5):last-child')).toHaveLength(0);
    four.unmount();

    panel({ fixture: segFixture });
    await waitFor(() => expect(screen.getByRole('img', { name: /^Loss\./ })).toBeInTheDocument());
    expect(cards()).toHaveLength(5);
    const last = document.querySelectorAll('.run-content .res-grid > .res-card:nth-child(5):last-child');
    expect(last).toHaveLength(1);
    expect(last[0]).toBe(cards()[4]);
  });

  it('moves every chart read-out with the pointer on one chart, and restores the best epoch when it leaves', async () => {
    panel();
    await waitFor(() => expect(screen.getByRole('img', { name: /^Loss\./ })).toBeInTheDocument());
    expect(epochWords()).toEqual(['Epoch 20', 'Epoch 20', 'Epoch 20']);
    const plots = document.querySelectorAll('.chart-canvas');
    expect(plots.length).toBeGreaterThanOrEqual(3);
    fireEvent.mouseMove(plots[0]!, { clientX: 0 });
    expect(epochWords()).toEqual(['Epoch 1', 'Epoch 1', 'Epoch 1']);
    // The read-out names the values the chart holds at that epoch.
    const row = document.querySelector('.run-epoch-row')!;
    expect(row.textContent).toContain(formatTick(completeFixture.epochs[0]!.trainBoxLoss));
    fireEvent.mouseLeave(plots[0]!);
    expect(epochWords()).toEqual(['Epoch 20', 'Epoch 20', 'Epoch 20']);
  });

  it('windows every chart with the one "Epochs shown" switch', async () => {
    panel();
    await userEvent.click(screen.getByRole('radio', { name: 'Last 10' }));
    expect(screen.getByRole('radio', { name: 'Last 10' })).toHaveAttribute('aria-checked', 'true');
    const table = await screen.findByRole('table', { name: 'Loss' });
    expect(within(table).getAllByRole('row')).toHaveLength(11); // header + 10 epochs
  });

  it('switches the loss chart between its parts and the read-out follows', async () => {
    panel();
    await waitFor(() => expect(screen.getByRole('img', { name: /^Loss\./ })).toBeInTheDocument());
    const row = () => document.querySelector('.run-epoch-row')!;
    expect(row().textContent).toContain(formatTick(completeFixture.epochs[19]!.trainBoxLoss));
    await userEvent.click(screen.getByRole('radio', { name: 'Class name' }));
    expect(row().textContent).toContain(formatTick(completeFixture.epochs[19]!.trainClsLoss));
  });

  it('gives every chart its values as a hidden table of the shown epochs', async () => {
    panel();
    for (const name of ['Loss', 'Precision and recall', 'Accuracy (mAP)']) {
      const table = await screen.findByRole('table', { name });
      expect(within(table).getAllByRole('row')).toHaveLength(26); // header + 25 epochs
      expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)[0]).toBe('Epoch');
    }
  });
});
