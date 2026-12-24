import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Chart } from './Chart.tsx';
import { useHiddenSeries } from './ChartLegend.tsx';
import type { HeatmapChartSpec, LineChartSpec } from './spec.ts';

// The plot is a lazy chunk; load it once up front so a loaded machine does not time the first test out.
beforeAll(() => import('@/shared/charts/ChartImpl.tsx'));

const spec: LineChartSpec = {
  kind: 'line',
  title: 'Loss',
  description: 'How wrong the model still is.',
  x: { label: 'Epoch', values: [1, 2, 3] },
  y: 'auto',
  series: [
    { id: 'a', label: 'Training', colorToken: '--accent', values: [1, 0.8, 0.6] },
    { id: 'b', label: 'Validation', colorToken: '--teal', dashed: true, values: [1.1, 0.9, null] },
    { id: 'c', label: 'Never recorded', colorToken: '--teal', values: [null, null, null] },
  ],
};

function Harness({ chart = spec }: { chart?: LineChartSpec }) {
  const [hidden, toggle] = useHiddenSeries();
  return <Chart spec={chart} hidden={hidden} onToggle={toggle} />;
}

describe('the chart', () => {
  it('shows its title and sentence at once, then the plot', async () => {
    render(<Harness />);
    expect(screen.getByText('Loss')).toBeInTheDocument();
    expect(screen.getByText('How wrong the model still is.')).toBeInTheDocument();
    expect(await screen.findByRole('img', { name: /^Loss\. How wrong/ })).toHaveAttribute('tabindex', '0');
  });

  it('lists exactly the series with data in its legend', () => {
    render(<Harness />);
    const legend = screen.getByRole('group', { name: 'Loss lines' });
    expect(within(legend).getAllByRole('button').map((b) => b.textContent)).toEqual(['Training', 'Validation']);
  });

  it('hides a series when its legend button is toggled, and shows it again', async () => {
    render(<Harness />);
    const button = screen.getByRole('button', { name: 'Training' });
    expect(button).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(button);
    expect(button).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(button);
    expect(button).toHaveAttribute('aria-pressed', 'true');
  });

  it('moves through the epochs with the arrow keys and says what is under the cursor', async () => {
    render(<Harness />);
    const plot = await screen.findByRole('img', { name: /^Loss\./ });
    const live = document.querySelector('[aria-live="polite"]')!;
    plot.focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(live).toHaveTextContent('Epoch 1: Training 1, Validation 1.1');
    await userEvent.keyboard('{ArrowRight}{ArrowRight}');
    expect(live).toHaveTextContent('Epoch 3: Training 0.60');
    await userEvent.keyboard('{ArrowRight}');
    expect(live).toHaveTextContent('Epoch 3: Training 0.60'); // stays at the end
    await userEvent.keyboard('{Home}');
    expect(live).toHaveTextContent('Epoch 1:');
    await userEvent.keyboard('{End}{ArrowLeft}');
    expect(live).toHaveTextContent('Epoch 2: Training 0.80, Validation 0.90');
  });

  it('leaves a hidden series out of what is announced', async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole('button', { name: 'Validation' }));
    const plot = await screen.findByRole('img', { name: /^Loss\./ });
    plot.focus();
    await userEvent.keyboard('{Home}');
    expect(document.querySelector('[aria-live="polite"]')).toHaveTextContent('Epoch 1: Training 1');
    expect(document.querySelector('[aria-live="polite"]')).not.toHaveTextContent('Validation');
  });

  it('has a data table of the numbers for screen readers', async () => {
    render(<Harness />);
    const table = await screen.findByRole('table', { name: 'Loss' });
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Epoch', 'Training', 'Validation']);
    expect(within(table).getAllByRole('row')).toHaveLength(4);
  });

  it('draws a heatmap with row and column headers in its table and moves by cell', async () => {
    const matrix: HeatmapChartSpec = {
      kind: 'heatmap',
      title: 'Confusion matrix',
      description: 'Each row is a real class.',
      rows: ['car', 'truck'],
      columns: ['car', 'truck'],
      cells: [
        { row: 0, column: 0, value: 0.9, label: '90%' },
        { row: 0, column: 1, value: 0.1, label: '10%' },
        { row: 1, column: 0, value: 0.2, label: '20%' },
        { row: 1, column: 1, value: 0.8, label: '80%' },
      ],
    };
    render(<Chart spec={matrix} />);
    const table = await screen.findByRole('table', { name: 'Confusion matrix' });
    expect(within(table).getAllByRole('rowheader').map((h) => h.textContent)).toEqual(['car', 'truck']);
    expect(within(table).getAllByRole('row')[2]).toHaveTextContent('truck20%80%');
    (await screen.findByRole('img', { name: /^Confusion matrix/ })).focus();
    await userEvent.keyboard('{ArrowRight}{ArrowRight}{ArrowDown}');
    expect(document.querySelector('[aria-live="polite"]')).toHaveTextContent('truck, truck: 80%');
  });

  it('keeps every row and cell of a heatmap whose class names repeat', async () => {
    const matrix: HeatmapChartSpec = {
      kind: 'heatmap',
      title: 'Confusion matrix',
      description: 'Each row is a real class.',
      rows: ['car', 'car'],
      columns: ['car', 'car'],
      cells: [
        { row: 0, column: 0, value: 0.9, label: '90%' },
        { row: 0, column: 1, value: 0.1, label: '10%' },
        { row: 1, column: 0, value: 0.2, label: '20%' },
        { row: 1, column: 1, value: 0.8, label: '80%' },
      ],
    };
    render(<Chart spec={matrix} />);
    const table = await screen.findByRole('table', { name: 'Confusion matrix' });
    expect(within(table).getAllByRole('rowheader').map((h) => h.textContent)).toEqual(['car', 'car']);
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    expect(within(table).getAllByRole('row')[1]).toHaveTextContent('car90%10%');
    expect(within(table).getAllByRole('row')[2]).toHaveTextContent('car20%80%');
  });

  it('follows <html data-theme> by drawing again with the new colours', async () => {
    document.documentElement.style.setProperty('--accent', '#111111');
    render(<Harness />);
    const plot = await screen.findByRole('img', { name: /^Loss\./ });
    await waitFor(() => expect(plot.innerHTML.toLowerCase()).toContain('#111111'));
    document.documentElement.style.setProperty('--accent', '#eeeeee');
    document.documentElement.dataset.theme = 'dark';
    await waitFor(() => expect(plot.innerHTML.toLowerCase()).toContain('#eeeeee'));
    expect(plot.innerHTML.toLowerCase()).not.toContain('#111111');
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.style.removeProperty('--accent');
  });

  it('leaves a gap in the table and the announcement where a series has no number', async () => {
    const gap: LineChartSpec = { ...spec, series: [{ id: 'a', label: 'Training', colorToken: '--accent', values: [1, null, 0.6] }, spec.series[1]!] };
    render(<Harness chart={gap} />);
    const table = await screen.findByRole('table', { name: 'Loss' });
    expect(within(table).getAllByRole('row')[2]).toHaveTextContent(/^2\s*0\.90$/);
    (await screen.findByRole('img', { name: /^Loss\./ })).focus();
    await userEvent.keyboard('{ArrowRight}{ArrowRight}');
    const live = document.querySelector('[aria-live="polite"]')!;
    expect(live).toHaveTextContent('Epoch 2: Validation 0.90');
    expect(live).not.toHaveTextContent('Training');
  });

  describe('its size', () => {
    afterEach(() => vi.unstubAllGlobals());

    function stubBox(box: { width: number; height: number }) {
      let fire: () => void = () => {};
      vi.stubGlobal(
        'ResizeObserver',
        class {
          constructor(cb: () => void) {
            fire = cb;
          }
          observe() {}
          disconnect() {}
        },
      );
      const proto = HTMLElement.prototype;
      const width = vi.spyOn(proto, 'clientWidth', 'get').mockImplementation(() => box.width);
      const height = vi.spyOn(proto, 'clientHeight', 'get').mockImplementation(() => box.height);
      return { fire: () => fire(), restore: () => { width.mockRestore(); height.mockRestore(); } };
    }

    it('follows the box of its host when the box changes, as on a zoom or a window resize', async () => {
      const box = { width: 800, height: 220 };
      const stub = stubBox(box);
      try {
        render(<Harness />);
        const plot = await screen.findByRole('img', { name: /^Loss\./ });
        await waitFor(() => expect(plot.querySelector('svg')).toHaveAttribute('width', '800'));
        box.width = 500;
        stub.fire();
        await waitFor(() => expect(plot.querySelector('svg')).toHaveAttribute('width', '500'));
        box.width = 1100;
        stub.fire();
        await waitFor(() => expect(plot.querySelector('svg')).toHaveAttribute('width', '1100'));
      } finally {
        stub.restore();
      }
    });

    it('falls back to 600 wide where the host cannot be measured', async () => {
      render(<Harness />);
      const plot = await screen.findByRole('img', { name: /^Loss\./ });
      await waitFor(() => expect(plot.querySelector('svg')).toHaveAttribute('width', '600'));
    });
  });
});
