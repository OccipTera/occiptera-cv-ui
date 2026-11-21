import * as RadixDialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { IconButton } from './IconButton.tsx';
import './Dialog.css';

interface Props {
  title: string;
  onClose?: (() => void) | undefined;
  /** When false, Escape, the backdrop and the close button do nothing (a prompt the user must answer). */
  dismissible?: boolean;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'wide' | 'xwide' | undefined;
}

/**
 * An in-app dialog (never `confirm()`), open for as long as it is rendered. Focus moves in, stays inside, and returns to where it
 * was; Escape closes it when it may be closed.
 */
export function Dialog({ title, onClose, dismissible = true, children, footer, size }: Props) {
  return (
    <RadixDialog.Root
      open
      onOpenChange={(open) => {
        if (!open && dismissible) onClose?.();
      }}
    >
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="dialog-overlay" />
        <RadixDialog.Content
          className={`dialog-panel${size ? ` dialog-${size}` : ''}`}
          aria-describedby={undefined}
          onEscapeKeyDown={(event) => {
            if (!dismissible) event.preventDefault();
          }}
          onPointerDownOutside={(event) => {
            if (!dismissible) event.preventDefault();
          }}
          onClick={(event) => event.stopPropagation()}
        >
          <div className="dialog-header">
            <RadixDialog.Title className="dialog-title">{title}</RadixDialog.Title>
            {dismissible && onClose ? (
              <IconButton label="Close dialog" size="sm" onClick={onClose}>
                <X />
              </IconButton>
            ) : null}
          </div>
          <div className="dialog-body">
            {children}
            {footer ? <div className="dialog-footer">{footer}</div> : null}
          </div>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
