import { Link, useRouterState } from '@tanstack/react-router';
import { useUpdatePreferences } from '@/features/settings/preferences.ts';
import { useThemeState } from '@/features/settings/themeState.ts';

const SVG = {
  viewBox: '0 0 24 24',
  width: 18,
  height: 18,
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
} as const;

function HomeIcon() {
  return (
    <svg {...SVG}>
      <path d="M3 10.5 12 3l9 7.5M5 9.5V21h5v-6h4v6h5V9.5" />
    </svg>
  );
}

function JobsIcon() {
  return (
    <svg {...SVG}>
      <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" />
    </svg>
  );
}

function DatasetsIcon() {
  return (
    <svg {...SVG}>
      <ellipse cx="12" cy="5" rx="8" ry="3" />
      <path d="M4 5v6c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 11v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6" />
    </svg>
  );
}

function ModelsIcon() {
  return (
    <svg {...SVG}>
      <path d="M12 3 3 7.5 12 12l9-4.5L12 3zM3 12l9 4.5 9-4.5M3 16.5 12 21l9-4.5" />
    </svg>
  );
}

function SettingsIcon() {
  return (
    <svg {...SVG}>
      <path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  );
}

function ThemeIcon({ theme }: { theme: 'light' | 'dark' }) {
  return theme === 'dark' ? (
    <svg {...SVG}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
    </svg>
  ) : (
    <svg {...SVG}>
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
    </svg>
  );
}

/**
 * The icon rail on the left: Home, Jobs, Datasets and Models at the top; Settings, the theme switch and the guided
 * tour at the bottom (as in the first client).
 */
export function AppSidebar({ onHelp, onSettings }: { onHelp: () => void; onSettings: () => void }) {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const theme = useThemeState((s) => s.effective);
  const savePreference = useUpdatePreferences();
  const onHome = path === '/';
  const onJobs = path === '/jobs';
  const onDatasets = path === '/datasets';
  const onModels = path === '/models';

  return (
    <aside className="app-sidebar">
      <nav className="app-sidebar-nav" aria-label="Main">
        <Link to="/" className={`app-sidebar-icon${onHome ? ' active' : ''}`} title="Home" aria-label="Home" aria-current={onHome ? 'page' : undefined}>
          <HomeIcon />
        </Link>
        <Link to="/jobs" className={`app-sidebar-icon${onJobs ? ' active' : ''}`} title="Jobs" aria-label="Jobs" aria-current={onJobs ? 'page' : undefined}>
          <JobsIcon />
        </Link>
        <Link to="/datasets" className={`app-sidebar-icon${onDatasets ? ' active' : ''}`} title="Datasets" aria-label="Datasets" aria-current={onDatasets ? 'page' : undefined}>
          <DatasetsIcon />
        </Link>
        <Link to="/models" className={`app-sidebar-icon${onModels ? ' active' : ''}`} title="Models" aria-label="Models" aria-current={onModels ? 'page' : undefined}>
          <ModelsIcon />
        </Link>
      </nav>
      <div className="app-sidebar-footer">
        <button type="button" className="app-sidebar-icon" title="Settings" aria-label="Settings" onClick={onSettings}>
          <SettingsIcon />
        </button>
        <button
          type="button"
          className="app-sidebar-icon"
          title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          aria-label="Toggle theme"
          onClick={() => savePreference.mutate({ theme: theme === 'dark' ? 'light' : 'dark' })}
        >
          <ThemeIcon theme={theme} />
        </button>
        <button type="button" className="app-sidebar-icon" title="Guided tour" aria-label="Guided tour" onClick={onHelp}>
          ?
        </button>
      </div>
    </aside>
  );
}
