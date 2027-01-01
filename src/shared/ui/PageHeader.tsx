import type { ReactNode } from 'react';
import { HeaderAction, HeaderTitle, useFrame } from '@/app/frame.tsx';
import './PageHeader.css';

/**
 * The one page header. Inside the app's frame the title (the page's `h1`) and its count go to the header, `primary` (the page's
 * one main action) goes beside the notifications, and the other actions (search, filters, views) stay on the page in a row of their own.
 * Without the frame (a test) everything is in one row: a title, an optional count, the actions on the right, the primary one last.
 */
export function PageHeader({ title, count, primary, children }: { title: string; count?: number | undefined; primary?: ReactNode; children?: ReactNode }) {
  const framed = useFrame() !== null;
  if (!framed) {
    return (
      <header className="page-header">
        <h1 className="page-header-title">{title}</h1>
        {count !== undefined ? <span className="page-header-count">{count}</span> : null}
        {children || primary ? (
          <div className="page-header-actions">
            {children}
            {primary}
          </div>
        ) : null}
      </header>
    );
  }
  return (
    <>
      <HeaderTitle title={title} count={count} />
      {primary ? <HeaderAction>{primary}</HeaderAction> : null}
      {children ? <div className="page-toolbar">{children}</div> : null}
    </>
  );
}
