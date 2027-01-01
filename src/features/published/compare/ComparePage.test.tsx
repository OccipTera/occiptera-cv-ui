import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, it } from 'vitest';
import contractFixture from '@/test/fixtures/training-contract.json';
import comparisonFixture from '@/test/fixtures/training-comparison.json';
import modelsFixture from '@/test/fixtures/training-models.json';
import { json, mockApi } from '@/test/mockApi.ts';
import { renderApp } from '@/test/renderApp.tsx';

// The charts are a lazy chunk; load it once up front so a loaded machine does not time the first test out.
beforeAll(() => import('@/shared/charts/ChartImpl.tsx'));

const version = {
  versionId: 'dsv_3', jobId: '1001', datasetId: 'ds_1', number: 3, name: 'v3', notes: '', createdAt: '2026-11-18T10:00:00+00:00',
  state: 'ready', error: null, frameCount: 3200, classCounts: { '0': 50 }, split: { train: 2560, val: 640 },
};

/** One finished training output of the version, as the outputs route serves it. */
function output(runId: string, over: Record<string, unknown> = {}) {
  return {
    outputId: runId, tool: 'train', kind: 'training', jobId: '1001', versionId: 'dsv_3',
    settings: { modelId: 'yolo26s', task: 'detect', preset: 'balanced', parameters: { epochs: 50, imageSize: 640 } },
    state: 'COMPLETED', percent: 100, createdAt: '2026-12-10T10:00:00+00:00', endedAt: '2026-12-10T11:00:00+00:00', error: null, result: null,
    ...over,
  };
}

interface Opts {
  outputs?: unknown[];
  models?: unknown[];
  library?: unknown[];
  comparison?: () => unknown;
}

function server(opts: Opts = {}) {
  const mock = mockApi();
  mock.on('GET', '/api/v1/me/notifications', () => ({ items: [], unreadCount: 0, nextCursor: null }));
  mock.on('GET', '/api/v1/catalog/training-contract', () => contractFixture);
  mock.on('GET', '/api/v1/catalog/training-models', () => opts.models ?? modelsFixture);
  mock.on('GET', '/api/v1/models', () => opts.library ?? []);
  mock.on('GET', '/api/v1/datasets/:id', () => ({ datasetId: 'ds_1', name: 'Parking lot cams', sourceJobIds: ['1001'], jobDeleted: false }));
  mock.on('GET', '/api/v1/datasets/:id/versions/:vid', () => version);
  mock.on('GET', '/api/v1/datasets/:id/versions/:vid/outputs', () => ({ items: opts.outputs ?? [] }));
  mock.on('GET', '/api/v1/datasets/:id/versions/:vid/training-comparison', () => (opts.comparison ? opts.comparison() : comparisonFixture));
  return mock;
}

const open = (search = '') => `/datasets/ds_1/dsv_3/experiment${search}`;

const tick = async (name: RegExp) => userEvent.click(screen.getByRole('checkbox', { name }));

