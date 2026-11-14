import { Link, Outlet } from '@tanstack/react-router';
import { SessionExpiredDialog } from '@/features/auth/SessionExpiredDialog.tsx';
import { UserMenu } from '@/features/auth/UserMenu.tsx';
import { JobsTray } from '@/features/jobs/JobsTray.tsx';
import { ThemeApplier } from '@/features/settings/ThemeApplier.tsx';
import { ErrorBoundary } from '@/shared/ui/ErrorBoundary.tsx';
import { ToastViewport } from '@/shared/ui/ToastViewport.tsx';
import styles from './AppShell.module.css';

/** The frame around every page: top bar, the page, and the notification area. */
export function AppShell() {
  return (
    <div className={styles.shell}>
      <header className={styles.top}>
        <Link to="/" className={styles.brand}>
          CV Foundry
        </Link>
        <nav aria-label="Main">
          <Link to="/" activeOptions={{ exact: true }} activeProps={{ 'aria-current': 'page' }}>
            Home
          </Link>
          <Link to="/jobs" activeProps={{ 'aria-current': 'page' }}>
            All jobs
          </Link>
          <Link to="/settings" activeProps={{ 'aria-current': 'page' }}>
            Settings
          </Link>
        </nav>
        <JobsTray />
        <UserMenu />
      </header>
      <main className={styles.main}>
        <ErrorBoundary>
          <Outlet />
        </ErrorBoundary>
      </main>
      <ThemeApplier />
      <ToastViewport />
      <SessionExpiredDialog />
    </div>
  );
}
