import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider } from '@tanstack/react-query';
import { beforeAll, describe, expect, it } from 'vitest';
import { createQueryClient } from '@/app/queryClient.ts';
import { ServicesProvider } from '@/app/services.tsx';
import { noAuth } from '@/shared/api/auth.ts';
import { createApi } from '@/shared/api/client.ts';
import contractFixture from '@/test/fixtures/training-contract.json';
import clsCompleteFixture from '@/test/fixtures/training-run-classification-complete.json';
import clsManyFixture from '@/test/fixtures/training-run-classification-many-classes.json';
import clsRunningFixture from '@/test/fixtures/training-run-classification-running.json';
import completeFixture from '@/test/fixtures/training-run-complete.json';
import legacyFixture from '@/test/fixtures/training-run-legacy.json';
import overfittingFixture from '@/test/fixtures/training-run-overfitting.json';
import runningFixture from '@/test/fixtures/training-run-running.json';
import singleClassFixture from '@/test/fixtures/training-run-single-class.json';
import { API_BASE } from '@/test/renderApp.tsx';
import { mockApi, type MockApi } from '@/test/mockApi.ts';
import { parseMetrics } from '../runs.ts';
import type { TrainingContract } from '../contract.ts';
import { TrainingResults } from './TrainingResults.tsx';

// The plot is a lazy chunk; load it once up front so a loaded machine does not time the first test out.
beforeAll(() => import('@/shared/charts/ChartImpl.tsx'));

const contract = contractFixture as unknown as TrainingContract;

