import type { ReactNode } from 'react';
import { Link, type LinkProps } from '@tanstack/react-router';
import { HeaderTitle } from '@/app/frame.tsx';
import './tools.css';

interface Props {
  /** The page's name, as the one h1, with the "Tools" trail. */
  title: string;
  /** The main column: the numbered step cards. */
  steps: ReactNode;
  /** The right column's card body: the summary rows, the start button and its hint. */
  summary: ReactNode;
  /** The card under both columns: the recent runs of this kind, with its "All runs" link. */
  recent: { title: string; link: LinkProps; body: ReactNode };
}

/**
 * The layout the tool pages share (#837): the header, the steps column beside the summary column (the summary
 * stacks below the steps under 1180 px), and the recent-runs card under both.
 */
export function ToolLayout({ title, steps, summary, recent }: Props) {
  return (
    <>
      <HeaderTitle title={title} trail={{ label: 'Tools', link: { to: '/tools' } }} />
      <div className="tool-layout">
        <div className="tool-layout-main">{steps}</div>
        <aside className="tool-layout-side">{summary}</aside>
      </div>
      <section className="train-step-card tool-recent" aria-label={recent.title}>
        <div className="train-step-head">
          <h2>{recent.title}</h2>
          <Link {...recent.link} className="box-link">
            All runs
          </Link>
        </div>
        {recent.body}
      </section>
    </>
  );
}