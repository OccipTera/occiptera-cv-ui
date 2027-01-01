import { Outlet, useNavigate, useRouterState } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { SessionExpiredDialog } from '@/features/auth/SessionExpiredDialog.tsx';
import { ThemeApplier } from '@/features/settings/ThemeApplier.tsx';
import { Onboarding } from '@/features/settings/Onboarding.tsx';
import { TooltipProvider } from '@/shared/ui/Tooltip.tsx';
import { ErrorBoundary } from '@/shared/ui/ErrorBoundary.tsx';
import { ToastViewport } from '@/shared/ui/ToastViewport.tsx';
import { useFocusOnNavigation } from '@/shared/a11y/useFocusOnNavigation.ts';
import { CommandPalette } from './CommandPalette.tsx';
import { Sidebar } from './Sidebar.tsx';
import { Header } from './Header.tsx';
import { FrameProvider, useFrameSlots } from './frame.tsx';
import { usePanel } from './usePanel.ts';

/**
 * The frame around every page: the side panel (full height, with the logo) and the header beside it are one surface, and the page
 * sits in it as a rounded sheet. Ctrl K opens search.
 */
export function AppShell() {
  const [tour, setTour] = useState(false);
  const navigate = useNavigate();
  const openSettings = () => void navigate({ to: '/settings' });
  const [search, setSearch] = useState(false);
  useFocusOnNavigation();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const panel = usePanel(path);
  const slots = useFrameSlots();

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
      <FrameProvider slots={slots} panelOpen={panel.open} togglePanel={panel.toggle}>
        <div className="app-shell">
          <Sidebar onSettings={openSettings} onHelp={() => setTour(true)} onSearch={() => setSearch(true)} />
          <div className="app-column">
            <Header />
            <main className="app-main" id="main">
              <ErrorBoundary>
                <Outlet />
              </ErrorBoundary>
            </main>
          </div>
          <CommandPalette open={search} onOpenChange={setSearch} onSettings={openSettings} />
          {tour ? <Onboarding onClose={() => setTour(false)} /> : null}
          <ThemeApplier />
          <ToastViewport />
          <SessionExpiredDialog />
          </div>
      </FrameProvider>
    </TooltipProvider>
  );
}
