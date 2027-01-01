import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, it } from 'vitest';
import { createQueryClient } from '@/app/queryClient.ts';
import { createApi } from '@/shared/api/client.ts';
import { isApiError } from '@/shared/api/problem.ts';
import type { TrainingContract } from '@/features/train/contract.ts';
import contractFixture from '@/test/fixtures/training-contract.json';
import comparisonFixture from '@/test/fixtures/training-comparison.json';
import { json, mockApi } from '@/test/mockApi.ts';
import { API_BASE } from '@/test/renderApp.tsx';
import { ComparisonResult } from './ComparisonResult.tsx';
import { comparisonOptions, type Comparison } from './queries.ts';

// The plot is a lazy chunk; load it once up front so a loaded machine does not time the first test out.
beforeAll(() => import('@/shared/charts/ChartImpl.tsx'));

const contract = contractFixture as unknown as TrainingContract;
const HOSTILE = '<img src=x onerror=alert(1)>';
const NAMES = { yolov8n: 'YOLOv8n' };

/** The fixture's comparison, with the runs the test overrides (each override merged over the run at its place). */
function comparison(over: { runs?: Array<Record<string, unknown>> } = {}): Comparison {
  const base = comparisonFixture as unknown as { runs: Array<Record<string, unknown>> };
  const runs = base.runs.map((run, index) => ({ ...run, ...(over.runs?.[index] ?? {}) }));
  return { ...(comparisonFixture as unknown as Comparison), runs: runs as Comparison['runs'] };
}

/** The body row of a table whose first cell reads `label`. */
function row(table: HTMLElement, label: string): HTMLElement {
  const found = within(table)
    .getAllByRole('row')
    .find((candidate) => within(candidate).queryAllByRole('rowheader')[0]?.textContent === label);
  expect(found, `no row labelled ${label}`).toBeDefined();
  return found!;
}

