import type { ButtonHTMLAttributes, ReactNode } from 'react';
import './Button.css';

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost' | 'outline' | 'success';
  size?: 'sm' | 'xs';
  busy?: boolean;
  /** An icon (a Lucide icon element) before the label. */
  icon?: ReactNode;
  /** An icon after the label, for a step forward ("Continue to Track →"). */
  trailingIcon?: ReactNode;
}

/** The app's button: 32 px high, 28 px when small. Icon-only buttons are IconButton, which needs a label. */
export function Button({ variant = 'secondary', size, busy = false, icon, trailingIcon, className, disabled, children, ...rest }: Props) {
  return (
    <button
      type="button"
      {...rest}
      className={['btn', `btn-${variant}`, size ? `btn-${size}` : '', className].filter(Boolean).join(' ')}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
    >
      {icon}
      {children}
      {trailingIcon}
    </button>
  );
}
