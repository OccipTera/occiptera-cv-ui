import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as EChartsCore from 'echarts/core';
import { Chart } from './Chart.tsx';
import { useHiddenSeries } from './ChartLegend.tsx';
import type { LineChartSpec } from './spec.ts';

const actions: { type: string; seriesIndex?: number; dataIndex?: number }[] = [];
const setOptions: unknown[] = [];

vi.mock('echarts/core', async (importOriginal) => {
  const real = await importOriginal<typeof EChartsCore>();
  return {
    ...real,
    init: (...args: Parameters<typeof real.init>) => {
      const instance = real.init(...args);
      const dispatch = instance.dispatchAction.bind(instance);
      const set = instance.setOption.bind(instance);
      instance.dispatchAction = ((a: (typeof actions)[number]) => {
        actions.push(a);
        dispatch(a);
      }) as typeof instance.dispatchAction;
      instance.setOption = ((o: unknown, ...rest: unknown[]) => {
        setOptions.push(o);
        (set as (...a: unknown[]) => void)(o, ...rest);
      }) as typeof instance.setOption;
      return instance;
    },
  };
});

beforeAll(() => import('@/shared/charts/ChartImpl.tsx'));
beforeEach(() => {
  actions.length = 0;
  setOptions.length = 0;
});

const spec: LineChartSpec = {
  kind: 'line',
  title: 'Loss',
  description: 'How wrong the model still is.',
  x: { label: 'Epoch', values: [1, 2, 3] },
  y: 'auto',
  series: [
    { id: 'a', label: 'Training', colorToken: '--accent', values: [1, 0.8, 0.6] },
    { id: 'b', label: 'Validation', colorToken: '--teal', values: [1.1, 0.9, 0.7] },
  ],
};

function Harness() {
  const [hidden, toggle] = useHiddenSeries();
  return <Chart spec={{ ...spec }} hidden={hidden} onToggle={toggle} />;
}

describe('the chart tooltip', () => {
  it('points at the first shown series, counted among the shown ones', async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole('button', { name: 'Training' }));
    (await screen.findByRole('img', { name: /^Loss\./ })).focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(actions.filter((a) => a.type === 'showTip')).toEqual([{ type: 'showTip', seriesIndex: 0, dataIndex: 0 }]);
  });

  it('shows no tooltip when every series is hidden', async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole('button', { name: 'Training' }));
    await userEvent.click(screen.getByRole('button', { name: 'Validation' }));
    (await screen.findByRole('img', { name: /^Loss\./ })).focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(actions.filter((a) => a.type === 'showTip')).toEqual([]);
  });

  it('does not draw again when a parent renders the same data', async () => {
    const { rerender } = render(<Harness />);
    await screen.findByRole('img', { name: /^Loss\./ });
    const before = setOptions.length;
    rerender(<Harness />);
    rerender(<Harness />);
    expect(setOptions.length).toBe(before);
  });
});
