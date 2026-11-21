import { Link, useRouterState } from '@tanstack/react-router';
import { Boxes, CircleHelp, Database, House, Moon, Settings, Sun } from 'lucide-react';
import type { ComponentType } from 'react';
import { useUpdatePreferences } from '@/features/settings/preferences.ts';
import { useThemeState } from '@/features/settings/themeState.ts';
import { Tooltip } from '@/shared/ui/Tooltip.tsx';
import './Shell.css';

type NavTarget = '/' | '/datasets' | '/models';
const NAV: { to: NavTarget; label: string; Icon: ComponentType; match: (path: string) => boolean }[] = [
  { to: '/', label: 'Home', Icon: House, match: (p) => p === '/' || p === '/jobs' || p.startsWith('/jobs/') },
  { to: '/datasets', label: 'Datasets', Icon: Database, match: (p) => p.startsWith('/datasets') },
  { to: '/models', label: 'Models', Icon: Boxes, match: (p) => p.startsWith('/models') },
];

/**
 * The icon rail on the left: Home, Datasets and Models at the top; Settings, the theme switch and the guided tour at the foot. All jobs
 * are reached from Home. It is always this narrow: the work gets the width.
 */
export function Sidebar({ onSettings, onHelp }: { onSettings: () => void; onHelp: () => void }) {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const theme = useThemeState((s) => s.effective);
  const savePreference = useUpdatePreferences();
  const onSettingsPage = path === '/settings';

  return (
    <aside className="rail" aria-label="Navigation">
      <nav className="rail-nav" aria-label="Main">
        {NAV.map(({ to, label, Icon, match }) => {
          const active = match(path);
          return (
            <Tooltip key={to} content={label} side="right">
              <Link to={to} className={`rail-item${active ? ' active' : ''}`} aria-label={label} aria-current={active ? 'page' : undefined}>
                <Icon aria-hidden="true" />
              </Link>
            </Tooltip>
          );
        })}
      </nav>
      <div className="rail-foot">
        <Tooltip content="Settings" side="right">
          <button type="button" className={`rail-item${onSettingsPage ? ' active' : ''}`} aria-label="Settings" onClick={onSettings}>
            <Settings aria-hidden="true" />
          </button>
        </Tooltip>
        <Tooltip content={theme === 'dark' ? 'Switch to the light theme' : 'Switch to the dark theme'} side="right">
          <button type="button" className="rail-item" aria-label="Toggle theme" onClick={() => savePreference.mutate({ theme: theme === 'dark' ? 'light' : 'dark' })}>
            {theme === 'dark' ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
          </button>
        </Tooltip>
        <Tooltip content="Guided tour" side="right">
          <button type="button" className="rail-item" aria-label="Help" onClick={onHelp}>
            <CircleHelp aria-hidden="true" />
          </button>
        </Tooltip>
      </div>
    </aside>
  );
}
