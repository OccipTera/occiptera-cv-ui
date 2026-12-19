import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { ServicesProvider } from '@/app/services.tsx';
import { noAuth } from '@/shared/api/auth.ts';
import { createApi } from '@/shared/api/client.ts';
import { json, mockApi } from '@/test/mockApi.ts';
import { UploadCancelled, type UploadDeps } from './blockUploader.ts';
import { ContinueUpload, timeLeftText } from './ContinueUpload.tsx';
import { UploadManagerProvider } from './UploadManagerProvider.tsx';
import { createUploadManager } from './uploadManager.ts';

const TICKET = { uploadId: 'u1', expiresAt: '', blockSizeBytes: 4, maxConcurrency: 1, sizeBytes: 8, resumed: false };

function panel(putBlock: UploadDeps['putBlock']) {
  const mock = mockApi();
  mock.on('POST', '/api/v1/jobs/:id/video-uploads', () => json(TICKET, 201));
  mock.on('POST', '/api/v1/jobs/:id/video-uploads/:upload/complete', () => ({ uploadId: 'u1', status: 'ready' }));
  mock.on('DELETE', '/api/v1/jobs/:id/video-uploads/:upload', () => new Response(null, { status: 204 }));
  const api = createApi({ baseUrl: 'http://api.test', fetch: mock.fetch as typeof fetch });
  const queryClient = new QueryClient();
  const manager = createUploadManager({ api, auth: noAuth, deps: { putBlock }, queryClient });
  const services = { api, config: { apiBaseUrl: 'http://api.test' }, auth: noAuth, session: null };
  render(
    <ServicesProvider services={services}>
      <QueryClientProvider client={queryClient}>
        <UploadManagerProvider manager={manager}>
          <ContinueUpload jobId="7" jobName="Street" />
        </UploadManagerProvider>
      </QueryClientProvider>
    </ServicesProvider>,
  );
  return { manager, mock };
}

const video = () => new File(['12345678'], 'clip.mp4', { type: 'video/mp4' });

describe('the "no video yet" panel', () => {
  it('words the time left', () => {
    expect(timeLeftText(30)).toBe('less than a minute left');
    expect(timeLeftText(12 * 60)).toBe('about 12 min left');
  });

  it('is today\'s panel when this tab has no upload for the job', () => {
    panel(async () => undefined);
    expect(screen.getByRole('heading', { name: 'This job has no video yet' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Choose the video' })).toBeInTheDocument();
  });

  it('follows an upload: progress, Cancel upload, and the note that it carries on', async () => {
    const { manager } = panel((_id, _index, _body, _onBytes, signal) => new Promise<void>((_resolve, reject) => signal.addEventListener('abort', () => reject(new UploadCancelled()))));
    await userEvent.upload(screen.getByTestId('continue-picker'), video());
    expect(await screen.findByRole('heading', { name: 'Uploading the video' })).toBeInTheDocument();
    expect(screen.getByText('You can leave this page; the upload carries on while this tab is open.')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel upload' }));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(manager.get('7')).toBeUndefined();
    expect(screen.getByRole('heading', { name: 'This job has no video yet' })).toBeInTheDocument();
  });

  it('shows the checking state while the server checks the video', async () => {
    const { manager } = panel(async (_id, _index, _body, onBytes) => onBytes(4));
    manager.start('7', video(), { jobName: 'Street' });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    // complete answered "ready" at once, so the entry is done and the panel shows the check state until the page swaps it.
    expect(await screen.findByRole('heading', { name: 'Checking the video…' })).toBeInTheDocument();
  });

  it('after a failure keeps the file: The upload stopped, Try again resumes, Choose a different file picks another', async () => {
    let fail = true;
    const { manager, mock } = panel(async (_id, _index, _body, onBytes) => {
      if (fail) throw new TypeError('network');
      onBytes(4);
    });
    manager.start('7', video(), { jobName: 'Street' });
    expect(await screen.findByRole('heading', { name: 'The upload stopped' }, { timeout: 15000 })).toBeInTheDocument();
    expect(screen.getByText(/clip\.mp4/)).toBeInTheDocument();
    expect(within(screen.getByLabelText('Continue the upload')).getByRole('alert')).toHaveTextContent('Could not reach the server. Check your connection and try again.');
    expect(screen.getByRole('button', { name: 'Choose a different file' })).toBeInTheDocument();
    fail = false;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'Checking the video…' })).toBeInTheDocument();
    // The file was not picked again, and no job was made or removed.
    expect(mock.calls.filter((c) => c.method === 'POST' && c.url.pathname === '/api/v1/jobs')).toHaveLength(0);
    expect(mock.calls.filter((c) => c.method === 'DELETE' && c.url.pathname === '/api/v1/jobs/7')).toHaveLength(0);
  }, 30000);
});
