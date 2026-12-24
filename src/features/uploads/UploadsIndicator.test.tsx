import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAppRouter } from '@/app/routes.tsx';
import { createQueryClient } from '@/app/queryClient.ts';
import { ServicesProvider } from '@/app/services.tsx';
import { noAuth } from '@/shared/api/auth.ts';
import { createApi } from '@/shared/api/client.ts';
import { json, mockApi, type MockApi } from '@/test/mockApi.ts';
import { workspace } from '@/test/renderApp.tsx';
import { UploadCancelled, UploadHttpError, type UploadDeps } from './blockUploader.ts';
import { UploadManagerProvider } from './UploadManagerProvider.tsx';
import { createUploadManager, type UploadManager } from './uploadManager.ts';

const TICKET = { uploadId: 'u1', expiresAt: '', blockSizeBytes: 4, maxConcurrency: 1, sizeBytes: 8, resumed: false };
const video = (bytes: number) => new File(['x'.repeat(bytes)], 'clip.mp4', { type: 'video/mp4' });

afterEach(() => vi.useRealTimers());

/**
 * Sends `sent` bytes once the uploader's 250 ms progress throttle has passed (the first call lands inside
 * the window of the start report, so the byte count is reported on the call 300 ms later), then holds: the
 * entry stays uploading at that percent until the upload is cancelled.
 */
const holdAfter =
  (sent: number): UploadDeps['putBlock'] =>
  async (_id, _index, _body, onBytes, signal) => {
    const cancelled = cancelledOnAbort(signal);
    await new Promise<void>((resolve) => setTimeout(resolve, 300));
    onBytes(sent);
    await cancelled;
  };

/** Rejects with UploadCancelled when the uploader's signal aborts, even if it already did. */
function cancelledOnAbort(signal: AbortSignal): Promise<void> {
  const cancelled = new Promise<void>((_resolve, reject) => {
    if (signal.aborted) reject(new UploadCancelled());
    else signal.addEventListener('abort', () => reject(new UploadCancelled()), { once: true });
  });
  // The await below still sees the rejection; this only keeps the gap before it from counting as unhandled.
  void cancelled.catch(() => undefined);
  return cancelled;
}

/** Every block lands at once: the entry moves to verifying, then the verdict the test asks for. */
const landAll: UploadDeps['putBlock'] = async (_id, _index, body, onBytes) => {
  onBytes(body.size);
};

const failWith =
  (status: number, message: string, code: string): UploadDeps['putBlock'] =>
  async () => {
    throw new UploadHttpError(status, message, { code });
  };

const codecRefusal = failWith(400, 'This codec (H.265) is not supported.', 'upload.invalid_codec');

/** The first block call (the first upload started, so its first call comes first) holds at `sent` bytes; every later call fails with `code`. */
const holdFirstThenFail = (sent: number, message: string, code: string): UploadDeps['putBlock'] => {
  let calls = 0;
  return async (_id, _index, _body, onBytes, signal) => {
    calls += 1;
    if (calls === 1) {
      const cancelled = cancelledOnAbort(signal);
      await new Promise<void>((resolve) => setTimeout(resolve, 300));
      onBytes(sent);
      await cancelled;
      return;
    }
    throw new UploadHttpError(400, message, { code });
  };
};

/** The first block call holds at `sent` bytes; every later call lands: the second upload finishes. */
const holdFirstThenLand = (sent: number): UploadDeps['putBlock'] => {
  let calls = 0;
  return async (_id, _index, body, onBytes, signal) => {
    calls += 1;
    if (calls === 1) {
      const cancelled = cancelledOnAbort(signal);
      await new Promise<void>((resolve) => setTimeout(resolve, 300));
      onBytes(sent);
      await cancelled;
      return;
    }
    onBytes(body.size);
  };
};

function frame(putBlock: UploadDeps['putBlock'], extra?: (mock: MockApi) => void) {
  const mock = mockApi();
  mock.on('GET', '/api/v1/me/notifications', () => ({ items: [], unreadCount: 0, nextCursor: null }));
  mock.on('POST', '/api/v1/jobs/:id/video-uploads', () => json(TICKET, 201));
  mock.on('POST', '/api/v1/jobs/:id/video-uploads/:upload/complete', () => ({ uploadId: 'u1', status: 'ready' }));
  mock.on('GET', '/api/v1/jobs/:id/video-uploads/:upload', () => ({ uploadId: 'u1', status: 'ready', storedBlocks: [] }));
  mock.on('DELETE', '/api/v1/jobs/:id', () => new Response(null, { status: 204 }));
  extra?.(mock);
  const api = createApi({ baseUrl: 'http://api.test', fetch: mock.fetch as typeof fetch });
  const queryClient = createQueryClient();
  queryClient.setDefaultOptions({ queries: { retry: false, staleTime: 0 } });
  const manager: UploadManager = createUploadManager({ api, auth: noAuth, deps: { putBlock }, queryClient });
  const services = { api, config: { apiBaseUrl: 'http://api.test' }, auth: noAuth, session: null };
  const router = createAppRouter({ queryClient, api }, createMemoryHistory({ initialEntries: ['/'] }));
  render(
    <ServicesProvider services={services}>
      <QueryClientProvider client={queryClient}>
        <UploadManagerProvider manager={manager}>
          <RouterProvider router={router} />
        </UploadManagerProvider>
      </QueryClientProvider>
    </ServicesProvider>,
  );
  return { manager, mock, router };
}

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const pill = () => screen.getByRole('button', { name: /^Uploads:/ });

