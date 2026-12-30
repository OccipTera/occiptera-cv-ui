import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '@/app/queryClient.ts';
import { ServicesProvider } from '@/app/services.tsx';
import { noAuth } from '@/shared/api/auth.ts';
import { createApi } from '@/shared/api/client.ts';
import { mockApi } from '@/test/mockApi.ts';
import { card, renderApp } from '@/test/renderApp.tsx';
import { SourcePicker } from './SourcePicker.tsx';

const PATH = '/models/train-a/try';

function jobsServer(pages: Array<{ items: Array<Record<string, unknown>>; nextCursor?: string | null }>) {
  const mock = mockApi();
  mock.on('GET', '/api/v1/models/:id', () => ({ runId: 'train-a', modelId: 'yolo26n', status: 'COMPLETED', hasWeights: true, datasetId: 'ds_1', datasetName: 'Street', versionId: 'dsv_2', versionName: 'v2' }));
  mock.on('GET', '/api/v1/jobs', (request) => {
    const cursor = new URL(request.url).searchParams.get('cursor');
    const page = cursor ? pages[1]! : pages[0]!;
    return { items: page.items, total: pages.reduce((sum, p) => sum + p.items.length, 0), nextCursor: page.nextCursor ?? null };
  });
  return { mock };
}

const video = (jobId: string, name: string) => card({ jobId, name, videoFile: `${name}.mp4`, createdAt: '2026-12-27T00:00:00+00:00' });

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the source picker', () => {
  it('lists the user\'s videos as radios, highlights the chosen one and moves the pick with the arrow keys', async () => {
    await renderApp(PATH, jobsServer([{ items: [video('1001', 'Forklift aisle'), video('1002', 'Loading bay')] }]).mock);
    const rows = within(await screen.findByRole('radiogroup', { name: 'A video you have' })).getAllByRole('radio');
    expect(rows).toHaveLength(2);
    // The first video stands in for the choice until the person picks one.
    expect(rows[0]).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(rows[1]!);
    expect(rows[1]).toHaveAttribute('aria-checked', 'true');
    expect(rows[0]).toHaveAttribute('aria-checked', 'false');
    rows[1]!.focus();
    await userEvent.keyboard('{ArrowUp}');
    await waitFor(() => expect(rows[0]).toHaveAttribute('aria-checked', 'true'));
  });

  it('loads the next page of videos on demand', async () => {
    const s = jobsServer([
      { items: [video('1001', 'Forklift aisle')], nextCursor: 'c2' },
      { items: [video('1002', 'Loading bay')] },
    ]);
    await renderApp(PATH, s.mock);
    const group = await screen.findByRole('radiogroup', { name: 'A video you have' });
    expect(within(group).getAllByRole('radio')).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Show more' }));
    await waitFor(() => expect(within(group).getAllByRole('radio')).toHaveLength(2));
  });

  it('shows the empty state and opens the try upload dialog from Upload a new video', async () => {
    await renderApp(PATH, jobsServer([{ items: [] }]).mock);
    expect(await screen.findByText('You have no video yet.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Upload a new video' }));
    const dialog = await screen.findByRole('dialog', { name: 'Upload a video to try a model' });
    expect(within(dialog).getByRole('button', { name: 'Upload' })).toBeInTheDocument();
  });

  it('refuses a picture over 10 MB before anything is sent', async () => {
    const fetchStub = vi.fn();
    vi.stubGlobal('fetch', fetchStub);
    await renderApp(PATH, jobsServer([{ items: [] }]).mock);
    await userEvent.click(await screen.findByRole('radio', { name: 'An image' }));
    await userEvent.upload(screen.getByLabelText('Picture file'), new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'big.jpg', { type: 'image/jpeg' }));
    expect(await screen.findByText('The picture is larger than 10 MB.')).toBeInTheDocument();
    expect(fetchStub).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Run the model' })).toBeDisabled();
    vi.unstubAllGlobals();
  });

  it('refuses a file that is not a JPEG or PNG', async () => {
    const fetchStub = vi.fn();
    vi.stubGlobal('fetch', fetchStub);
    // user-event would drop a file the input's accept does not allow before the picker ever sees it.
    const user = userEvent.setup({ applyAccept: false });
    await renderApp(PATH, jobsServer([{ items: [] }]).mock);
    await user.click(await screen.findByRole('radio', { name: 'An image' }));
    await user.upload(screen.getByLabelText('Picture file'), new File(['x'], 'notes.txt', { type: 'text/plain' }));
    expect(await screen.findByText('Choose a JPEG or PNG picture.')).toBeInTheDocument();
    expect(fetchStub).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('shows the chosen picture\'s name and size, and removes it on request', async () => {
    await renderApp(PATH, jobsServer([{ items: [] }]).mock);
    await userEvent.click(await screen.findByRole('radio', { name: 'An image' }));
    await userEvent.upload(screen.getByLabelText('Picture file'), new File([new Uint8Array(1024 * 1024)], 'aisle-4-camera.jpg', { type: 'image/jpeg' }));
    expect(await screen.findByText('aisle-4-camera.jpg')).toBeInTheDocument();
    expect(screen.getByText('1 MB')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Run the model' })).toBeEnabled();
    await userEvent.click(screen.getByRole('button', { name: 'Remove the image' }));
    expect(screen.queryByText('aisle-4-camera.jpg')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Run the model' })).toBeDisabled();
  });

  it('keeps the preview URL live while the picture is shown, even under StrictMode, and frees it on removal', async () => {
    const created: string[] = [];
    const revoked: string[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
      const url = `blob:preview-${created.length}`;
      created.push(url);
      return url;
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url: string) => {
      revoked.push(url);
    });
    const mock = mockApi();
    mock.on('GET', '/api/v1/jobs', () => ({ items: [], total: 0, nextCursor: null }));
    const api = createApi({ baseUrl: 'http://api.test', fetch: mock.fetch as typeof fetch });
    const queryClient = createQueryClient();
    queryClient.setDefaultOptions({ queries: { retry: false, staleTime: 0 } });
    const file = new File([new Uint8Array(1024)], 'aisle.jpg', { type: 'image/jpeg' });
    function Harness() {
      const [chosen, setChosen] = useState<File | null>(file);
      return <SourcePicker sourceType="image" onSourceType={() => {}} videoJobId={null} onVideoJob={() => {}} imageFile={chosen} onImageFile={setChosen} />;
    }
    const view = render(
      <StrictMode>
        <ServicesProvider services={{ api, config: { apiBaseUrl: 'http://api.test' }, auth: noAuth, session: null }}>
          <QueryClientProvider client={queryClient}>
            <Harness />
          </QueryClientProvider>
        </ServicesProvider>
      </StrictMode>,
    );
    await waitFor(() => expect(view.container.querySelector('img.try-thumb')).not.toBeNull());
    const src = view.container.querySelector('img.try-thumb')!.getAttribute('src');
    expect(src).toMatch(/^blob:/);
    expect(revoked).not.toContain(src);
    await userEvent.click(screen.getByRole('button', { name: 'Remove the image' }));
    expect(revoked).toContain(src);
  });
});