import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Modal } from './Modal.tsx';

describe('Modal', () => {
  it('opens with its title, content and footer', () => {
    render(
      <Modal title="Edit object" onClose={vi.fn()} footer={<button type="button">Apply</button>}>
        <p>Object details</p>
      </Modal>,
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Edit object' })).toBeInTheDocument();
    expect(screen.getByText('Object details')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Apply' })).toBeInTheDocument();
  });

  it('is labelled by its title and marked modal', () => {
    render(<Modal title="Edit object" onClose={vi.fn()}><p>Body</p></Modal>);
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    const title = document.getElementById(dialog.getAttribute('aria-labelledby')!);
    expect(title?.textContent).toBe('Edit object');
  });

  it('closes on Escape', async () => {
    const onClose = vi.fn();
    render(<Modal title="Edit object" onClose={onClose}><p>Body</p></Modal>);
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes on the close control', async () => {
    const onClose = vi.fn();
    render(<Modal title="Edit object" onClose={onClose}><p>Body</p></Modal>);
    await userEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes when the backdrop is pressed', async () => {
    const onClose = vi.fn();
    render(<Modal title="Edit object" onClose={onClose}><p>Body</p></Modal>);
    await userEvent.click(document.querySelector('.modal-backdrop')!);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does not close on Escape, the backdrop, or a close control when not dismissible', async () => {
    const onClose = vi.fn();
    render(
      <Modal title="Required answer" onClose={onClose} dismissible={false}>
        <p>Body</p>
      </Modal>,
    );
    await userEvent.keyboard('{Escape}');
    await userEvent.click(document.querySelector('.modal-backdrop')!);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Close dialog' })).toBeNull();
  });

  it('does not bubble a click inside the dialog to a parent with an onClick', async () => {
    const onParentClick = vi.fn();
    const { unmount } = render(
      <div onClick={onParentClick}>
        <Modal title="Edit object" onClose={vi.fn()}>
          <button type="button">Inner</button>
        </Modal>
      </div>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Inner' }));
    expect(onParentClick).not.toHaveBeenCalled();
    unmount();
  });

  it('moves focus into the dialog when it opens (to the first focusable element)', () => {
    render(
      <Modal title="Edit object" onClose={vi.fn()}>
        <button type="button">In the body</button>
      </Modal>,
    );
    // The close control comes first in the panel, so it receives the initial focus.
    expect(screen.getByRole('button', { name: 'Close dialog' })).toHaveFocus();
  });

  it('returns focus to the opener when it closes', () => {
    const opener = document.createElement('button');
    opener.textContent = 'Open';
    document.body.appendChild(opener);
    opener.focus();
    const { unmount } = render(
      <Modal title="Edit object" onClose={vi.fn()}>
        <button type="button">Inside</button>
      </Modal>,
    );
    expect(screen.getByRole('button', { name: 'Close dialog' })).toHaveFocus();
    unmount();
    expect(opener).toHaveFocus();
    opener.remove();
  });

  it('keeps Tab inside the dialog: from the last element back to the first', async () => {
    render(
      <Modal title="Edit object" onClose={vi.fn()}>
        <button type="button">First</button>
        <button type="button">Last</button>
      </Modal>,
    );
    // Focusable order in the panel: close control, First, Last.
    screen.getByRole('button', { name: 'First' }).focus();
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'Last' })).toHaveFocus();
    // Tab past the last element wraps to the first focusable (the close control).
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'Close dialog' })).toHaveFocus();
    // Shift+Tab on the first focusable wraps to the last.
    await userEvent.tab({ shift: true });
    expect(screen.getByRole('button', { name: 'Last' })).toHaveFocus();
  });

  it('adds the size class for wide panels', () => {
    render(
      <Modal title="Settings" onClose={vi.fn()} size="wide">
        <p>Body</p>
      </Modal>,
    );
    expect(screen.getByRole('dialog')).toHaveClass('modal-panel', 'modal-wide');
  });
});