/** A run whose metrics carry a sample-predictions document with `count` pictures. */
const withSamples = (count: number) => ({
  ...completeFixture,
  documents: {
    ...completeFixture.documents,
    'sample-predictions': {
      type: 'sample-predictions',
      version: 1,
      items: Array.from({ length: count }, (_, i) => ({ index: i + 1, file: `frame-${i + 1}.jpg` })),
    },
  },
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

const predictionsCalls = (mock: MockApi) => mock.callsTo('/api/v1/training-runs/run-1/artifacts/predictions');

function panel(over: { contract?: TrainingContract; fixture?: unknown; running?: boolean; totalEpochs?: number; mock?: MockApi } = {}) {
  const metrics = parseMetrics(over.fixture ?? completeFixture);
  const mock = over.mock ?? mockApi();
  const api = createApi({ baseUrl: API_BASE, fetch: mock.fetch as typeof fetch });
  const queryClient = createQueryClient();
  queryClient.setDefaultOptions({ queries: { retry: false, staleTime: 0 } });
  return render(
    <ServicesProvider services={{ api, config: { apiBaseUrl: API_BASE }, auth: noAuth, session: null }}>
      <QueryClientProvider client={queryClient}>
        <TrainingResults
          contract={over.contract ?? contract}
          epochs={metrics.epochs}
          bestEpoch={metrics.bestEpoch}
          documents={metrics.documents}
          running={over.running ?? false}
          totalEpochs={over.totalEpochs ?? 25}
          family={metrics.family}
          samplePredictions={metrics.samplePredictions}
          runId="run-1"
        />
      </QueryClientProvider>
    </ServicesProvider>,
  );
}

describe('the results panel, rendered from the contract', () => {
  it('draws one tile per contract tile and one chart per contract chart', async () => {
    panel();
    // The tiles read the best epoch: the contract's tiles are mAP50, mAP50-95, precision and recall.
    const tiles = screen.getAllByRole('list', { name: 'Scores' })[0]!;
    expect(within(tiles).getAllByRole('listitem')).toHaveLength(4);
    expect(within(tiles).getByText('0.91')).toBeInTheDocument(); // mAP50 at the best epoch
    expect(within(tiles).getAllByText('Good')).toHaveLength(4); // every tile is in its good band
    // One chart per contract chart declaration, plus the confusion matrix card.
    expect(await screen.findByRole('img', { name: /^Loss\./ })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /^Precision and recall\./ })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /^Accuracy \(mAP\)\./ })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /^Confusion matrix/ })).toBeInTheDocument();
    expect(screen.getByText('25 epochs. The scores are from the best epoch, 20.')).toBeInTheDocument();
  });

  it('renders a chart the contract adds, with no code change', async () => {
    const extra = {
      ...contract,
      families: [...contract.families, { id: 'fictional.detect', label: 'Fictional detection', help: 'Finds things.' }],
      metrics: [...contract.metrics, { id: 'depthLoss', label: 'Depth loss', help: 'How deep the model goes.', unit: 'loss', better: 'lower', families: ['fictional.detect'] }],
      charts: [...contract.charts, { id: 'depth', title: 'Depth', help: 'How deep the model goes per epoch.', y: 'auto', metrics: ['depthLoss'] }],
    };
    // The run belongs to the fictional family, so only its chart shows.
    const fixture = { ...completeFixture, family: 'fictional.detect', epochs: completeFixture.epochs.map((p) => ({ ...p, depthLoss: 1 / p.epoch })) };
    panel({ contract: extra as TrainingContract, fixture });
    // The plot is a lazy chunk: the first chart's img appears once the chunk has loaded.
    expect(await screen.findByRole('img', { name: /^Depth\./ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Depth loss' })).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: /^Loss\./ })).not.toBeInTheDocument();
  });

  it('shows only the tiles and charts of the run\'s family', async () => {
    const twoFamilies = {
      ...contract,
      families: [...contract.families, { id: 'fictional.detect', label: 'Fictional detection', help: 'Finds things.' }],
      metrics: [...contract.metrics, { id: 'depthLoss', label: 'Depth loss', help: 'How deep the model goes.', unit: 'loss', better: 'lower', families: ['fictional.detect'] }],
      charts: [...contract.charts, { id: 'depth', title: 'Depth', help: 'How deep the model goes per epoch.', y: 'auto', metrics: ['depthLoss'] }],
      tiles: [...contract.tiles, 'depthLoss'],
    };
    // A run of the first family shows no fictional tile or chart.
    const first = panel({ contract: twoFamilies as TrainingContract });
    expect(await screen.findByRole('img', { name: /^Loss\./ })).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: /^Depth\./ })).not.toBeInTheDocument();
    expect(within(screen.getAllByRole('list', { name: 'Scores' })[0]!).getAllByRole('listitem')).toHaveLength(4);
    first.unmount();
    // A run of the fictional family shows only the fictional ones.
    const fictional = { ...completeFixture, family: 'fictional.detect', epochs: completeFixture.epochs.map((p) => ({ ...p, depthLoss: 1 / p.epoch })) };
    const second = panel({ contract: twoFamilies as TrainingContract, fixture: fictional });
    expect(await screen.findByRole('img', { name: /^Depth\./ })).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: /^Loss\./ })).not.toBeInTheDocument();
    expect(screen.queryByRole('img', { name: /^Precision and recall\./ })).not.toBeInTheDocument();
    expect(screen.queryByRole('img', { name: /^Accuracy \(mAP\)\./ })).not.toBeInTheDocument();
    expect(within(screen.getAllByRole('list', { name: 'Scores' })[0]!).getAllByRole('listitem')).toHaveLength(1);
    second.unmount();
    // A run without a family behaves as the first family.
    panel({ contract: twoFamilies as TrainingContract, fixture: { ...completeFixture, family: undefined } });
    expect(await screen.findByRole('img', { name: /^Loss\./ })).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: /^Depth\./ })).not.toBeInTheDocument();
  });

  it('shows the segmentation family\'s mask chart, mask view and five tiles, and none of them for a detection run', async () => {
    // A segmentation run: the mask metrics join the points, and the run's family is ultralytics.segment.
    const segFixture = {
      ...completeFixture,
      family: 'ultralytics.segment',
      epochs: completeFixture.epochs.map((p) => ({ ...p, maskMap50: 0.9 - p.epoch / 100, maskMap5095: 0.6 - p.epoch / 100, trainSegLoss: 1.5 - p.epoch / 50, valSegLoss: 1.6 - p.epoch / 50 })),
    };
    const seg = panel({ fixture: segFixture });
    // The mask chart draws, and the loss chart carries the family's third view.
    expect(await screen.findByRole('img', { name: /^Mask accuracy \(mAP\)\./ })).toBeInTheDocument();
    const switcher = screen.getByRole('radiogroup', { name: 'Loss measured on' });
    expect(within(switcher).getAllByRole('radio').map((r) => r.textContent)).toEqual(['Box position', 'Mask shape', 'Class name']);
    // The five tiles are the family's, and the object tile carries the label the contract gives it.
    const tiles = screen.getAllByRole('list', { name: 'Scores' })[0]!;
    expect(tiles).toHaveClass('res-tiles-5');
    expect(within(tiles).getAllByRole('listitem')).toHaveLength(5);
    expect(within(tiles).getByText('Mask mAP50-95')).toBeInTheDocument();
    expect(within(tiles).getByText('Mask mAP50')).toBeInTheDocument();
    expect(within(tiles).getByText('Box mAP50-95')).toBeInTheDocument();
    seg.unmount();
    // A detection run sees exactly today's panel: no mask chart, and the loss switch has two views.
    panel();
    expect(await screen.findByRole('img', { name: /^Loss\./ })).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: /^Mask accuracy/ })).not.toBeInTheDocument();
    expect(within(screen.getByRole('radiogroup', { name: 'Loss measured on' })).getAllByRole('radio')).toHaveLength(2);
  });

  it('shows the RF-DETR segmentation family\'s mask chart, mask view and tiles, and no mask precision or recall', async () => {
    const segFixture = {
      ...completeFixture,
      family: 'rfdetr.segment',
      epochs: completeFixture.epochs.map((p) => ({ ...p, maskMap50: 0.9 - p.epoch / 100, maskMap5095: 0.6 - p.epoch / 100, trainSegLoss: 1.5 - p.epoch / 50, valSegLoss: 1.6 - p.epoch / 50 })),
    };
    panel({ fixture: segFixture });
    expect(await screen.findByRole('img', { name: /^Mask accuracy \(mAP\)\./ })).toBeInTheDocument();
    const switcher = screen.getByRole('radiogroup', { name: 'Loss measured on' });
    expect(within(switcher).getAllByRole('radio').map((r) => r.textContent)).toEqual(['Box position', 'Mask shape', 'Class name']);
    const tiles = screen.getAllByRole('list', { name: 'Scores' })[0]!;
    expect(within(tiles).getAllByRole('listitem')).toHaveLength(5);
    for (const label of ['Mask mAP50-95', 'Mask mAP50', 'Box mAP50-95', 'Precision', 'Recall']) expect(within(tiles).getByText(label)).toBeInTheDocument();
    expect(within(tiles).queryByText(/Mask precision|Mask recall/)).toBeNull();
  });

  it('reads a "lower is better" tile with the bands flipped, and a higher one as now', () => {
    const lower = { ...contract, metrics: contract.metrics.map((m) => (m.id === 'map50' ? { ...m, better: 'lower', bands: { good: 0.2, fair: 0.5 } } : m)) };
    const point = (map50: number) => ({ ...completeFixture, bestEpoch: 1, epochs: [{ epoch: 1, map50 }] });
    const wordOf = (over: { contract?: TrainingContract }, map50: number) => {
      const { unmount } = panel({ ...over, fixture: point(map50) });
      const tile = within(screen.getAllByRole('list', { name: 'Scores' })[0]!).getByText('mAP50').closest('.res-tile') as HTMLElement;
      const word = within(tile).getByText(/Good|Fair|Needs work|Not recorded/).textContent;
      unmount();
      return word;
    };
    // A lower-is-better tile reads the bands the other way round.
    expect(wordOf({ contract: lower as TrainingContract }, 0.1)).toBe('Good');
    expect(wordOf({ contract: lower as TrainingContract }, 0.4)).toBe('Fair');
    expect(wordOf({ contract: lower as TrainingContract }, 0.9)).toBe('Needs work');
    // A higher-is-better tile reads as before.
    expect(wordOf({}, 0.1)).toBe('Needs work');
    expect(wordOf({}, 0.4)).toBe('Needs work');
    expect(wordOf({}, 0.9)).toBe('Good');
  });

  it('shows the overfitting warning for a run whose validation loss rises, and not for a clean one', () => {
    const { unmount } = panel({ fixture: overfittingFixture });
    expect(screen.getByText(/Validation loss has risen for the last 8 epochs while training loss kept falling/)).toBeInTheDocument();
    unmount();
    panel();
    expect(screen.queryByText(/Validation loss has risen/)).not.toBeInTheDocument();
  });

  it('renders an old run\'s accuracy chart and says "Not recorded" everywhere else', () => {
    panel({ fixture: legacyFixture });
    // The old run recorded only box loss and mAP50-95: the accuracy chart draws, the rest says so.
    expect(screen.getByRole('img', { name: /^Accuracy \(mAP\)\./ })).toBeInTheDocument();
    expect(screen.getAllByText('Not recorded for this run. Runs trained from now on record it.')).toHaveLength(3);
    expect(screen.queryByRole('img', { name: /^Loss\./ })).not.toBeInTheDocument();
    expect(screen.queryByRole('img', { name: /^Precision and recall\./ })).not.toBeInTheDocument();
    expect(screen.queryByRole('img', { name: /^Confusion matrix/ })).not.toBeInTheDocument();
    expect(screen.getByText('25 epochs. The scores are the latest values.')).toBeInTheDocument();
  });

  it('renders the matrix as a heatmap with its hidden data table, and the pairs list above 20 classes', async () => {
    const view = panel();
    const table = await screen.findByRole('table', { name: 'Confusion matrix' });
    expect(within(table).getAllByRole('rowheader').map((h) => h.textContent)).toEqual(['car', 'truck', 'bus', 'person', 'background']);
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['True class', 'car', 'truck', 'bus', 'person', 'background']);
    view.unmount();
    // The single-class run's matrix is two by two.
    const small = panel({ fixture: singleClassFixture });
    const two = await screen.findByRole('table', { name: 'Confusion matrix' });
    expect(within(two).getAllByRole('rowheader').map((h) => h.textContent)).toEqual(['0', 'background']);
    small.unmount();
  });

  it('lists the ten most-confused pairs above 20 classes', () => {
    const classes = Array.from({ length: 21 }, (_, i) => `c${i}`);
    const matrix = classes.map((_, row) => classes.map((_, column) => (row === column ? 10 : row < column ? 1 : 2)));
    panel({ fixture: { ...completeFixture, documents: { 'confusion-matrix': { type: 'confusion-matrix', version: 1, classes, matrix } } } });
    const pairs = screen.getAllByRole('listitem').filter((li) => li.closest('ul.res-pairs'));
    expect(pairs).toHaveLength(10);
    expect(screen.queryByRole('img', { name: /^Confusion matrix/ })).not.toBeInTheDocument();
  });

  it('zooms every chart with the one "Epochs shown" switch', async () => {
    panel();
    await userEvent.click(screen.getByRole('radio', { name: 'Last 10' }));
    expect(screen.getByRole('radio', { name: 'Last 10' })).toHaveAttribute('aria-checked', 'true');
    const table = await screen.findByRole('table', { name: 'Loss' });
    expect(within(table).getAllByRole('row')).toHaveLength(11); // header + 10 epochs
  });

  it('switches the loss chart between its views', async () => {
    panel();
    const switcher = screen.getByRole('radiogroup', { name: 'Loss measured on' });
    expect(within(switcher).getAllByRole('radio').map((r) => r.textContent)).toEqual(['Box position', 'Class name']);
    await userEvent.click(within(switcher).getByRole('radio', { name: 'Class name' }));
    expect(within(switcher).getByRole('radio', { name: 'Class name' })).toHaveAttribute('aria-checked', 'true');
  });

  it('says the matrix appears when the run finishes, while it runs', () => {
    panel({ fixture: runningFixture, running: true, totalEpochs: 50 });
    expect(screen.getByText('Appears when the run finishes')).toBeInTheDocument();
    expect(screen.getByText("It is made from the best epoch's final check on the validation frames.")).toBeInTheDocument();
    expect(screen.getByText('Epoch 23 of 50. The scores are the latest values and change every epoch.')).toBeInTheDocument();
  });
});

