import { Outlet } from '@tanstack/react-router';
import { SessionExpiredDialog } from '@/features/auth/SessionExpiredDialog.tsx';
import { ThemeApplier } from '@/features/settings/ThemeApplier.tsx';
import { ErrorBoundary } from '@/shared/ui/ErrorBoundary.tsx';
import { ToastViewport } from '@/shared/ui/ToastViewport.tsx';
import { AppSidebar } from './AppSidebar.tsx';
import { Topbar } from './Topbar.tsx';

/** The frame around every page: icon rail, top bar, the page, and the notification area. */
export function AppShell() {
  return (
    <div className="app-shell">
      <AppSidebar onHelp={() => undefined} />
      <div className="app-main">
        <Topbar />
        <div className="view-slot">
          <ErrorBoundary>
            <Outlet />
          </ErrorBoundary>
        </div>
      </div>
      <ThemeApplier />
      <ToastViewport />
      <SessionExpiredDialog />
    </div>
  );
}
