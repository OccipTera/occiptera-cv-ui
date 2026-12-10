import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

interface Props {
  title: string;
  onClose?: (() => void) | undefined;
  /** When false, Escape and the backdrop do nothing (a prompt the user must answer). */
  dismissible?: boolean;
  children: ReactNode;
  footer?: ReactNode;
  /** Wider panels for settings and forms with columns. */
  size?: 'wide' | 'xwide';
  /** While true a transparent OccipTera loader covers the panel (the work is finishing in the background). */
  loading?: boolean;
}

const FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

/**
 * An in-app dialog (never `confirm()`). Focus moves into it when it opens, Tab stays
 * inside it, Escape closes it when it may be closed, and focus returns to where it was.
 */
export function Modal({ title, onClose, dismissible = true, children, footer, size, loading = false }: Props) {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const first = panel.current?.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? panel.current)?.focus();
    return () => previous?.focus?.();
  }, []);

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key === 'Escape' && dismissible) {
      event.stopPropagation();
      onClose?.();
      return;
    }
    if (event.key !== 'Tab' || !panel.current) return;
    const items = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => !el.hasAttribute('disabled'));
    if (items.length === 0) return;
    const firstItem = items[0]!;
    const lastItem = items[items.length - 1]!;
    if (event.shiftKey && document.activeElement === firstItem) {
      event.preventDefault();
      lastItem.focus();
    } else if (!event.shiftKey && document.activeElement === lastItem) {
      event.preventDefault();
      firstItem.focus();
    }
  }

  // A drag stays inside the dialog too. A file let go where nothing takes it is refused, so the browser does not open it.
  function keepDrag(event: React.DragEvent) {
    event.stopPropagation();
    if (event.defaultPrevented || !Array.from(event.dataTransfer.types).includes('Files')) return;
    event.preventDefault();
    if (event.type === 'dragover') event.dataTransfer.dropEffect = 'none';
  }

  // Clicks stay inside the dialog: React lets events from a portal bubble to whatever rendered it (such as a clickable card).
  return createPortal(
    <div className="modal-root" onClick={(event) => event.stopPropagation()} onDragOver={keepDrag} onDrop={keepDrag}>
      <div className="modal-backdrop" onMouseDown={(event) => { event.preventDefault(); if (dismissible) onClose?.(); }} />
      <div
        ref={panel}
        className={`modal-panel${size ? ` modal-${size}` : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <div className="modal-header">
          <h2 id={titleId}>{title}</h2>
          {dismissible && onClose ? (
            <button type="button" className="modal-close" aria-label="Close dialog" onClick={onClose}>
              &times;
            </button>
          ) : null}
        </div>
        <div className="modal-body">
          {children}
          {footer ? <div className="modal-actions">{footer}</div> : null}
        </div>
        {loading ? (
          <div className="modal-loading" role="status" aria-label="Working">
            <img className="modal-loading-logo" src="/occiptera_loader.svg" alt="" draggable={false} />
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
