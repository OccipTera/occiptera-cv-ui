import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Dialog } from './Dialog.tsx';
import { TooltipProvider } from './Tooltip.tsx';

// The close button is an IconButton, which needs a tooltip provider.
function withProvider(ui: ReactNode) {
  return render(
    <TooltipProvider>{ui}</TooltipProvider>,
  );
}

describe('Dialog', () => {
  it('renders a dialog named by its title with its body and footer', () => {
    withProvider(
      <Dialog title="Save changes?" onClose={vi.fn()} footer={<button type="button">Save</button>}>
        <p>Unsaved work will be lost.</p>
      </Dialog>,
    );
    expect(screen.getByRole('dialog', { name: 'Save changes?' })).toBeInTheDocument();
    expect(screen.getByText('Unsaved work will be lost.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
  });

  it('calls onClose on Escape', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    withProvider(
      <Dialog title="Save changes?" onClose={onClose}>
        <p>Unsaved work will be lost.</p>
      </Dialog>,
    );
    // Radix closes on Escape only while the dialog has focus (it moves focus in on open in a real browser).
    screen.getByRole('dialog', { name: 'Save changes?' }).focus();
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('calls onClose when the close button is clicked', async () => {
    const onClose = vi.fn();
    withProvider(
      <Dialog title="Save changes?" onClose={onClose}>
        <p>Unsaved work will be lost.</p>
      </Dialog>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does not close on Escape when dismissible is false', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    withProvider(
      <Dialog title="Answer this" dismissible={false} onClose={onClose}>
        <p>Required.</p>
      </Dialog>,
    );
    screen.getByRole('dialog', { name: 'Answer this' }).focus();
    await user.keyboard('{Escape}');
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Answer this' })).toBeInTheDocument();
  });

  it('has no close button and does not close when dismissible is false', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    withProvider(
      <Dialog title="Answer this" dismissible={false} onClose={onClose}>
        <p>Required.</p>
      </Dialog>,
    );
    expect(screen.queryByRole('button', { name: 'Close dialog' })).not.toBeInTheDocument();
    screen.getByRole('dialog', { name: 'Answer this' }).focus();
    await user.keyboard('{Escape}');
    expect(onClose).not.toHaveBeenCalled();
  });
});
