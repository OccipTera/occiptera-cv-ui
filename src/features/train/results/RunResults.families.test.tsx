import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider } from '@tanstack/react-query';
import { beforeAll, describe, expect, it } from 'vitest';
import { createQueryClient } from '@/app/queryClient.ts';
import { ServicesProvider } from '@/app/services.tsx';
import { noAuth } from '@/shared/api/auth.ts';
import { createApi } from '@/shared/api/client.ts';
import { formatTick } from '@/shared/charts/format.ts';
import contractFixture from '@/test/fixtures/training-contract.json';
import clsCompleteFixture from '@/test/fixtures/training-run-classification-complete.json';
import clsManyFixture from '@/test/fixtures/training-run-classification-many-classes.json';
import completeFixture from '@/test/fixtures/training-run-complete.json';
import legacyFixture from '@/test/fixtures/training-run-legacy.json';
import obbFixture from '@/test/fixtures/training-run-obb-complete.json';
import segFixture from '@/test/fixtures/training-run-segmentation-complete.json';
import { API_BASE } from '@/test/renderApp.tsx';
import { mockApi } from '@/test/mockApi.ts';
import { parseMetrics } from '../runs.ts';
import type { TrainingContract } from '../contract.ts';
import { RunResults } from './RunResults.tsx';

// The plot is a lazy chunk; load it once up front so a loaded machine does not time the first test out.
beforeAll(() => import('@/shared/charts/ChartImpl.tsx'));

const contract = contractFixture as unknown as TrainingContract;

