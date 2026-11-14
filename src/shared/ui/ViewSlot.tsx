import type { ReactNode } from 'react';

/** The scrolling area under the top bar that holds a page. */
export function ViewSlot({ children }: { children: ReactNode }) {
  return <div className="view-slot">{children}</div>;
}
