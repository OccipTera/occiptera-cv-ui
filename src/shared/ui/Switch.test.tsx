import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Switch } from './Switch.tsx';

describe('Switch', () => {
  it('is a switch named by its label and reports its state', () => {
    render(<Switch checked={false} onChange={vi.fn()} aria-label="Show masks" />);
    const sw = screen.getByRole('switch', { name: 'Show masks' });
    expect(sw).toHaveAttribute('aria-checked', 'false');
  });

  it('toggles on with a click and calls onChange with the new value', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Switch checked={false} onChange={onChange} aria-label="Show masks" />);
    await user.click(screen.getByRole('switch', { name: 'Show masks' }));
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('toggles off with a click and calls onChange with the new value', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Switch checked onChange={onChange} aria-label="Show masks" />);
    await user.click(screen.getByRole('switch', { name: 'Show masks' }));
    expect(onChange).toHaveBeenCalledWith(false);
  });

  it('toggles with Space', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Switch checked={false} onChange={onChange} aria-label="Show masks" />);
    await user.tab();
    await user.keyboard(' ');
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('does not call onChange when disabled', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Switch checked={false} disabled onChange={onChange} aria-label="Show masks" />);
    await user.click(screen.getByRole('switch', { name: 'Show masks' }));
    expect(onChange).not.toHaveBeenCalled();
  });
});
