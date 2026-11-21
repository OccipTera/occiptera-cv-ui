import { Link, useRouterState } from '@tanstack/react-router';
import { Boxes, Clapperboard, CircleHelp, Database, House, Settings } from 'lucide-react';
import type { ComponentType } from 'react';
import './Frame.css';

type Item = { to: '/' | '/jobs' | '/datasets' | '/models'; label: string; Icon: ComponentType; match: (path: string) => boolean };

const ITEMS: Item[] = [
  { to: '/', label: 'Home', Icon: House, match: (path) => path === '/' },
  { to: '/jobs', label: 'Jobs', Icon: Clapperboard, match: (path) => path === '/jobs' || path.startsWith('/jobs/') },
  { to: '/datasets', label: 'Datasets', Icon: Database, match: (path) => path.startsWith('/datasets') },
  { to: '/models', label: 'Models', Icon: Boxes, match: (path) => path.startsWith('/models') },
];

/** The rail on the left: the logo, Home, Jobs, Datasets and Models, and Settings and Help at the bottom. Each icon has its label under it. */
export function AppSidebar({ onHelp, onSettings }: { onHelp: () => void; onSettings: () => void }) {
  const path = useRouterState({ select: (s) => s.location.pathname });
  return (
    <aside className="rail">
      <Link to="/" className="rail-logo" aria-label="OccipTera Foundry home">
        <img src="/favicon.svg" alt="" />
      </Link>
      <nav className="rail-nav" aria-label="Main">
        {ITEMS.map(({ to, label, Icon, match }) => {
          const active = match(path);
          return (
            <Link key={to} to={to} className={`rail-item${active ? ' active' : ''}`} aria-current={active ? 'page' : undefined}>
              <Icon />
              {label}
            </Link>
          );
        })}
      </nav>
      <div className="rail-footer">
        <button type="button" className="rail-item" onClick={onSettings}>
          <Settings />
          Settings
        </button>
        <button type="button" className="rail-item" onClick={onHelp}>
          <CircleHelp />
          Help
        </button>
      </div>
    </aside>
  );
}
