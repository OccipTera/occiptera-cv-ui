import { Outlet, useRouterState } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { SessionExpiredDialog } from '@/features/auth/SessionExpiredDialog.tsx';
import { ThemeApplier } from '@/features/settings/ThemeApplier.tsx';
import { Onboarding, shouldShowOnboarding } from '@/features/settings/Onboarding.tsx';
import { SettingsPanel } from '@/features/settings/SettingsPanel.tsx';
import { Modal } from '@/shared/ui/Modal.tsx';
import { TooltipProvider } from '@/shared/ui/Tooltip.tsx';
import { ErrorBoundary } from '@/shared/ui/ErrorBoundary.tsx';
import { ToastViewport } from '@/shared/ui/ToastViewport.tsx';
import { useFocusOnNavigation } from '@/shared/a11y/useFocusOnNavigation.ts';
import { CommandPalette } from './CommandPalette.tsx';
import { Sidebar } from './Sidebar.tsx';

const COLLAPSED_KEY = 'cvf.sidebarCollapsed';

function readCollapsed(): boolean {
  try {
    return window.localStorage.getItem(COLLAPSED_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * The frame around every page: the branded sidebar and the page. Inside a job the sidebar folds to icons so the work gets the width;
 * elsewhere it stays as the person left it. Ctrl K opens search from anywhere.
 */
export function AppShell() {
  const [tour, setTour] = useState(shouldShowOnboarding);
  const [settings, setSettings] = useState(false);
  const [search, setSearch] = useState(false);
  const [collapsedPref, setCollapsedPref] = useState(readCollapsed);
  const [openInJob, setOpenInJob] = useState(false);
  const inJob = useRouterState({ select: (s) => /^\/jobs\/[^/]+/.test(s.location.pathname) });
  const collapsed = inJob ? !openInJob : collapsedPref;
  useFocusOnNavigation();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSearch(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  function toggle() {
    if (inJob) {
      setOpenInJob((value) => !value);
      return;
    }
    const next = !collapsedPref;
    setCollapsedPref(next);
    try {
      window.localStorage.setItem(COLLAPSED_KEY, next ? '1' : '0');
    } catch {
      /* not remembered */
    }
  }

  return (
    <TooltipProvider>
      <div className="app-shell">
        <Sidebar collapsed={collapsed} onToggle={toggle} onSearch={() => setSearch(true)} onSettings={() => setSettings(true)} onHelp={() => setTour(true)} />
        <div className="app-main">
          <ErrorBoundary>
            <Outlet />
          </ErrorBoundary>
        </div>
        <CommandPalette open={search} onOpenChange={setSearch} onSettings={() => setSettings(true)} />
        {settings ? (
          <Modal title="Settings" size="wide" onClose={() => setSettings(false)}>
            <SettingsPanel onClose={() => setSettings(false)} />
          </Modal>
        ) : null}
        {tour ? <Onboarding onClose={() => setTour(false)} /> : null}
        <ThemeApplier />
        <ToastViewport />
        <SessionExpiredDialog />
      </div>
    </TooltipProvider>
  );
}