describe('the Compare runs page: choosing runs', () => {
  it('says two finished runs are needed and points to Train when fewer are finished', async () => {
    await renderApp(open(), server({ outputs: [output('train-a'), output('train-b', { state: 'RUNNING' }), output('train-c', { state: 'FAILED' })] }));
    expect(await screen.findByText('Two finished runs are needed')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Train a model' })).toHaveAttribute('href', '/datasets/ds_1/dsv_3/train');
  });

  it('lists the finished runs oldest first with a named checkbox each, and announces the count', async () => {
    await renderApp(open(), server({ outputs: [output('train-new', { endedAt: '2026-12-20T11:00:00+00:00' }), output('train-old', { endedAt: '2026-12-01T11:00:00+00:00' }), output('train-mid', { endedAt: '2026-12-10T11:00:00+00:00' })] }));
    const boxes = await screen.findAllByRole('checkbox');
    expect(boxes).toHaveLength(3);
    // The time is the machine's local one, so only the day is pinned here.
    expect(boxes.map((box) => box.getAttribute('aria-label'))).toEqual([
      expect.stringMatching(/^Choose yolo26s finished 1 Dec, \d\d:\d\d$/),
      expect.stringMatching(/^Choose yolo26s finished 10 Dec, \d\d:\d\d$/),
      expect.stringMatching(/^Choose yolo26s finished 20 Dec, \d\d:\d\d$/),
    ]);
    expect(screen.getByText('0 runs chosen')).toBeInTheDocument();
    await tick(/Choose yolo26s finished 1 Dec/);
    expect(screen.getByText('1 run chosen')).toBeInTheDocument();
    await tick(/Choose yolo26s finished 20 Dec/);
    expect(screen.getByText('2 runs chosen')).toBeInTheDocument();
  });

  it('names the button for one run in the singular', async () => {
    await renderApp(open('?pick=train-a'), server({ outputs: [output('train-a'), output('train-b')] }));
    expect(await screen.findByRole('button', { name: 'Compare 1 run' })).toBeDisabled();
  });

  it('shows each run\'s score from the Models list, marks the best, and reads no score as a dash', async () => {
    const outputs = [output('train-a'), output('train-b', { result: { modelRunId: 'lib-b' } }), output('train-c')];
    const library = [{ runId: 'train-a', finalMetrics: { map50: 0.5 } }, { runId: 'lib-b', finalMetrics: { map50: 0.8 } }];
    await renderApp(open(), server({ outputs, library }));
    const rows = (await screen.findAllByRole('row')).slice(1);
    expect(rows[0]).toHaveTextContent('0.50');
    expect(rows[0]).not.toHaveTextContent('Best');
    expect(rows[1]).toHaveTextContent('0.80');
    expect(rows[1]).toHaveTextContent('Best');
    expect(rows[2]).toHaveTextContent('–');
  });

  it('ticks and unticks a run when its row is clicked, and leaves a disabled row alone', async () => {
    const outputs = [output('train-a'), output('train-b', { settings: { modelId: 'yolo26s', task: 'classify' } })];
    await renderApp(open(), server({ outputs }));
    const rows = (await screen.findAllByRole('row')).slice(1);
    const [first, second] = [rows[0]!, rows[1]!];
    await userEvent.click(within(first).getByText('yolo26s'));
    expect(within(first).getByRole('checkbox')).toBeChecked();
    expect(second).toHaveTextContent('Different task');
    await userEvent.click(within(second).getByText('yolo26s'));
    expect(within(second).getByRole('checkbox')).not.toBeChecked();
    await userEvent.click(within(first).getByRole('checkbox'));
    expect(within(first).getByRole('checkbox')).not.toBeChecked();
    await userEvent.click(within(first).getByText('yolo26s'));
    await userEvent.click(within(first).getByText('yolo26s'));
    expect(within(first).getByRole('checkbox')).not.toBeChecked();
  });

  it('toggles once when the larger hit area around the box is clicked', async () => {
    const { container } = await renderApp(open(), server({ outputs: [output('train-a'), output('train-b')] }));
    await screen.findAllByRole('checkbox');
    const hit = container.querySelector('label.cmp-hit') as HTMLElement;
    await userEvent.click(hit);
    expect(within(hit).getByRole('checkbox')).toBeChecked();
    await userEvent.click(hit);
    expect(within(hit).getByRole('checkbox')).not.toBeChecked();
  });

  it('enables Compare with two ticks and puts the runs, oldest first, in the address', async () => {
    const mock = server({ outputs: [output('train-new', { endedAt: '2026-12-20T11:00:00+00:00' }), output('train-old', { endedAt: '2026-12-01T11:00:00+00:00' }), output('train-mid', { endedAt: '2026-12-10T11:00:00+00:00' })] });
    const { router } = await renderApp(open(), mock);
    const compare = await screen.findByRole('button', { name: 'Compare 0 runs' });
    expect(compare).toBeDisabled();
    await tick(/Choose yolo26s finished 20 Dec/);
    await tick(/Choose yolo26s finished 1 Dec/);
    expect(screen.getByRole('button', { name: 'Compare 2 runs' })).toBeEnabled();
    await userEvent.click(screen.getByRole('button', { name: 'Compare 2 runs' }));
    await waitFor(() => expect(router.state.location.search).toEqual({ runs: 'train-old,train-new' }));
    // The comparison was fetched for exactly those ids, and the page shows it.
    expect(mock.callsTo('/api/v1/datasets/ds_1/versions/dsv_3/training-comparison')).toHaveLength(1);
    expect(await screen.findByRole('region', { name: 'Scores' })).toBeInTheDocument();
  });

  it('disables the sixth run with its reason after five ticks', async () => {
    await renderApp(open(), server({ outputs: Array.from({ length: 6 }, (_, i) => output(`train-${i}`, { endedAt: `2026-12-${String(i + 1).padStart(2, '0')}T11:00:00+00:00` })) }));
    const first = await screen.findAllByRole('checkbox');
    for (let i = 0; i < 5; i += 1) await userEvent.click(first[i]!);
    const boxes = screen.getAllByRole('checkbox');
    expect(boxes[5]).toBeDisabled();
    expect(boxes[5]!.closest('tr')).toHaveTextContent('Five runs at most');
    expect(screen.getByRole('button', { name: 'Compare 5 runs' })).toBeEnabled();
  });

  it('keeps the five ticked rows enabled at five ticks, so one can be unticked to make room for the sixth', async () => {
    await renderApp(open(), server({ outputs: Array.from({ length: 6 }, (_, i) => output(`train-${i}`, { endedAt: `2026-12-${String(i + 1).padStart(2, '0')}T11:00:00+00:00` })) }));
    const first = await screen.findAllByRole('checkbox');
    for (let i = 0; i < 5; i += 1) await userEvent.click(first[i]!);
    // The sixth is full and says why; the five ticked rows are enabled and carry no reason.
    expect(screen.getAllByRole('checkbox')[5]).toBeDisabled();
    expect(screen.getAllByRole('checkbox')[5]!.closest('tr')).toHaveTextContent('Five runs at most');
    for (let i = 0; i < 5; i += 1) {
      expect(screen.getAllByRole('checkbox')[i]).toBeEnabled();
      expect(screen.getAllByRole('checkbox')[i]!.closest('tr')).not.toHaveTextContent('Five runs at most');
    }
    expect(screen.getByRole('button', { name: 'Compare 5 runs' })).toBeEnabled();
    // Untick one of the five: the count drops to four and the sixth row becomes enabled.
    await userEvent.click(screen.getAllByRole('checkbox')[0]!);
    expect(screen.getByRole('button', { name: 'Compare 4 runs' })).toBeEnabled();
    expect(screen.getAllByRole('checkbox')[5]).toBeEnabled();
  });

  it('disables the runs of another task with the reason after the first tick', async () => {
    await renderApp(open(), server({ outputs: [output('train-a'), output('train-b', { settings: { modelId: 'yolo26s-cls', task: 'classify', preset: 'balanced' } })] }));
    await screen.findAllByRole('checkbox');
    expect(screen.getByRole('button', { name: 'Compare 0 runs' })).toBeDisabled();
    await tick(/Choose yolo26s finished/);
    const boxes = screen.getAllByRole('checkbox');
    expect(boxes[1]).toBeDisabled();
    expect(boxes[1]!.closest('tr')).toHaveTextContent('Different task: Image classification');
  });

  it('hides the runs of a tier the account lacks', async () => {
    const models = [
      { id: 'yolo26s', name: 'yolo26s', family: 'ultralytics.detect', tier: 'free' },
      { id: 'licensed-one', name: 'licensed-one', family: 'ultralytics.detect', tier: 'licensed' },
    ];
    await renderApp(open(), server({ models, outputs: [output('train-a'), output('train-b', { settings: { modelId: 'licensed-one', task: 'detect', preset: 'balanced' } }), output('train-c')] }));
    const boxes = await screen.findAllByRole('checkbox');
    expect(boxes).toHaveLength(2);
    for (const box of boxes) expect(box).toHaveAttribute('aria-label', expect.stringMatching(/^Choose yolo26s finished 10 Dec, \d\d:\d\d$/));
  });

  it('shows the picker and never calls the comparison route when the runs address is not 2 to 5 safe ids', async () => {
    const mock = server({ outputs: [output('train-a'), output('train-b')] });
    await renderApp(open('?runs=train-a'), mock);
    expect(await screen.findAllByRole('checkbox')).toHaveLength(2);
    await renderApp(open('?runs=train-a,%3Cscript%3E'), mock);
    expect(await screen.findAllByRole('checkbox')).toHaveLength(2);
    expect(mock.callsTo('/api/v1/datasets/ds_1/versions/dsv_3/training-comparison')).toHaveLength(0);
  });
});

describe('the Compare runs page: the comparison', () => {
  it('fetches the comparison of the address and shows it', async () => {
    const mock = server({ outputs: [output('train-a'), output('train-b')] });
    await renderApp(open('?runs=train-a,train-b'), mock);
    expect(await screen.findByRole('region', { name: 'Scores' })).toBeInTheDocument();
    expect(mock.callsTo('/api/v1/datasets/ds_1/versions/dsv_3/training-comparison')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Change runs' })).toBeInTheDocument();
  });

  it('shows the API sentence when the comparison is refused, and Choose runs returns to the picker with the same ticks', async () => {
    const mock = server({ outputs: [output('train-a'), output('train-b')], comparison: () => json({ code: 'http.409', detail: 'Runs can only be compared on the same dataset version.' }, 409) });
    const { router } = await renderApp(open('?runs=train-a,train-b'), mock);
    expect((await screen.findByText('Runs can only be compared on the same dataset version.')).closest('[role="alert"]')).not.toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Choose runs' }));
    await waitFor(() => expect(router.state.location.search).toEqual({ pick: 'train-a,train-b' }));
    const boxes = await screen.findAllByRole('checkbox');
    expect(boxes).toHaveLength(2);
    for (const box of boxes) expect(box).toBeChecked();
  });

  it('Change runs returns to the picker with the compared runs ticked', async () => {
    const mock = server({ outputs: [output('train-a'), output('train-b')] });
    const { router } = await renderApp(open('?runs=train-a,train-b'), mock);
    await screen.findByRole('region', { name: 'Scores' });
    await userEvent.click(screen.getByRole('button', { name: 'Change runs' }));
    await waitFor(() => expect(router.state.location.search).toEqual({ pick: 'train-a,train-b' }));
    const boxes = await screen.findAllByRole('checkbox');
    expect(boxes).toHaveLength(2);
    for (const box of boxes) expect(box).toBeChecked();
    expect(screen.getByRole('button', { name: 'Compare 2 runs' })).toBeEnabled();
  });

  it('ticks the runs the pick address names when the page is opened on it', async () => {
    await renderApp(open('?pick=train-a,train-b'), server({ outputs: [output('train-a'), output('train-b'), output('train-c')] }));
    const boxes = await screen.findAllByRole('checkbox');
    expect(boxes).toHaveLength(3);
    expect(boxes[0]).toBeChecked();
    expect(boxes[1]).toBeChecked();
    expect(boxes[2]).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Compare 2 runs' })).toBeEnabled();
  });

  it('ticks only the pick ids the table shows', async () => {
    await renderApp(open('?pick=train-a,gone-id,train-b'), server({ outputs: [output('train-a'), output('train-b'), output('train-c')] }));
    const boxes = await screen.findAllByRole('checkbox');
    expect(boxes).toHaveLength(3);
    expect(boxes[0]).toBeChecked();
    expect(boxes[1]).toBeChecked();
    expect(boxes[2]).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Compare 2 runs' })).toBeEnabled();
  });

  it('ticks at most five runs the pick address names', async () => {
    await renderApp(open('?pick=train-0,train-1,train-2,train-3,train-4,train-5'), server({ outputs: Array.from({ length: 6 }, (_, i) => output(`train-${i}`, { endedAt: `2026-12-${String(i + 1).padStart(2, '0')}T11:00:00+00:00` })) }));
    const boxes = await screen.findAllByRole('checkbox');
    expect(boxes).toHaveLength(6);
    for (let i = 0; i < 5; i += 1) expect(boxes[i]).toBeChecked();
    expect(boxes[5]).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Compare 5 runs' })).toBeEnabled();
  });

  it('ticks only the first ticked run\'s task when the pick names another task', async () => {
    await renderApp(open('?pick=train-b,train-a,train-c'), server({ outputs: [output('train-a'), output('train-b', { settings: { modelId: 'yolo26s-cls', task: 'classify', preset: 'balanced' } }), output('train-c')] }));
    const boxes = await screen.findAllByRole('checkbox');
    expect(boxes).toHaveLength(3);
    expect(boxes[0]).toBeChecked();
    expect(boxes[1]).not.toBeChecked();
    expect(boxes[2]).toBeChecked();
    expect(screen.getByRole('button', { name: 'Compare 2 runs' })).toBeEnabled();
  });
});