import { Outlet } from '@tanstack/react-router';
import { useState } from 'react';
import { SessionExpiredDialog } from '@/features/auth/SessionExpiredDialog.tsx';
import { ThemeApplier } from '@/features/settings/ThemeApplier.tsx';
import { Onboarding, shouldShowOnboarding } from '@/features/settings/Onboarding.tsx';
import { SettingsPanel } from '@/features/settings/SettingsPanel.tsx';
import { Modal } from '@/shared/ui/Modal.tsx';
import { TooltipProvider } from '@/shared/ui/Tooltip.tsx';
import { ErrorBoundary } from '@/shared/ui/ErrorBoundary.tsx';
import { ToastViewport } from '@/shared/ui/ToastViewport.tsx';
import { useFocusOnNavigation } from '@/shared/a11y/useFocusOnNavigation.ts';
import { AppSidebar } from './AppSidebar.tsx';
import { Topbar } from './Topbar.tsx';

/** The frame around every page: icon rail, top bar, the page, and the notification area. */
export function AppShell() {
  const [tour, setTour] = useState(shouldShowOnboarding);
  const [settings, setSettings] = useState(false);
  useFocusOnNavigation();
  return (
    <TooltipProvider>
    <div className="app-shell">
      <AppSidebar onHelp={() => setTour(true)} onSettings={() => setSettings(true)} />
      <div className="app-main">
        <Topbar />
        <ErrorBoundary>
          <Outlet />
        </ErrorBoundary>
      </div>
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
