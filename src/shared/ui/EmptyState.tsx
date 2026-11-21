import type { ReactNode } from 'react';
import './EmptyState.css';

/** For an empty list or missing data: an icon, one sentence that says what to do, and one action. */
export function EmptyState({ icon, children, action }: { icon?: ReactNode; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty-state">
      {icon ? <span aria-hidden="true">{icon}</span> : null}
      <p>{children}</p>
      {action}
    </div>
  );
}
