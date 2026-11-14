import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RealtimeProvider } from '@/features/realtime/RealtimeProvider.tsx';
import { noAuth } from '@/shared/api/auth.ts';
import { createApi } from '@/shared/api/client.ts';
import { ConfigError, loadRuntimeConfig } from '@/shared/config/runtimeConfig.ts';
import '@/shared/styles/tokens.css';
import '@/shared/styles/global.css';
import { createQueryClient } from './queryClient.ts';
import { createAppRouter } from './routes.tsx';
import { ServicesProvider, type Services } from './services.tsx';

async function start(): Promise<void> {
  const root = createRoot(document.getElementById('root')!);
  try {
    const config = await loadRuntimeConfig();
    // Sign-in (MSAL) plugs in here as the auth provider; until then requests go out unauthenticated,
    // which is what a server with sign-in off expects.
    const auth = noAuth;
    const api = createApi({ baseUrl: config.apiBaseUrl, auth });
    const services: Services = { api, config, auth };
    const queryClient = createQueryClient();
    const router = createAppRouter({ queryClient, api });
    root.render(
      <StrictMode>
        <ServicesProvider services={services}>
          <QueryClientProvider client={queryClient}>
            <RealtimeProvider>
              <RouterProvider router={router} />
            </RealtimeProvider>
          </QueryClientProvider>
        </ServicesProvider>
      </StrictMode>,
    );
  } catch (error) {
    const message = error instanceof ConfigError ? error.message : 'The app could not start.';
    root.render(
      <div role="alert" style={{ padding: 24 }}>
        <h1>CV Foundry cannot start</h1>
        <p>{message}</p>
      </div>,
    );
    if (!(error instanceof ConfigError)) console.error(error);
  }
}

void start();
