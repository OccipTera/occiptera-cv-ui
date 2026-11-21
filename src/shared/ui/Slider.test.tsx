import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Slider } from './Slider.tsx';

describe('Slider', () => {
  it('is a slider named by its label and reports its value', () => {
    render(<Slider value={10} onChange={vi.fn()} min={0} max={100} aria-label="Frame" />);
    const slider = screen.getByRole('slider', { name: 'Frame' });
    expect(slider).toHaveAttribute('aria-valuenow', '10');
    expect(slider).toHaveAttribute('aria-valuemin', '0');
    expect(slider).toHaveAttribute('aria-valuemax', '100');
  });

  it('increases by one step with ArrowRight and calls onChange', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Slider value={10} onChange={onChange} min={0} max={100} aria-label="Frame" />);
    await user.tab();
    await user.keyboard('{ArrowRight}');
    expect(onChange).toHaveBeenCalledWith(11);
  });

  it('decreases by one step with ArrowLeft and calls onChange', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Slider value={10} onChange={onChange} min={0} max={100} aria-label="Frame" />);
    await user.tab();
    await user.keyboard('{ArrowLeft}');
    expect(onChange).toHaveBeenCalledWith(9);
  });

  it('moves by the step, not by one, when the step is larger', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Slider value={10} onChange={onChange} min={0} max={100} step={5} aria-label="Frame" />);
    await user.tab();
    await user.keyboard('{ArrowRight}');
    expect(onChange).toHaveBeenCalledWith(15);
  });

  it('does not go past the maximum', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Slider value={99} onChange={onChange} min={0} max={100} aria-label="Frame" />);
    await user.tab();
    await user.keyboard('{ArrowRight}{ArrowRight}');
    expect(onChange).toHaveBeenLastCalledWith(100);
    expect(onChange).not.toHaveBeenCalledWith(101);
  });

  it('does not go below the minimum', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Slider value={1} onChange={onChange} min={0} max={100} aria-label="Frame" />);
    await user.tab();
    await user.keyboard('{ArrowLeft}{ArrowLeft}');
    expect(onChange).toHaveBeenLastCalledWith(0);
    expect(onChange).not.toHaveBeenCalledWith(-1);
  });
});
