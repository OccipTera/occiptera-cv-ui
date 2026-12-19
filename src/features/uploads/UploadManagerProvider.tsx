import { useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useServices } from '@/app/services.tsx';
import { useUnloadWarning } from '@/shared/hooks/useUnloadWarning.ts';
import { createUploadManager, isUploadRunning, type UploadEntry, type UploadManager } from './uploadManager.ts';

const ManagerContext = createContext<UploadManager | null>(null);

/**
 * Holds the one upload manager of the app, above the router so no page change unmounts it, and asks
 * before the tab is closed while any upload is starting, sending or being checked.
 */
export function UploadManagerProvider({ children, manager: given }: { children: ReactNode; manager?: UploadManager }) {
  const { api, auth, config, uploads } = useServices();
  const queryClient = useQueryClient();
  const [manager] = useState(
    () => given ?? createUploadManager({ api, auth, baseUrl: config.apiBaseUrl, ...(uploads ? { deps: uploads } : {}), queryClient }),
  );
  // Only the boolean is read here, so progress ticks do not re-render this component.
  const busy = useSyncExternalStore(manager.subscribe, () => manager.getSnapshot().some(isUploadRunning));
  useUnloadWarning(busy);
  return <ManagerContext.Provider value={manager}>{children}</ManagerContext.Provider>;
}

/** The manager itself: start, retry, cancel and dismiss. Holds no state, so it never re-renders its reader. */
export function useUploadManager(): UploadManager {
  const manager = useContext(ManagerContext);
  if (!manager) throw new Error('useUploadManager must be used inside <UploadManagerProvider>.');
  return manager;
}

/** Every upload the manager holds, oldest first. */
export function useUploads(): readonly UploadEntry[] {
  const manager = useUploadManager();
  return useSyncExternalStore(manager.subscribe, manager.getSnapshot);
}

/** The upload of one job, or undefined when this tab has none. */
export function useUpload(jobId: string): UploadEntry | undefined {
  const manager = useUploadManager();
  return useSyncExternalStore(manager.subscribe, () => manager.get(jobId));
}
