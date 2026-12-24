import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider, createMemoryHistory, type RouterHistory } from '@tanstack/react-router';
import { render } from '@testing-library/react';
import { UploadManagerProvider } from '@/features/uploads/UploadManagerProvider.tsx';
import { createQueryClient } from '@/app/queryClient.ts';
import { createAppRouter } from '@/app/routes.tsx';
import { ServicesProvider, type Services } from '@/app/services.tsx';
import { noAuth } from '@/shared/api/auth.ts';
import { createApi } from '@/shared/api/client.ts';
import type { MockApi } from './mockApi.ts';

export const API_BASE = 'http://api.test';

/** The whole app (router, providers, API client) at `path`, talking to the given mock API. */
export async function renderApp(path: string, mock: MockApi, extra: Partial<Services> = {}, history?: RouterHistory) {
  const config = { apiBaseUrl: API_BASE };
  const api = createApi({ baseUrl: API_BASE, fetch: mock.fetch as typeof fetch });
  const services: Services = { api, config, auth: noAuth, session: null, streamFetch: ((input, init) => mock.fetch(new Request(input as Request | string, init))) as typeof fetch, ...extra };
  const queryClient = createQueryClient();
  // No retries in tests: a failing request should fail the test, not hang it.
  queryClient.setDefaultOptions({ queries: { retry: false, staleTime: 0 } });
  const router = createAppRouter({ queryClient, api }, history ?? createMemoryHistory({ initialEntries: [path] }));
  await router.load();
  const view = render(
    <ServicesProvider services={services}>
      <QueryClientProvider client={queryClient}>
        <UploadManagerProvider>
          <RouterProvider router={router} />
        </UploadManagerProvider>
      </QueryClientProvider>
    </ServicesProvider>,
  );
  return { ...view, router, queryClient };
}

export function card(over: Record<string, unknown> = {}) {
  return {
    jobId: '1001',
    status: 'COMPLETED',
    draft: false,
    objectsCount: 2,
    videoFile: 'street.mp4',
    lastAccessedAt: null,
    thumbnailUrl: null,
    live: null,
    ...over,
  };
}

export function workspace(over: { workflow?: Record<string, unknown>; job?: Record<string, unknown> } = {}) {
  return {
    job: { jobId: '1001', videoFile: 'street.mp4', ...over.job },
    workflow: {
      steps: { annotate: 'done', track: 'available', review: 'locked', publish: 'locked', dataset: 'locked' },
      unlockedUpTo: 'track',
      next: 'track',
      trackingOutOfDate: false,
      ...over.workflow,
    },
    classes: [],
    objects: [],
  };
}
