import { Outlet, useNavigate } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { SessionExpiredDialog } from '@/features/auth/SessionExpiredDialog.tsx';
import { ThemeApplier } from '@/features/settings/ThemeApplier.tsx';
import { Onboarding, shouldShowOnboarding } from '@/features/settings/Onboarding.tsx';
import { TooltipProvider } from '@/shared/ui/Tooltip.tsx';
import { ErrorBoundary } from '@/shared/ui/ErrorBoundary.tsx';
import { ToastViewport } from '@/shared/ui/ToastViewport.tsx';
import { useFocusOnNavigation } from '@/shared/a11y/useFocusOnNavigation.ts';
import { CommandPalette } from './CommandPalette.tsx';
import { Sidebar } from './Sidebar.tsx';
import { Topbar } from './Topbar.tsx';

/** The frame around every page: the top bar (logo, connection, Activity, account), and under it the icon rail and the page. Ctrl K opens search. */
export function AppShell() {
  const [tour, setTour] = useState(shouldShowOnboarding);
  const navigate = useNavigate();
  const openSettings = () => void navigate({ to: '/settings' });
  const [search, setSearch] = useState(false);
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

  return (
    <TooltipProvider>
      <div className="app-shell">
        <Topbar />
        <div className="app-body">
          <Sidebar onSettings={openSettings} onHelp={() => setTour(true)} />
          <div className="app-main">
            <ErrorBoundary>
              <Outlet />
            </ErrorBoundary>
          </div>
        </div>
        <CommandPalette open={search} onOpenChange={setSearch} onSettings={openSettings} />
        {tour ? <Onboarding onClose={() => setTour(false)} /> : null}
        <ThemeApplier />
        <ToastViewport />
        <SessionExpiredDialog />
      </div>
    </TooltipProvider>
  );
}
