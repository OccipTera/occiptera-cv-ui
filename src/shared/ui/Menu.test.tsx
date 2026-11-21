import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Menu } from './Menu.tsx';
import { IconButton } from './IconButton.tsx';
import { TooltipProvider } from './Tooltip.tsx';
import { MoreHorizontal, Trash2 } from 'lucide-react';

// The trigger is an IconButton, which needs a tooltip provider. Radix opens the menu on a click or Enter
// only while the trigger has focus (a real browser gives it focus on tab or mousedown).
function renderMenu(onSelect: () => void, onDanger: () => void, onDisabled: () => void) {
  render(
    <TooltipProvider>
      <Menu
        trigger={
          <IconButton label="More actions" onClick={vi.fn()}>
            <MoreHorizontal />
          </IconButton>
        }
        items={[
          { label: 'Rename', icon: <Trash2 aria-hidden="true" />, shortcut: 'R', onSelect },
          null,
          { label: 'Delete', danger: true, onSelect: onDanger },
          { label: 'Locked', disabled: true, onSelect: onDisabled },
        ]}
      />
    </TooltipProvider>,
  );
  screen.getByRole('button', { name: 'More actions' }).focus();
}

describe('Menu', () => {
  it('is closed until the trigger is clicked', () => {
    renderMenu(vi.fn(), vi.fn(), vi.fn());
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('opens on click and lists every item', async () => {
    const user = userEvent.setup();
    renderMenu(vi.fn(), vi.fn(), vi.fn());
    await user.click(screen.getByRole('button', { name: 'More actions' }));
    const menu = screen.getByRole('menu');
    expect(menu).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Rename R' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Locked' })).toBeInTheDocument();
  });

  it('opens on Enter on the trigger', async () => {
    const user = userEvent.setup();
    renderMenu(vi.fn(), vi.fn(), vi.fn());
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('menu')).toBeInTheDocument();
  });

  it('moves with ArrowDown and closes with Escape, returning focus to the trigger', async () => {
    const user = userEvent.setup();
    renderMenu(vi.fn(), vi.fn(), vi.fn());
    await user.keyboard('{Enter}');
    await screen.findByRole('menu');
    await user.keyboard('{ArrowDown}');
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'More actions' })).toHaveFocus();
  });

  it('calls the item handler when an item is selected', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    renderMenu(onSelect, vi.fn(), vi.fn());
    await user.click(screen.getByRole('button', { name: 'More actions' }));
    await user.click(screen.getByRole('menuitem', { name: 'Rename R' }));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('marks the danger item', async () => {
    const user = userEvent.setup();
    renderMenu(vi.fn(), vi.fn(), vi.fn());
    await user.click(screen.getByRole('button', { name: 'More actions' }));
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toHaveClass('menu-item-danger');
  });

  it('does not call the handler of a disabled item', async () => {
    const user = userEvent.setup();
    const onDisabled = vi.fn();
    renderMenu(vi.fn(), vi.fn(), onDisabled);
    await user.click(screen.getByRole('button', { name: 'More actions' }));
    const item = screen.getByRole('menuitem', { name: 'Locked' });
    expect(item).toHaveAttribute('aria-disabled', 'true');
    await user.click(item);
    expect(onDisabled).not.toHaveBeenCalled();
  });
});