function panel(over: { fixture?: unknown; running?: boolean } = {}) {
  const metrics = parseMetrics(over.fixture ?? completeFixture);
  const mock = mockApi();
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

/** The score tiles, in order, and their labels. */
const tiles = () => within(screen.getByRole('list', { name: 'Scores' })).getAllByRole('listitem');
const tileLabels = () => tiles().map((tile) => tile.querySelector('.res-tile-label')?.textContent);
/** The loss chart's view switch, when it has one. */
const lossViews = () => within(screen.getByRole('radiogroup', { name: 'Loss measured on' })).getAllByRole('radio').map((radio) => radio.textContent);

describe('the run page results, per family', () => {
  it('shows the detection run\'s four scores, its three charts and the matrix', async () => {
    panel({ fixture: completeFixture });
    expect(await screen.findByRole('img', { name: /^Loss\./ })).toBeInTheDocument();
    // The contract's global tiles: mAP50, mAP50-95, precision and recall, read at the best epoch (20).
    expect(tileLabels()).toEqual(['mAP50', 'mAP50-95', 'Precision', 'Recall']);
    expect(tiles()[0]).toHaveTextContent('0.91');
    expect(tiles()[1]).toHaveTextContent('0.64');
    expect(tiles()[2]).toHaveTextContent('0.88');
    expect(tiles()[3]).toHaveTextContent('0.84');
    // The detection charts: loss with its two views, precision and recall, accuracy, and the matrix.
    expect(screen.getByRole('img', { name: /^Precision and recall\./ })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /^Accuracy \(mAP\)\./ })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /^Confusion matrix/ })).toBeInTheDocument();
    expect(lossViews()).toEqual(['Box position', 'Class name']);
  });

  it('shows the segmentation run\'s mask accuracy scores, its mask chart and its mask view', async () => {
    panel({ fixture: segFixture });
    expect(await screen.findByRole('img', { name: /^Loss\./ })).toBeInTheDocument();
    // The family's five tiles: the two mask accuracies first, then the box accuracy, precision and recall.
    expect(tileLabels()).toEqual(['Mask mAP50-95', 'Mask mAP50', 'Box mAP50-95', 'Precision', 'Recall']);
    // The mask tiles read the mask accuracy at the best epoch (20): 0.58 and 0.86.
    expect(tiles()[0]).toHaveTextContent('0.58');
    expect(tiles()[1]).toHaveTextContent('0.86');
    // The mask accuracy chart draws, and the loss chart carries the family's mask view.
    expect(screen.getByRole('img', { name: /^Mask accuracy \(mAP\)\./ })).toBeInTheDocument();
    expect(lossViews()).toEqual(['Box position', 'Mask shape', 'Class name']);
  });

  it('shows the rotated-box run\'s angle loss view and its four scores', async () => {
    panel({ fixture: obbFixture });
    expect(await screen.findByRole('img', { name: /^Loss\./ })).toBeInTheDocument();
    // The rotated-box family keeps the contract's global tiles.
    expect(tileLabels()).toEqual(['mAP50', 'mAP50-95', 'Precision', 'Recall']);
    // The loss chart carries the family's angle view, and it draws the angle losses.
    expect(lossViews()).toEqual(['Box position', 'Box angle', 'Class name']);
    await userEvent.click(screen.getByRole('radio', { name: 'Box angle' }));
    const row = document.querySelector('.run-epoch-row')!;
    expect(row.textContent).toContain(formatTick(obbFixture.epochs[19]!.trainAngleLoss));
    // The precision, recall and accuracy charts draw as they do for a detection run.
    expect(screen.getByRole('img', { name: /^Precision and recall\./ })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /^Accuracy \(mAP\)\./ })).toBeInTheDocument();
  });

  it('shows the classification run\'s top-1 and top-5 scores, with top-5 noted for five classes or fewer', async () => {
    panel({ fixture: clsCompleteFixture });
    expect(await screen.findByRole('img', { name: /^Accuracy\./ })).toBeInTheDocument();
    // The family's three tiles: top-1 accuracy, top-5 accuracy and the validation loss.
    expect(tileLabels()).toEqual(['Top-1 accuracy', 'Top-5 accuracy', 'Validation loss']);
    expect(tiles()[0]).toHaveTextContent('0.92');
    // The top-5 tile says why it is not a score with five classes or fewer, and its line is not drawn.
    expect(screen.getByText('Not recorded: always 100% with five classes or fewer.')).toBeInTheDocument();
    expect(screen.queryByText('Top-5 accuracy', { selector: '.chart-legend *' })).not.toBeInTheDocument();
    expect(screen.getByText(/Top-5 is not drawn: it is always 100% with five classes or fewer\./)).toBeInTheDocument();
  });

  it('shows the top-5 score as a score above five classes', async () => {
    panel({ fixture: clsManyFixture });
    expect(await screen.findByRole('img', { name: /^Accuracy\./ })).toBeInTheDocument();
    expect(screen.queryByText('Not recorded: always 100% with five classes or fewer.')).not.toBeInTheDocument();
    // The top-5 tile reads the score at the best epoch (12): 0.98, and the top-5 line is drawn.
    const top5 = tiles().find((tile) => tile.querySelector('.res-tile-label')?.textContent === 'Top-5 accuracy');
    expect(top5).toHaveTextContent('0.98');
    expect(screen.getByText('Top-5 accuracy', { selector: '.chart-legend *' })).toBeInTheDocument();
  });

  it('says "Not recorded" for the older run everywhere it never had the metrics', async () => {
    panel({ fixture: legacyFixture });
    // The old run recorded only box loss and mAP50-95: the accuracy chart draws, the rest says so.
    expect(await screen.findByRole('img', { name: /^Accuracy \(mAP\)\./ })).toBeInTheDocument();
    expect(screen.getAllByText('Not recorded for this run. Runs trained from now on record it.')).toHaveLength(3);
    expect(screen.queryByRole('img', { name: /^Loss\./ })).not.toBeInTheDocument();
    expect(screen.queryByRole('img', { name: /^Precision and recall\./ })).not.toBeInTheDocument();
    expect(screen.queryByRole('img', { name: /^Confusion matrix/ })).not.toBeInTheDocument();
    expect(screen.getByText('Scores are the latest values.')).toBeInTheDocument();
  });
});
