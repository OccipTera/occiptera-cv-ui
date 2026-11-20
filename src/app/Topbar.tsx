import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from '@tanstack/react-router';
import { useServices } from '@/app/services.tsx';
import { ActivityCenter } from '@/features/activity/ActivityCenter.tsx';
import { UserMenu } from '@/features/auth/UserMenu.tsx';
import { useThemeState } from '@/features/settings/themeState.ts';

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

/** "Job#1002" for numeric ids, the id itself otherwise. */
export const jobLabel = (jobId: string): string => (/^\d+$/.test(jobId) ? `Job#${jobId}` : jobId);

/** The bar across the top: logo, the job being worked on, whether the backend answers, and who is signed in. */
export function Topbar() {
  const theme = useThemeState((s) => s.effective);
  const online = useBackendOnline();
  const { jobId } = useParams({ strict: false }) as { jobId?: string };
  const state = online === null ? 'unknown' : online ? 'online' : 'offline';

  return (
    <header className="topbar">
      <div className="topbar-left">
        <Link to="/">
          <img className="topbar-logo" src={theme === 'dark' ? '/occiptera-logo-dark.png' : '/occiptera-logo-light.png'} alt="OccipTera Foundry" />
        </Link>
      </div>
      <div className="topbar-right">
        {jobId ? <span className="topbar-job-id">{jobLabel(jobId)}</span> : null}
        <span className={`backend-pill backend-pill--${state}`}>
          <span className={`status-dot status-${state}`} />
          <span className="backend-pill-label">{state === 'unknown' ? 'Checking backend…' : state === 'online' ? 'Backend connected' : 'Backend offline'}</span>
        </span>
        <ActivityCenter />
        <UserMenu />
      </div>
    </header>
  );
}
