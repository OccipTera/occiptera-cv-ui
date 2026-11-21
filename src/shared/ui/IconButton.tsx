import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Tooltip } from './Tooltip.tsx';
import './IconButton.css';

interface Props extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label' | 'title'> {
  /** What the button does. It is the tooltip and the accessible name, so it is required. */
  label: string;
  /** The Lucide icon element. */
  children: ReactNode;
  shortcut?: string;
  size?: 'md' | 'sm';
  bordered?: boolean;
  danger?: boolean;
  /** For a tool that is on or off. */
  pressed?: boolean;
}

/** An icon-only button for toolbars and table rows. Not for anything that cannot be undone: that keeps its words. */
export const IconButton = forwardRef<HTMLButtonElement, Props>(function IconButton(
  { label, shortcut, size = 'md', bordered = false, danger = false, pressed, className, children, ...rest },
  ref,
) {
  return (
    <Tooltip content={label} shortcut={shortcut}>
      <button
        ref={ref}
        type="button"
        {...rest}
        aria-label={label}
        aria-pressed={pressed}
        className={['icon-btn', size === 'sm' ? 'icon-btn-sm' : '', bordered ? 'icon-btn-bordered' : '', danger ? 'icon-btn-danger' : '', className]
          .filter(Boolean)
          .join(' ')}
      >
        {children}
      </button>
    </Tooltip>
  );
});
