import { useQuery } from '@tanstack/react-query';
import { Link, useRouterState } from '@tanstack/react-router';
import { Boxes, ChevronsLeft, ChevronsRight, CircleHelp, Clapperboard, Database, LayoutDashboard, Plus, Search, Settings } from 'lucide-react';
import { useState, type ComponentType } from 'react';
import { useServices } from '@/app/services.tsx';
import { ActivityCenter } from '@/features/activity/ActivityCenter.tsx';
import { UserMenu } from '@/features/auth/UserMenu.tsx';
import { CreateJobDialog } from '@/features/jobs/CreateJobDialog.tsx';
import { Kbd } from '@/shared/ui/Kbd.tsx';
import { Tooltip } from '@/shared/ui/Tooltip.tsx';
import './Shell.css';

type NavTarget = '/' | '/jobs' | '/datasets' | '/models';
const NAV: { to: NavTarget; label: string; Icon: ComponentType; match: (path: string) => boolean }[] = [
  { to: '/', label: 'Overview', Icon: LayoutDashboard, match: (p) => p === '/' },
  { to: '/jobs', label: 'Jobs', Icon: Clapperboard, match: (p) => p === '/jobs' || p.startsWith('/jobs/') },
  { to: '/datasets', label: 'Datasets', Icon: Database, match: (p) => p.startsWith('/datasets') },
  { to: '/models', label: 'Models', Icon: Boxes, match: (p) => p.startsWith('/models') },
];

/** True while the API answers its readiness probe; null until the first answer. Checked now and then. */
function useBackendOnline(): boolean | null {
  const { config, streamFetch } = useServices();
  const check = useQuery({
    queryKey: ['backend-health'],
    refetchInterval: 30_000,
    retry: false,
    queryFn: async ({ signal }) => {
      try {
        const response = await (streamFetch ?? fetch)(`${config.apiBaseUrl}/health/ready`, { signal });
        return response.ok;
      } catch {
        return false;
      }
    },
  });
  return check.data ?? null;
}

/** A label that only shows as a tooltip while the sidebar is collapsed. */
function Tip({ show, label, children }: { show: boolean; label: string; children: React.ReactElement }) {
  return show ? <Tooltip content={label}>{children}</Tooltip> : children;
}

interface Props {
  collapsed: boolean;
  onToggle: () => void;
  onSearch: () => void;
  onSettings: () => void;
  onHelp: () => void;
}

/**
 * The navigation: the brand, search, New job, the four places, and at the foot Activity, the connection, Settings, Help and the account.
 * It replaces a top bar, so pages keep their full height. Collapsed it is a 56 px column of icons (the default inside a job).
 */
export function Sidebar({ collapsed, onToggle, onSearch, onSettings, onHelp }: Props) {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const online = useBackendOnline();
  const [creating, setCreating] = useState(false);
  const connection = online === null ? 'Checking backend…' : online ? 'Backend connected' : 'Backend offline';

  return (
    <aside className={`sidebar${collapsed ? ' collapsed' : ''}`} aria-label="Navigation">
      <div className="sidebar-brand">
        <Link to="/" className="sidebar-logo" aria-label="OccipTera Foundry home">
          <img src="/favicon.svg" alt="" />
          {collapsed ? null : (
            <span className="sidebar-wordmark">
              <span>
                Occip<b>Tera</b>
              </span>
              <small>Foundry</small>
            </span>
          )}
        </Link>
      </div>

      <div className="sidebar-actions">
        <Tip show={collapsed} label="Search (Ctrl K)">
          <button type="button" className="sidebar-search" onClick={onSearch} aria-label="Search">
            <Search aria-hidden="true" />
            {collapsed ? null : (
              <>
                <span>Search</span>
                <Kbd>Ctrl K</Kbd>
              </>
            )}
          </button>
        </Tip>
        <Tip show={collapsed} label="New job">
          <button type="button" className="sidebar-new" onClick={() => setCreating(true)} aria-label="New job">
            <Plus aria-hidden="true" />
            {collapsed ? null : <span>New job</span>}
          </button>
        </Tip>
      </div>

      <nav className="sidebar-nav" aria-label="Main">
        {NAV.map(({ to, label, Icon, match }) => {
          const active = match(path);
          return (
            <Tip key={to} show={collapsed} label={label}>
              <Link to={to} className={`sidebar-item${active ? ' active' : ''}`} aria-current={active ? 'page' : undefined} aria-label={collapsed ? label : undefined}>
                <Icon aria-hidden="true" />
                {collapsed ? null : <span>{label}</span>}
              </Link>
            </Tip>
          );
        })}
      </nav>

      <div className="sidebar-foot">
        <ActivityCenter collapsed={collapsed} />
        <Tip show={collapsed} label="Settings">
          <button type="button" className="sidebar-item" onClick={onSettings} aria-label={collapsed ? 'Settings' : undefined}>
            <Settings aria-hidden="true" />
            {collapsed ? null : <span>Settings</span>}
          </button>
        </Tip>
        <Tip show={collapsed} label="Help">
          <button type="button" className="sidebar-item" onClick={onHelp} aria-label={collapsed ? 'Help' : undefined}>
            <CircleHelp aria-hidden="true" />
            {collapsed ? null : <span>Help</span>}
          </button>
        </Tip>
        <div className="sidebar-account">
          <UserMenu collapsed={collapsed} />
          <Tooltip content={connection}>
            <span className="sidebar-connection" role="status" aria-label={connection} tabIndex={0}>
              <span className={`connection-dot ${online === null ? '' : online ? 'online' : 'offline'}`} />
              {online === false && !collapsed ? <span>Offline</span> : null}
            </span>
          </Tooltip>
        </div>
        <button type="button" className="sidebar-collapse" onClick={onToggle} aria-label={collapsed ? 'Expand the sidebar' : 'Collapse the sidebar'}>
          {collapsed ? <ChevronsRight aria-hidden="true" /> : <ChevronsLeft aria-hidden="true" />}
          {collapsed ? null : <span>Collapse</span>}
        </button>
      </div>
      {creating ? <CreateJobDialog onClose={() => setCreating(false)} /> : null}
    </aside>
  );
}
