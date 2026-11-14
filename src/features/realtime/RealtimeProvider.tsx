import { useQueryClient } from '@tanstack/react-query';
import { useEffect, type ReactNode } from 'react';
import { useServices } from '@/app/services.tsx';
import { followJobUpdates } from './jobUpdates.ts';

/** Keeps every job list live while the app is open; closes the stream when it unmounts. */
export function RealtimeProvider({ children }: { children: ReactNode }) {
  const { config, auth } = useServices();
  const queryClient = useQueryClient();

  useEffect(() => {
    const controller = new AbortController();
    void followJobUpdates({
      baseUrl: config.apiBaseUrl,
      auth,
      queryClient,
      signal: controller.signal,
    }).catch((error: unknown) => console.error('Live updates stopped', error));
    return () => controller.abort();
  }, [config.apiBaseUrl, auth, queryClient]);

  return children;
}