describe('the sample-predictions card', () => {
  it('shows the card with its heading, the pictures and the sentence when the run has the document', async () => {
    panel({ fixture: withSamples(6), mock: linksMock() });
    const card = await screen.findByRole('region', { name: 'Sample predictions' });
    expect(within(card).getByRole('heading', { name: 'Sample predictions' })).toBeInTheDocument();
    const pictures = within(card).getAllByRole('img');
    expect(pictures).toHaveLength(6);
    expect(pictures[0]).toHaveAttribute('alt', 'Sample prediction 1 of 6');
    expect(pictures[5]).toHaveAttribute('alt', 'Sample prediction 6 of 6');
    expect(within(card).getByText('Frames the model did not train on, with the boxes it is at least 25% sure of.')).toBeInTheDocument();
  });

  it("shows the family's own sentence when the contract lists one, and the generic one for other families", async () => {
    const obbHelp = "Frames the model did not train on, with the rotated boxes it is at least 25% sure of. The number is the tilt of the box's long side in degrees, clockwise from horizontal (0 to 179), and the line shows that axis.";
    const generic = 'Frames the model did not train on, with the boxes it is at least 25% sure of.';
    const withHelpFor = {
      ...contract,
      documents: contract.documents?.map((doc) => (doc.id === 'sample-predictions' ? { ...doc, helpFor: [{ families: ['ultralytics.obb'], help: obbHelp }] } : doc)),
    } as TrainingContract;
    const obb = panel({ contract: withHelpFor, fixture: { ...withSamples(6), family: 'ultralytics.obb' }, mock: linksMock() });
    const obbCard = await screen.findByRole('region', { name: 'Sample predictions' });
    expect(within(obbCard).getByText(obbHelp)).toBeInTheDocument();
    expect(within(obbCard).queryByText(generic)).not.toBeInTheDocument();
    obb.unmount();
    panel({ contract: withHelpFor, fixture: { ...withSamples(6), family: 'ultralytics.detect' }, mock: linksMock() });
    const detectCard = await screen.findByRole('region', { name: 'Sample predictions' });
    expect(within(detectCard).getByText(generic)).toBeInTheDocument();
    expect(within(detectCard).queryByText(obbHelp)).not.toBeInTheDocument();
  });

  it('shows nothing for a run without the document, and nothing while the run is going', async () => {
    const mock = linksMock();
    const { unmount } = panel({ mock });
    expect(await screen.findByRole('img', { name: /^Loss\./ })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Sample predictions' })).not.toBeInTheDocument();
    expect(predictionsCalls(mock)).toHaveLength(0);
    unmount();
    // A running run with the document in its metrics shows nothing either, and asks for no links.
    const running = panel({ fixture: withSamples(6), running: true, mock });
    expect(await screen.findByRole('img', { name: /^Loss\./ })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Sample predictions' })).not.toBeInTheDocument();
    expect(predictionsCalls(mock)).toHaveLength(0);
    running.unmount();
  });

  it('asks for a new set of links when a picture fails: one per burst, never more than two', async () => {
    const mock = linksMock();
    panel({ fixture: withSamples(6), mock });
    const pictures = await screen.findAllByRole('img', { name: /Sample prediction \d of 6/ });
    expect(pictures).toHaveLength(6);
    expect(predictionsCalls(mock)).toHaveLength(1);
    // One burst of failures (all six at once) is one more call, and the pictures then use the new links.
    for (const picture of pictures) fireEvent.error(picture);
    await waitFor(() => expect(predictionsCalls(mock)).toHaveLength(2));
    await waitFor(() => expect(screen.getAllByRole('img', { name: /Sample prediction \d of 6/ })[0]).toHaveAttribute('src', 'https://img.test/set-2/1.png'));
    // A second burst asks once more; a third does not.
    fireEvent.error(screen.getAllByRole('img', { name: /Sample prediction \d of 6/ })[0]!);
    await waitFor(() => expect(predictionsCalls(mock)).toHaveLength(3));
    fireEvent.error(screen.getAllByRole('img', { name: /Sample prediction \d of 6/ })[0]!);
    await waitFor(() => expect(predictionsCalls(mock)).toHaveLength(3));
  });

  it('opens the clicked picture in a dialog with the same alt text, and closes it', async () => {
    panel({ fixture: withSamples(6), mock: linksMock() });
    const pictures = await screen.findAllByRole('img', { name: /Sample prediction \d of 6/ });
    await userEvent.click(pictures[1]!.closest('button')!);
    const dialog = await screen.findByRole('dialog', { name: 'Sample prediction 2 of 6' });
    const large = within(dialog).getByRole('img', { name: 'Sample prediction 2 of 6' });
    expect(large).toHaveAttribute('src', pictures[1]!.getAttribute('src')!);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close dialog' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});

describe('the classification results (#241)', () => {
  // The panel helper above carries no crop summary; the classification tests render the panel with the run's own.
  function clsPanel(fixture: unknown, running = false, totalEpochs = 25) {
    const metrics = parseMetrics(fixture);
    const mock = mockApi();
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
            cropSummary={metrics.cropSummary}
            running={running}
            totalEpochs={totalEpochs}
            family={metrics.family}
            samplePredictions={metrics.samplePredictions}
            runId="run-1"
          />
        </QueryClientProvider>
      </ServicesProvider>,
    );
  }

  it('shows the classify sentence under the confusion matrix of a classification run and the detection one for a detection run', () => {
    const { unmount } = clsPanel(clsCompleteFixture);
    expect(screen.getByText('For each real class, how often the model called it each class. Rows are the true class, columns what the model said, on the validation pictures.')).toBeInTheDocument();
    unmount();
    clsPanel(completeFixture);
    expect(screen.getByText(/Rows are the true class, columns what the model said; "background" holds missed objects/)).toBeInTheDocument();
  });

  it('labels the validation loss tile "Validation loss" from the contract, and the loss chart legend with it (#679)', () => {
    clsPanel(clsCompleteFixture);
    const tiles = within(screen.getByRole('list', { name: 'Scores' })).getAllByRole('listitem');
    expect(tiles.map((t) => t.querySelector('.res-tile-label')?.textContent)).toContain('Validation loss');
    const legend = screen.getAllByRole('group').find((g) => within(g).queryByRole('button', { name: 'Validation loss' }));
    expect(legend).toBeTruthy();
    expect(within(legend!).getByRole('button', { name: 'Training' })).toBeInTheDocument();
  });

  it('renders the Object pictures card with its table rows, the counts and the warning row', () => {
    clsPanel(clsCompleteFixture);
    const card = screen.getByRole('heading', { name: 'Object pictures' }).closest('section')!;
    const table = within(card).getByRole('table');
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Class', 'Training pictures', 'Validation pictures', 'Training objects', 'Validation objects']);
    expect(within(table).getAllByRole('row')).toHaveLength(4); // the header and the three classes
    expect(within(table).getAllByRole('cell').map((cell) => cell.textContent)).toEqual([
      'car', '1,180', '290', '4', '1',
      'bus', '1,500', '410', '6', '2',
      'truck', '600', '0', '1', '0',
    ]);
    expect(within(card).getByText('Cut as a square around each box with 10% padding; boxes under 16 px skipped; at most 300 pictures per object.')).toBeInTheDocument();
    // The count sits in its own <b>, so the sentence and the count are matched apart.
    expect(within(card).getByText('37')).toBeInTheDocument();
    expect(within(card).getByText(/boxes were under 16 px and skipped\./)).toBeInTheDocument();
    expect(within(card).getByText('1,460')).toBeInTheDocument();
    expect(within(card).getByText(/pictures were thinned out \(more than 300 of one object\)\./)).toBeInTheDocument();
    expect(within(card).getByText(/has no validation pictures/)).toBeInTheDocument();
  });

  it('shows the Object pictures card while the run trains, and the matrix only when it finishes', () => {
    clsPanel(clsRunningFixture, true, 50);
    expect(screen.getByRole('heading', { name: 'Object pictures' })).toBeInTheDocument();
    expect(screen.getAllByText('Appears when the run finishes')).toHaveLength(2);
    expect(screen.queryByRole('img', { name: /^Confusion matrix/ })).not.toBeInTheDocument();
  });

  it('reads the top-5 tile as Not recorded with five classes or fewer and as a score above that', () => {
    const { unmount } = clsPanel(clsCompleteFixture);
    expect(screen.getByText('Not recorded: always 100% with five classes or fewer.')).toBeInTheDocument();
    unmount();
    clsPanel(clsManyFixture);
    expect(screen.queryByText('Not recorded: always 100% with five classes or fewer.')).not.toBeInTheDocument();
    const tiles = screen.getAllByRole('list', { name: 'Scores' })[0]!;
    expect(within(tiles).getByText('0.98')).toBeInTheDocument();
  });

  it('draws no Top-5 line with five classes or fewer and says why, and draws it above that', () => {
    const { unmount } = clsPanel(clsCompleteFixture);
    expect(screen.getByText(/Top-5 is not drawn: it is always 100% with five classes or fewer\./)).toBeInTheDocument();
    expect(screen.queryByText('Top-5 accuracy', { selector: '.chart-legend *' })).not.toBeInTheDocument();
    unmount();
    clsPanel(clsManyFixture);
    expect(screen.queryByText(/Top-5 is not drawn/)).not.toBeInTheDocument();
  });

  it('renders a class name that looks like markup as text, never as HTML', () => {
    const crop = clsCompleteFixture.documents['crop-summary'] as Record<string, unknown>;
    const markup = {
      ...clsCompleteFixture,
      documents: { ...clsCompleteFixture.documents, 'crop-summary': { ...crop, classes: ['<b>x</b>'], perClass: [{ classId: 0, trainPictures: 1, valPictures: 0, trainObjects: 0, valObjects: 0 }], classesWithoutValidation: [] } },
    };
    clsPanel(markup);
    expect(screen.getByText('<b>x</b>')).toBeInTheDocument();
    // Had the name been set as HTML, an element holding the text "x" would exist instead.
    expect(screen.queryByText('x')).not.toBeInTheDocument();
  });
});

describe('the classification sample card (#241)', () => {
  function clsCardPanel(fixture: unknown) {
    const metrics = parseMetrics(fixture);
    const mock = linksMock();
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
            cropSummary={metrics.cropSummary}
            sampleClasses={metrics.sampleClasses}
            sampleClassesListed={metrics.sampleClassesListed}
            runId="run-1"
          />
        </QueryClientProvider>
      </ServicesProvider>,
    );
  }

  it('shows the captioned sample card with the sample-classes sentence for a classification run', async () => {
    const { unmount } = clsCardPanel(clsCompleteFixture);
    const card = await screen.findByRole('region', { name: 'Sample predictions' });
    expect(within(card).getByText('Object pictures the model did not train on, with its three best guesses.')).toBeInTheDocument();
    expect(card.querySelectorAll('.res-cap')).toHaveLength(6);
    unmount();
  });

  it('shows no sample card and no captions for a detection run without the document', async () => {
    const { unmount } = clsCardPanel(completeFixture);
    expect(await screen.findByRole('img', { name: /^Loss\./ })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Sample predictions' })).not.toBeInTheDocument();
    unmount();
  });
});
