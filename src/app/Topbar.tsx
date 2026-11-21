import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useServices } from '@/app/services.tsx';
import { NotificationCenter } from '@/features/notifications/NotificationCenter.tsx';
import { UserMenu } from '@/features/auth/UserMenu.tsx';
import { useThemeState } from '@/features/settings/themeState.ts';
import './Shell.css';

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

/** The bar across the top: the logo, whether the backend answers, Activity and who is signed in. */
export function Topbar() {
  const theme = useThemeState((s) => s.effective);
  const online = useBackendOnline();
  const state = online === null ? 'unknown' : online ? 'online' : 'offline';
  const label = online === null ? 'Checking backend…' : online ? 'Backend connected' : 'Backend offline';

  return (
    <header className="topbar">
      <Link to="/" className="topbar-home" aria-label="OccipTera Foundry home">
        <img className="topbar-logo" src={theme === 'dark' ? '/occiptera-logo-dark.png' : '/occiptera-logo-light.png'} alt="" />
      </Link>
      <div className="topbar-right">
        <span className="topbar-pill backend-pill" role="status" aria-label={label}>
          <span className={`connection-dot ${state}`} />
          <span className="backend-pill-label">{label}</span>
        </span>
        <NotificationCenter />
        <UserMenu />
      </div>
    </header>
  );
}
