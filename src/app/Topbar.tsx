import { useQuery } from '@tanstack/react-query';
import { useParams, useRouterState } from '@tanstack/react-router';
import { useServices } from '@/app/services.tsx';
import { ActivityCenter } from '@/features/activity/ActivityCenter.tsx';
import { UserMenu } from '@/features/auth/UserMenu.tsx';
import { Tooltip } from '@/shared/ui/Tooltip.tsx';
import './Frame.css';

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
export const jobLabel = (jobId: string): string => (/^\d+$/.test(jobId) ? `Job ${jobId}` : jobId);

/** Pages that have no header of their own show their name here; the others repeat theirs in the page. */
const TITLES: Record<string, string> = { '/settings': 'Settings' };

/**
 * The connection as a dot: green when the backend answers, with its state in the tooltip. Only when something is wrong does it say
 * so in words.
 */
function Connection({ online }: { online: boolean | null }) {
  const state = online === null ? 'unknown' : online ? 'online' : 'offline';
  const words = state === 'unknown' ? 'Checking backend…' : state === 'online' ? 'Backend connected' : 'Backend offline';
  return (
    <Tooltip content={words}>
      <span className="connection-wrap" role="status" aria-label={words} tabIndex={0}>
        <span className="connection">
          <span className={`connection-dot ${state}`} />
          {state === 'offline' ? <span>Offline</span> : null}
        </span>
      </span>
    </Tooltip>
  );
}

/** The bar across the top: where you are on the left; Activity, the connection and your account on the right. */
export function Topbar() {
  const online = useBackendOnline();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const { jobId } = useParams({ strict: false }) as { jobId?: string };
  const title = TITLES[path];
  // Inside a job the job bar takes its place.
  if (jobId) return null;

  return (
    <header className="topbar">
      {title ? <span className="topbar-title">{title}</span> : null}
      <span className="topbar-spacer" />
      <div className="topbar-right">
        <ActivityCenter />
        <Connection online={online} />
        <UserMenu />
      </div>
    </header>
  );
}