describe('the uploads pill', () => {
  it('is not there at all with no entries', () => {
    frame(holdAfter(0));
    expect(screen.queryByRole('button', { name: /^Uploads:/ })).toBeNull();
  });

  it('shows the combined percent while uploads send', async () => {
    vi.useFakeTimers();
    const { manager } = frame(holdAfter(43));
    manager.start('7', video(100), { jobName: 'Street-cam north' });
    // The uploader reports progress at most every 250 ms: let the start report land, then let the fake clock pass the window.
    await act(async () => {});
    await act(async () => {
      vi.advanceTimersByTime(300);
    });
    expect(pill()).toHaveTextContent('43%');
    expect(pill()).toHaveAttribute('aria-label', 'Uploads: 43% sent');
  });

  it('says Checking while every running upload is being checked, and Ready once only finished ones remain', async () => {
    let probing = true;
    const { manager } = frame(landAll, (mock) => {
      mock.on('POST', '/api/v1/jobs/:id/video-uploads/:upload/complete', () => ({ uploadId: 'u1', status: probing ? 'probing' : 'ready' }));
      mock.on('GET', '/api/v1/jobs/:id/video-uploads/:upload', () => ({ uploadId: 'u1', status: probing ? 'probing' : 'ready', storedBlocks: [] }));
    });
    manager.start('7', video(8), { jobName: 'Street-cam north' });
    await waitFor(() => expect(pill()).toHaveAttribute('aria-label', 'Uploads: checking the video'));
    expect(pill()).toHaveTextContent('Checking');
    probing = false;
    await waitFor(() => expect(pill()).toHaveAttribute('aria-label', 'Uploads: ready'), { timeout: 10000 });
    expect(pill()).toHaveTextContent('Ready');
  }, 15000);

  it('lets a failed upload win over the ones still sending', async () => {
    const { manager } = frame(holdFirstThenFail(43, 'Could not reach the server. Check your connection and try again.', 'upload.probe_failed'));
    manager.start('7', video(100), { jobName: 'Street-cam north' });
    manager.start('8', video(8), { jobName: 'Loading dock B' });
    await waitFor(() => expect(pill()).toHaveAttribute('aria-label', 'Uploads: one failed'));
    expect(pill()).toHaveTextContent('Upload failed');
    expect(screen.getByRole('img', { name: 'An upload failed' })).toBeInTheDocument();
  });
});

