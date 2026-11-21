import type { ReactNode } from 'react';
import './PageHeader.css';

/** The one page header: a title, an optional count, and the page's actions on the right (the primary one last). */
export function PageHeader({ title, count, children }: { title: string; count?: number | undefined; children?: ReactNode }) {
  return (
    <header className="page-header">
      <h1 className="page-header-title">{title}</h1>
      {count !== undefined ? <span className="page-header-count">{count}</span> : null}
      {children ? <div className="page-header-actions">{children}</div> : null}
    </header>
  );
}
