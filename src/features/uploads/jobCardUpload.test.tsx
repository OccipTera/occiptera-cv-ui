import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { render, screen, waitFor, within } from '@testing-library/react';
import { Profiler } from 'react';
import { describe, expect, it } from 'vitest';
import { createQueryClient } from '@/app/queryClient.ts';
import { ServicesProvider, type Services } from '@/app/services.tsx';
import { JobCard } from '@/features/jobs/JobCard.tsx';
import type { JobCard as Card } from '@/features/jobs/model.ts';
import { noAuth } from '@/shared/api/auth.ts';
import { createApi } from '@/shared/api/client.ts';
import { API_BASE, card } from '@/test/renderApp.tsx';
import { json, mockApi } from '@/test/mockApi.ts';
import { UploadCancelled, type UploadDeps } from './blockUploader.ts';
import { UploadManagerProvider } from './UploadManagerProvider.tsx';
import { createUploadManager } from './uploadManager.ts';

const TICKET = { uploadId: 'u1', expiresAt: '', blockSizeBytes: 4, maxConcurrency: 1, sizeBytes: 8, resumed: false };
const video = (bytes: number) => new File(['x'.repeat(bytes)], 'clip.mp4', { type: 'video/mp4' });

/**
 * Reports `sent` bytes once the uploader's 250 ms progress throttle has passed (the first call lands inside
 * the window of the start report), then holds: the entry stays uploading at that percent until the upload
 * is cancelled. The same helper the uploads indicator tests use.
 */
const holdAfter =
  (sent: number): UploadDeps['putBlock'] =>
  async (_id, _index, _body, onBytes, signal) => {
    const cancelled = new Promise<void>((_resolve, reject) => {
      if (signal.aborted) reject(new UploadCancelled());
      else signal.addEventListener('abort', () => reject(new UploadCancelled()), { once: true });
    });
    // The await below still sees the rejection; this only keeps the gap before it from counting as unhandled.
    void cancelled.catch(() => undefined);
    await new Promise<void>((resolve) => setTimeout(resolve, 300));
    onBytes(sent);
    await cancelled;
  };

/**
 * Two job cards side by side, each wrapped in its own Profiler that counts its commits, with the real
 * upload manager behind them. The cards are the app's own JobCard, so the memo boundary is the one under test.
 */
function frame(putBlock: UploadDeps['putBlock'], renders: { uploading: number; untouched: number }) {
  const mock = mockApi();
  mock.on('POST', '/api/v1/jobs/:id/video-uploads', () => json(TICKET, 201));
  mock.on('POST', '/api/v1/jobs/:id/video-uploads/:upload/complete', () => ({ uploadId: 'u1', status: 'ready' }));
  mock.on('GET', '/api/v1/jobs/:id/video-uploads/:upload', () => ({ uploadId: 'u1', status: 'ready', storedBlocks: [] }));
  const api = createApi({ baseUrl: API_BASE, fetch: mock.fetch as typeof fetch });
  const queryClient = createQueryClient();
  queryClient.setDefaultOptions({ queries: { retry: false, staleTime: 0 } });
  const manager = createUploadManager({ api, auth: noAuth, deps: { putBlock }, queryClient });
  const services: Services = { api, config: { apiBaseUrl: API_BASE }, auth: noAuth, session: null };
  const uploading = card({ jobId: '1001', videoFile: null, name: 'street' }) as Card;
  const untouched = card({ jobId: '1002', videoFile: 'b.mp4', name: 'bee' }) as Card;
  const root = createRootRoute({
    component: () => (
      <>
        <Profiler id="uploading" onRender={() => { renders.uploading += 1; }}>
          <JobCard card={uploading} />
        </Profiler>
        <Profiler id="untouched" onRender={() => { renders.untouched += 1; }}>
          <JobCard card={untouched} />
        </Profiler>
      </>
    ),
  });
  const route = createRoute({ getParentRoute: () => root, path: '/', component: () => null });
  const router = createRouter({ routeTree: root.addChildren([route]), history: createMemoryHistory({ initialEntries: ['/'] }) });
  render(
    <ServicesProvider services={services}>
      <QueryClientProvider client={queryClient}>
        <UploadManagerProvider manager={manager}>
          <RouterProvider router={router} />
        </UploadManagerProvider>
      </QueryClientProvider>
    </ServicesProvider>,
  );
  return { manager };
}

describe('a live upload on a job card', () => {
  it('re-renders only the card of the job whose upload moves', async () => {
    const renders = { uploading: 0, untouched: 0 };
    const { manager } = frame(holdAfter(43), renders);
    await waitFor(() => expect(screen.getByRole('article', { name: 'street' })).toBeInTheDocument());
    // Both cards have settled on mount; from here on, only the card of the job whose upload moves may render again.
    const afterMount = { ...renders };
    manager.start('1001', video(100), { jobName: 'street' });
    await waitFor(() => expect(within(screen.getByRole('article', { name: 'street' })).getByText('Uploading 43%')).toBeInTheDocument(), { timeout: 5000 });
    expect(renders.uploading).toBeGreaterThan(afterMount.uploading);
    expect(renders.untouched).toBe(afterMount.untouched);
  });
});