describe('the uploads panel', () => {
  it('lists the uploads newest first with the keep-the-tab-open footer', async () => {
    vi.useFakeTimers();
    const { manager } = frame(holdFirstThenLand(43));
    manager.start('7', video(100), { jobName: 'Street-cam north' });
    manager.start('8', video(8), { jobName: 'Loading dock B' });
    await act(async () => {});
    await act(async () => {
      vi.advanceTimersByTime(300);
    });
    // Under fake timers React schedules the click's render on a timer: act lets it land.
    await act(async () => {
      pill().click();
    });
    const panel = screen.getByRole('region', { name: 'Your uploads' });
    expect(within(panel).getByRole('heading', { name: 'Uploads' })).toBeInTheDocument();
    const rows = within(panel).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(rows[0]!).toHaveTextContent('Loading dock B');
    expect(rows[1]!).toHaveTextContent('Street-cam north');
    expect(within(rows[1]!).getByRole('progressbar')).toHaveAccessibleName('Uploading 43 bytes of 100 bytes');
    expect(panel).toHaveTextContent('Keep this tab open until uploads finish. You can use the rest of the app meanwhile.');
  });

  it('closes on Escape and puts the focus back on the trigger', async () => {
    const { manager } = frame(holdAfter(43));
    manager.start('7', video(100), { jobName: 'Street-cam north' });
    await tick();
    await userEvent.click(pill());
    expect(screen.getByRole('region', { name: 'Your uploads' })).toBeInTheDocument();
    screen.getByRole('button', { name: 'Cancel upload' }).focus();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('region', { name: 'Your uploads' })).toBeNull();
    expect(document.activeElement).toBe(pill());
  });

  it('asks before stopping and stops only after Stop upload', async () => {
    const { manager } = frame(holdAfter(43));
    manager.start('7', video(100), { jobName: 'Street-cam north' });
    await tick();
    await userEvent.click(pill());
    await userEvent.click(screen.getByRole('button', { name: 'Cancel upload' }));
    expect(screen.getByRole('dialog', { name: 'Stop this upload?' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Keep uploading' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(manager.get('7')).toBeDefined();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel upload' }));
    await userEvent.click(screen.getByRole('button', { name: 'Stop upload' }));
    await waitFor(() => expect(manager.get('7')).toBeUndefined());
    expect(screen.queryByRole('button', { name: /^Uploads:/ })).toBeNull();
  });

  it('closes the stop dialog when the upload it was about finishes', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { manager } = frame(async (_id, _index, body, onBytes) => {
      await gate;
      onBytes(body.size);
    });
    manager.start('7', video(8), { jobName: 'Street-cam north' });
    await waitFor(() => expect(manager.get('7')?.phase).toBe('uploading'));
    await userEvent.click(pill());
    await userEvent.click(screen.getByRole('button', { name: 'Cancel upload' }));
    expect(screen.getByRole('dialog', { name: 'Stop this upload?' })).toBeInTheDocument();
    release();
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Stop this upload?' })).toBeNull());
  });

  it('dismisses the entry and closes the panel when Open in Annotate is pressed', async () => {
    const { manager, router } = frame(landAll, (mock) => mock.on('GET', '/api/v1/jobs/:id', () => workspace()));
    manager.start('7', video(8), { jobName: 'Street-cam north' });
    await waitFor(() => expect(manager.get('7')?.phase).toBe('done'));
    await userEvent.click(pill());
    await userEvent.click(screen.getByRole('link', { name: 'Open in Annotate' }));
    await waitFor(() => expect(manager.get('7')).toBeUndefined());
    expect(screen.queryByRole('region', { name: 'Your uploads' })).toBeNull();
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/7/annotate'));
  });

  it('removes the entry and the pill with the last one when Dismiss is pressed', async () => {
    const { manager } = frame(landAll);
    manager.start('7', video(8), { jobName: 'Street-cam north' });
    await waitFor(() => expect(manager.get('7')?.phase).toBe('done'));
    await userEvent.click(pill());
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Uploads:/ })).toBeNull());
  });

  it('shows the pill but keeps the panel closed when a new upload starts after the last entry was dismissed', async () => {
    const { manager } = frame(landAll);
    manager.start('7', video(8), { jobName: 'Street-cam north' });
    await waitFor(() => expect(manager.get('7')?.phase).toBe('done'));
    await userEvent.click(pill());
    expect(screen.getByRole('region', { name: 'Your uploads' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Uploads:/ })).toBeNull());
    manager.start('8', video(8), { jobName: 'Loading dock B' });
    await waitFor(() => expect(pill()).toBeInTheDocument());
    expect(screen.queryByRole('region', { name: 'Your uploads' })).toBeNull();
    expect(pill()).toHaveAttribute('aria-expanded', 'false');
  });

  it('resumes the upload when Try again is pressed', async () => {
    let attempts = 0;
    const { manager } = frame(async () => {
      attempts += 1;
      if (attempts === 1) throw new UploadHttpError(400, 'Could not reach the server. Check your connection and try again.', { code: 'upload.probe_failed' });
    });
    manager.start('7', video(4), { jobName: 'Street-cam north' });
    await waitFor(() => expect(pill()).toHaveAttribute('aria-label', 'Uploads: one failed'));
    await userEvent.click(pill());
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(pill()).not.toHaveAttribute('aria-label', 'Uploads: one failed'));
    expect(attempts).toBe(2);
  });

  it('opens the New job dialog with the refused job\'s name and labels when Start again is pressed', async () => {
    const { manager } = frame(codecRefusal);
    manager.start('7', video(8), { jobName: 'Street-cam north', labels: [{ name: 'car', color: '#2563eb' }], ownsEmptyJob: true });
    await waitFor(() => expect(pill()).toHaveAttribute('aria-label', 'Uploads: one failed'));
    await userEvent.click(pill());
    await userEvent.click(screen.getByRole('button', { name: 'Start again' }));
    const dialog = await screen.findByRole('dialog', { name: 'New job' });
    expect(within(dialog).getByLabelText('Job name')).toHaveValue('Street-cam north');
    expect(within(dialog).getByLabelText('Class name 1')).toHaveValue('car');
    // The refused entry is gone as soon as the dialog is asked for: the dialog makes the new job.
    await waitFor(() => expect(manager.get('7')).toBeUndefined());
  });
});