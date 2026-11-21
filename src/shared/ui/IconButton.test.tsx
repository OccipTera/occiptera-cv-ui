import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Undo2 } from 'lucide-react';
import { IconButton } from './IconButton.tsx';
import { TooltipProvider } from './Tooltip.tsx';

function withTooltip(ui: ReactNode) {
  return render(
    <TooltipProvider>{ui}</TooltipProvider>,
  );
}

describe('IconButton', () => {
  it('is a button named by its label', () => {
    withTooltip(
      <IconButton label="Undo" onClick={vi.fn()}>
        <Undo2 />
      </IconButton>,
    );
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
  });

  it('shows the label and the shortcut in a tooltip on keyboard focus', async () => {
    const user = userEvent.setup();
    withTooltip(
      <IconButton label="Undo" shortcut="Ctrl+Z" onClick={vi.fn()}>
        <Undo2 />
      </IconButton>,
    );
    await user.tab();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Undo');
    expect(screen.getByRole('tooltip')).toHaveTextContent('Ctrl+Z');
  });

  it('shows the label in a tooltip on hover', async () => {
    const user = userEvent.setup();
    withTooltip(
      <IconButton label="Redo" onClick={vi.fn()}>
        <Undo2 />
      </IconButton>,
    );
    await user.hover(screen.getByRole('button', { name: 'Redo' }));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Redo');
  });

  it('reports aria-pressed when pressed', () => {
    withTooltip(
      <IconButton label="Select" pressed onClick={vi.fn()}>
        <Undo2 />
      </IconButton>,
    );
    expect(screen.getByRole('button', { name: 'Select' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('does not report aria-pressed when not pressed', () => {
    withTooltip(
      <IconButton label="Select" onClick={vi.fn()}>
        <Undo2 />
      </IconButton>,
    );
    expect(screen.getByRole('button', { name: 'Select' })).not.toHaveAttribute('aria-pressed');
  });

  it('does not call onClick when disabled', async () => {
    const onClick = vi.fn();
    withTooltip(
      <IconButton label="Undo" disabled onClick={onClick}>
        <Undo2 />
      </IconButton>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(onClick).not.toHaveBeenCalled();
  });

  it('calls onClick when clicked', async () => {
    const onClick = vi.fn();
    withTooltip(
      <IconButton label="Undo" onClick={onClick}>
        <Undo2 />
      </IconButton>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