describe('the comparison result view', () => {
  it('explains "(changed)" under the settings table only when a run changed its preset', () => {
    const changed = render(<ComparisonResult comparison={comparison({ runs: [{ settings: { preset: 'balanced', presetChanged: true } }] })} contract={contract} modelNames={NAMES} />);
    expect(screen.getByText(/^\(changed\): the run started from this preset/)).toBeInTheDocument();
    changed.unmount();
    render(<ComparisonResult comparison={comparison({ runs: [{ settings: { preset: 'balanced', presetChanged: false } }, { settings: { preset: 'balanced', presetChanged: false } }, { settings: { preset: 'balanced', presetChanged: false } }] })} contract={contract} modelNames={NAMES} />);
    expect(screen.queryByText(/^\(changed\): the run started/)).not.toBeInTheDocument();
  });

  it('marks the best score cell with the word Best for screen readers, and ranks the losses when the base models match', () => {
    const { container } = render(<ComparisonResult comparison={comparison()} contract={contract} modelNames={NAMES} />);
    const table = screen.getByRole('table', { name: 'Scores' });
    // mAP50-95: run B is better (0.498 against 0.450), so only its cell is the best.
    const mapCells = within(row(table, 'mAP50-95')).getAllByRole('cell');
    expect(mapCells[0]).toHaveTextContent('0.450');
    expect(mapCells[0]!.querySelector('.cmp-best')).toBeNull();
    expect(mapCells[1]!.querySelector('.cmp-best')).not.toBeNull();
    expect(within(mapCells[1]!).getByText('Best')).toBeInTheDocument();
    // The losses are ranked because both runs share the base model: the lower one (run A) is the best.
    const lossCells = within(row(table, 'Box position loss')).getAllByRole('cell');
    expect(lossCells[0]).toHaveTextContent('0.500');
    expect(lossCells[0]!.querySelector('.cmp-best')).not.toBeNull();
    expect(lossCells[1]!.querySelector('.cmp-best')).toBeNull();
    const group = table.querySelector('tr.cmp-group');
    expect(group).not.toBeNull();
    expect(group!.textContent).toBe('Validation losses');
    expect(container.querySelector('img[onerror]')).toBeNull();
  });

  it('names the runs whose family lacks the metric as not comparable, in the table and under the chart', () => {
    render(<ComparisonResult comparison={comparison({ runs: [{ family: 'ultralytics.detect' }, { family: 'ultralytics.classify' }] })} contract={contract} modelNames={NAMES} />);
    const table = screen.getByRole('table', { name: 'Scores' });
    // mAP50-95 is a detection metric: the classification run reads "Not comparable" beside it.
    expect(within(row(table, 'mAP50-95')).getAllByRole('cell')[1]).toHaveTextContent('Not comparable');
    // The classification metric shows the other way round.
    const top1 = within(table).getAllByRole('row').find((candidate) => within(candidate).queryAllByRole('rowheader')[0]?.textContent === 'Top-1 accuracy');
    expect(top1).toBeDefined();
    expect(within(top1!).getAllByRole('cell')[0]).toHaveTextContent('Not comparable');
    // Under the Accuracy (mAP) chart the run whose family lacks the metric is named, never drawn.
    const card = screen.getByRole('region', { name: 'Accuracy (mAP)' });
    expect(within(card).getByText('Not comparable: B (YOLOv8n).')).toBeInTheDocument();
  });

  it('shows the loss-scales note when the compared base models differ', () => {
    render(<ComparisonResult comparison={comparison({ runs: [{ modelId: 'yolov8n' }, { modelId: 'other-model' }] })} contract={contract} modelNames={NAMES} />);
    const table = screen.getByRole('table', { name: 'Scores' });
    const group = table.querySelector('tr.cmp-group');
    expect(group!.textContent).toContain('Not ranked: loss scales differ between base models.');
    expect(within(row(table, 'Box position loss')).getAllByRole('cell').map((cell) => cell.querySelector('.cmp-best'))).toEqual([null, null]);
    expect(screen.getByRole('region', { name: 'Loss' }).textContent).toContain("Loss scales differ between base models: read each line's shape, not its height.");
  });

  it('hides the equal settings rows behind the switch, and says so when nothing differs', async () => {
    const { rerender } = render(<ComparisonResult comparison={comparison({ runs: [{}, { settings: { family: 'ultralytics.detect', task: 'detect', parameters: { epochs: 100 } } }] })} contract={contract} modelNames={NAMES} />);
    const table = screen.getByRole('table', { name: 'Settings' });
    expect(within(table).getAllByRole('row')).toHaveLength(1 + 3 + 6);
    await userEvent.click(screen.getByRole('switch', { name: 'Only differences' }));
    // Only the differing row stays: its heading carries the hidden word "differs".
    const shown = within(screen.getByRole('table', { name: 'Settings' })).getAllByRole('row');
    expect(shown).toHaveLength(2);
    expect(shown[1]!.classList.contains('cmp-differs')).toBe(true);
    expect(shown[1]!.textContent).toContain('Epochs');
    expect(shown[1]!.querySelector('.visually-hidden')!.textContent).toBe(' (differs)');
    // With every setting equal the switch leaves the sentence instead of a table.
    rerender(<ComparisonResult comparison={comparison()} contract={contract} modelNames={NAMES} />);
    expect(screen.queryByRole('table', { name: 'Settings' })).toBeNull();
    expect(screen.getByText('These runs used the same settings.')).toBeInTheDocument();
  });

  it('switches a run off in one chart only', async () => {
    render(<ComparisonResult comparison={comparison()} contract={contract} modelNames={NAMES} />);
    const loss = screen.getByRole('region', { name: 'Loss' });
    const accuracy = screen.getByRole('region', { name: 'Accuracy (mAP)' });
    // The Accuracy card's first metric (mAP50) has no numbers in the fixture: choose mAP50-95 to get its legend.
    await userEvent.click(within(accuracy).getByRole('radio', { name: 'mAP50-95' }));
    await userEvent.click(within(loss).getByRole('button', { name: 'B YOLOv8n' }));
    expect(within(loss).getByRole('button', { name: 'B YOLOv8n' })).toHaveAttribute('aria-pressed', 'false');
    expect(within(accuracy).getByRole('button', { name: 'B YOLOv8n' })).toHaveAttribute('aria-pressed', 'true');
    // The hidden run is out of the Loss chart's announcement but still in the other chart's.
    within(loss).getByRole('img', { name: /^Loss\./ }).focus();
    await userEvent.keyboard('{Home}');
    expect(loss.querySelector('[aria-live="polite"]')!.textContent).toContain('A YOLOv8n');
    expect(loss.querySelector('[aria-live="polite"]')!.textContent).not.toContain('B YOLOv8n');
    within(accuracy).getByRole('img', { name: /^Accuracy \(mAP\)\./ }).focus();
    await userEvent.keyboard('{Home}');
    expect(accuracy.querySelector('[aria-live="polite"]')!.textContent).toContain('B YOLOv8n');
  });

  it('says latest epoch for a run with no best epoch, and the best epoch of its total for the others', () => {
    render(<ComparisonResult comparison={comparison({ runs: [{}, { bestEpoch: null }] })} contract={contract} modelNames={NAMES} />);
    const heads = within(screen.getByRole('table', { name: 'Scores' })).getAllByRole('columnheader');
    expect(heads[1]!.textContent).toContain('best epoch 20 of 20');
    expect(heads[2]!.textContent).toContain('latest epoch');
    expect(heads[1]!.textContent).toMatch(/Finished 19 Nov, \d\d:\d\d/);
  });

  it('renders a hostile model name as text, never as markup', () => {
    const { container } = render(<ComparisonResult comparison={comparison()} contract={contract} modelNames={{ yolov8n: HOSTILE }} />);
    expect(screen.getByRole('table', { name: 'Scores' }).textContent).toContain(HOSTILE);
    expect(container.querySelector('img[onerror]')).toBeNull();
  });
});

describe('the comparison query', () => {
  it('asks the route for the repeated run query and parses the answer', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/datasets/:id/versions/:vid/training-comparison', (request) => {
      expect(new URL(request.url).search).toBe('?run=train-a&run=train-b');
      return comparisonFixture;
    });
    const api = createApi({ baseUrl: API_BASE, fetch: mock.fetch as typeof fetch });
    const data = await createQueryClient().fetchQuery(comparisonOptions(api, 'ds_1', 'dsv_1', ['train-a', 'train-b']));
    expect(data.runs.map((run) => run.runId)).toEqual(['train-a', 'train-b']);
    expect(data.runs[0]!.bestEpoch).toBe(20);
  });

  it('keeps the API sentence when the route refuses the comparison', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/datasets/:id/versions/:vid/training-comparison', () => json({ code: 'http.409', detail: 'Runs can only be compared on the same dataset version.' }, 409));
    const api = createApi({ baseUrl: API_BASE, fetch: mock.fetch as typeof fetch });
    const error = await createQueryClient().fetchQuery(comparisonOptions(api, 'ds_1', 'dsv_1', ['train-a', 'train-b'])).catch((caught: unknown) => caught);
    expect(isApiError(error) && error.message).toBe('Runs can only be compared on the same dataset version.');
  });
});