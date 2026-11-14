import { createContext, useContext, type ReactNode } from 'react';
import type { AuthProvider } from '@/shared/api/auth.ts';
import type { Api } from '@/shared/api/client.ts';
import type { DepsOptions } from '@/features/uploads/uploadDeps.ts';
import type { Session } from '@/features/auth/msalAuth.ts';
import type { RuntimeConfig } from '@/shared/config/runtimeConfig.ts';

/** Everything the features need from the outside world, created once at start-up. */
export interface Services {
  api: Api;
  config: RuntimeConfig;
  auth: AuthProvider;
  /** Sign in / sign out. Null when the server has sign-in turned off. */
  session: Session | null;
  /** Replaces how uploads reach storage; tests use it, the app does not. */
  uploads?: DepsOptions;
  /** Replaces `fetch` for the live streams; tests use it, the app does not. */
  streamFetch?: typeof fetch;
}

const ServicesContext = createContext<Services | null>(null);

export function ServicesProvider({ services, children }: { services: Services; children: ReactNode }) {
  return <ServicesContext.Provider value={services}>{children}</ServicesContext.Provider>;
}

export function useServices(): Services {
  const services = useContext(ServicesContext);
  if (!services) throw new Error('useServices must be used inside <ServicesProvider>.');
  return services;
}

export function useApi(): Api {
  return useServices().api;
}
