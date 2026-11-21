import type { ReactNode } from 'react';
import './Kbd.css';

/** A key name, as in a tooltip or a menu ("Ctrl+Z"). */
export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}
