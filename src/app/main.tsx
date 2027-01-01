import { PublicClientApplication } from '@azure/msal-browser';
import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { CALLBACK_PATH, takeReturnTo } from '@/features/auth/returnTo.ts';
import { SignInPage, startingTheme } from '@/features/auth/SignInPage.tsx';
import { fetchAuthConfig, startAuth, type MsalApp } from '@/features/auth/bootstrap.ts';
import { UploadManagerProvider } from '@/features/uploads/UploadManagerProvider.tsx';
import { RealtimeProvider } from '@/features/realtime/RealtimeProvider.tsx';
import { createApi } from '@/shared/api/client.ts';
import { ConfigError, loadRuntimeConfig } from '@/shared/config/runtimeConfig.ts';
import '@fontsource-variable/inter';
import '@/shared/styles/tokens.css';
import '@/shared/styles/global.css';
import '@/shared/styles/app.css';
import '@/shared/styles/pages.css';
import '@/shared/styles/workspace.css';
import { createQueryClient } from './queryClient.ts';
import { createAppRouter } from './routes.tsx';
import { ServicesProvider, type Services } from './services.tsx';

function createMsal({ clientId, authority }: { clientId: string; authority: string }): MsalApp {
  return new PublicClientApplication({
    auth: {
      clientId,
      authority,
      redirectUri: `${window.location.origin}/auth/callback`,
      postLogoutRedirectUri: window.location.origin,
    },
    // Session storage: tokens do not outlive the tab and are not shared across tabs.
    cache: { cacheLocation: 'sessionStorage' },
  }) as unknown as MsalApp;
}

async function start(): Promise<void> {
  const root = createRoot(document.getElementById('root')!);
  try {
    const config = await loadRuntimeConfig();
    const serverAuth = await fetchAuthConfig(config.apiBaseUrl);
    const started = await startAuth({ config: serverAuth, createMsal });
    if (started.kind === 'signed-out') {
      document.documentElement.dataset.theme = startingTheme();
      root.render(<SignInPage onSignIn={started.signIn} termsUrl={config.termsUrl} privacyUrl={config.privacyUrl} />);
      return;
    }
    const { auth, session } = started;
    // Back from the sign-in page: put the user on the page they were on.
    if (window.location.pathname === CALLBACK_PATH) window.history.replaceState(null, '', takeReturnTo());
    const api = createApi({ baseUrl: config.apiBaseUrl, auth });
    const services: Services = { api, config, auth, session };
    const queryClient = createQueryClient();
    const router = createAppRouter({ queryClient, api });
    root.render(
      <StrictMode>
        <ServicesProvider services={services}>
          <QueryClientProvider client={queryClient}>
            <UploadManagerProvider>
              <RealtimeProvider>
                <RouterProvider router={router} />
              </RealtimeProvider>
            </UploadManagerProvider>
          </QueryClientProvider>
        </ServicesProvider>
      </StrictMode>,
    );
  } catch (error) {
    const message = error instanceof ConfigError || error instanceof Error ? error.message : 'The app could not start.';
    root.render(
      <div role="alert" style={{ padding: 24 }}>
        <h1>OccipLab cannot start</h1>
        <p>{message}</p>
      </div>,
    );
    if (!(error instanceof ConfigError)) console.error(error);
  }
}

void start();
