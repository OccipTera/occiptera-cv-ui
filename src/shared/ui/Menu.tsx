import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import type { ReactNode } from 'react';
import './Menu.css';

export interface MenuItem {
  label: string;
  icon?: ReactNode;
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

/** One entry of a menu: an action, or null for a separator. */
export type MenuEntry = MenuItem | null;

/**
 * A list of occasional actions behind a trigger (usually an IconButton "More actions"). Opens with click, Enter or Space, moves with
 * the arrow keys, closes with Escape and returns focus to the trigger.
 */
export function Menu({ trigger, items, align = 'end' }: { trigger: ReactNode; items: MenuEntry[]; align?: 'start' | 'end' }) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className="menu" align={align} sideOffset={6}>
          {items.map((item, index) =>
            item === null ? (
              <DropdownMenu.Separator key={`sep-${index}`} className="menu-separator" />
            ) : (
              <DropdownMenu.Item
                key={item.label}
                className={`menu-item${item.danger ? ' menu-item-danger' : ''}`}
                disabled={item.disabled}
                onSelect={item.onSelect}
              >
                {item.icon}
                <span>{item.label}</span>
                {item.shortcut ? <span className="menu-shortcut">{item.shortcut}</span> : null}
              </DropdownMenu.Item>
            ),
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
