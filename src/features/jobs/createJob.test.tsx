import { createBrowserHistory } from '@tanstack/react-router';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UploadHttpError, type UploadDeps } from '@/features/uploads/blockUploader.ts';
import { json, mockApi, type MockApi } from '@/test/mockApi.ts';
import { card, renderApp } from '@/test/renderApp.tsx';
import { readVideoPoster } from '../uploads/videoPoster.ts';
import { QueryClientProvider } from '@tanstack/react-query';
import { RouterContextProvider } from '@tanstack/react-router';
import { render } from '@testing-library/react';
import { UploadManagerProvider } from '@/features/uploads/UploadManagerProvider.tsx';
import { ServicesProvider } from '@/app/services.tsx';
import { noAuth } from '@/shared/api/auth.ts';
import { createApi } from '@/shared/api/client.ts';
import { CreateJobDialog, validateNewJob } from './CreateJobDialog.tsx';

// The poster frame is best effort: the dialog falls back to the icon when none is read.
vi.mock('../uploads/videoPoster.ts', () => ({ readVideoPoster: vi.fn(() => Promise.resolve<string | null>(null)) }));

/** A video element that reports the given length and pixel size as soon as its source is set. */
function longVideo(duration: number, width: number, height: number): HTMLVideoElement {
  const element = {
    preload: '',
    onloadedmetadata: null as (() => void) | null,
    onerror: null as (() => void) | null,
    duration,
    videoWidth: width,
    videoHeight: height,
    set src(_value: string) {
      queueMicrotask(() => element.onloadedmetadata?.());
    },
    get src(): string {
      return '';
    },
    removeAttribute: () => undefined,
    load: () => undefined,
  };
  return element as unknown as HTMLVideoElement;
}

afterEach(() => {
  vi.restoreAllMocks();
});

const TICKET = {
  uploadId: 'u1', expiresAt: '', blockSizeBytes: 4, maxConcurrency: 2,
  sizeBytes: 8, resumed: false,
};

/** A fake API for the block traffic: the block PUTs succeed or fail as the test says. */
function storage(over: { failBlocks?: number } = {}) {
  let failures = over.failBlocks ?? 0;
  const putBlocks: number[] = [];
  const putBlock: UploadDeps['putBlock'] = async (_uploadId, index, _body, onBytes) => {
    if (failures > 0) {
      failures -= 1;
      throw new Error('network');
    }
    onBytes(4);
    putBlocks.push(index);
  };
  return { options: { putBlock }, putBlocks };
}

function uploadApi(mock: MockApi, verdicts: Array<Record<string, unknown>> = [{ uploadId: 'u1', status: 'ready' }]) {
  mock.on('GET', '/api/v1/jobs', () => ({ items: [], total: 0, nextCursor: null }));
  mock.on('POST', '/api/v1/jobs', () => json({ jobId: '2001', status: 'QUEUED', draft: true, objectsCount: 0 }, 201));
  mock.on('GET', '/api/v1/jobs/:id', () => ({ job: { jobId: '2001', videoFile: 'clip.mp4' }, workflow: { steps: { annotate: 'available' }, unlockedUpTo: 'annotate' } }));
  mock.on('POST', '/api/v1/jobs/:id/video-uploads', () => json(TICKET, 201));
  mock.on('POST', '/api/v1/jobs/:id/video-uploads/:upload/complete', () => ({ uploadId: 'u1', status: 'probing' }));
  mock.on('GET', '/api/v1/jobs/:id/video-uploads/:upload', () => verdicts.shift() ?? { uploadId: 'u1', status: 'ready' });
  mock.on('DELETE', '/api/v1/jobs/:id/video-uploads/:upload', () => new Response(null, { status: 204 }));
}

const video = () => new File(['12345678'], 'clip.mp4', { type: 'video/mp4' });

/** The New job button is in the sidebar; the dialog it opens is titled "New job". The name is filled in: creating a job needs one. */
async function openDialog(mock: MockApi, options: ReturnType<typeof storage>['options']) {
  const view = await renderApp('/jobs', mock, { uploads: options });
  await userEvent.click(await screen.findByRole('button', { name: 'New job' }));
  await screen.findByRole('dialog', { name: 'New job' });
  await userEvent.type(screen.getByLabelText('Job name'), 'Test job');
  return view;
}

/** The Try page's light upload dialog: its "Upload a new video" button opens it, titled "Upload a video to try a model". */
async function openTryDialog(mock: MockApi) {
  mock.on('GET', '/api/v1/models/:id', () => ({ runId: 'train-a', modelId: 'yolo26n', status: 'COMPLETED', hasWeights: true, datasetId: 'ds_1', datasetName: 'Street', versionId: 'dsv_2', versionName: 'v2' }));
  await renderApp('/models/train-a/try', mock);
  await userEvent.click(await screen.findByRole('button', { name: 'Upload a new video' }));
  return screen.findByRole('dialog', { name: 'Upload a video to try a model' });
}

describe('the upload hints and the limits', () => {
  it('says what is accepted in the dialog and on the home upload tile', async () => {
    const mock = mockApi();
    uploadApi(mock);
    mock.on('GET', '/api/v1/datasets', () => ({ items: [] }));
    mock.on('GET', '/api/v1/models', () => []);
    mock.on('GET', '/api/v1/me/notifications', () => ({ items: [], unreadCount: 0, nextCursor: null }));
    await renderApp('/', mock);
    await screen.findByRole('heading', { level: 1, name: 'Video annotation projects' });
    expect(screen.getByText('MP4, MOV or WebM, up to 20 GB. Tested up to 60 minutes at 4K, 60 fps.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'New job' }));
    const dialog = await screen.findByRole('dialog', { name: 'New job' });
    expect(within(dialog).getByText('MP4, MOV or WebM, up to 20 GB. Tested up to 60 minutes at 4K, 60 fps.')).toBeInTheDocument();
  });

  it('refuses a file over the limit with the size, and drops the chosen file', async () => {
    const mock = mockApi();
    uploadApi(mock);
    mock.on('POST', '/api/v1/jobs/:id/video-uploads', () => json({ code: 'upload.too_large', detail: 'The video is too large.' }, 413));
    mock.on('DELETE', '/api/v1/jobs/:id', () => ({ orphanedArtifacts: [] }));
    mock.on('GET', '/api/v1/me/notifications', () => ({ items: [], unreadCount: 0, nextCursor: null }));
    mock.on('GET', '/api/v1/datasets', () => ({ items: [] }));
    mock.on('GET', '/api/v1/models', () => []);
    await renderApp('/', mock);
    await screen.findByRole('heading', { level: 1, name: 'Video annotation projects' });
    await userEvent.click(screen.getByRole('button', { name: 'New job' }));
    await screen.findByRole('dialog', { name: 'New job' });
    await userEvent.type(screen.getByLabelText('Job name'), 'Test job');
    await userEvent.click(screen.getByRole('button', { name: 'Add label' }));
    await userEvent.type(screen.getByLabelText('Class name 1'), 'Car');
    // A file the server refuses for size: its size is what the message quotes (39 GB, like the owner's).
    const big = new File(['x'], 'big.mp4', { type: 'video/mp4' });
    Object.defineProperty(big, 'size', { value: 39 * 1024 ** 3 });
    await userEvent.upload(screen.getByLabelText('Video file'), big);
    await userEvent.click(screen.getByRole('button', { name: 'Create & start' }));
    expect(await screen.findByText(/This file is 39\.0 GB\. The most we accept is 20 GB\. Split or trim the recording, then upload the parts as separate jobs\./, {}, { timeout: 5000 })).toBeInTheDocument();
    // The refused file's row is gone: the person must pick a smaller one, and the empty job is removed.
    expect(screen.queryByText(/big\.mp4/)).toBeNull();
    await waitFor(() => expect(mock.calls.some((c) => c.method === 'DELETE' && c.url.pathname === '/api/v1/jobs/2001')).toBe(true), { timeout: 5000 });
  }, 20000);

  it('notes a video longer than the tested hour, and resets the note for a new file', async () => {
    const mock = mockApi();
    uploadApi(mock);
    // The chosen video reports a length beyond the tested hour.
    const longNote = 'Longer than we test for (60 minutes). It will work, but may take a while.';
    const realCreate = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((name: string) =>
      name === 'video' ? longVideo(7200, 1920, 1080) : realCreate(name),
    );
    mock.on('GET', '/api/v1/me/notifications', () => ({ items: [], unreadCount: 0, nextCursor: null }));
    mock.on('GET', '/api/v1/datasets', () => ({ items: [] }));
    mock.on('GET', '/api/v1/models', () => []);
    await renderApp('/', mock);
    await screen.findByRole('heading', { level: 1, name: 'Video annotation projects' });
    await userEvent.click(screen.getByRole('button', { name: 'New job' }));
    await screen.findByRole('dialog', { name: 'New job' });
    await userEvent.click(screen.getByRole('button', { name: 'Add label' }));
    await userEvent.type(screen.getByLabelText('Class name 1'), 'Car');
    await userEvent.upload(screen.getByLabelText('Video file'), new File(['x'], 'long.mp4', { type: 'video/mp4' }));
    expect(await screen.findByText(longNote, {}, { timeout: 5000 })).toBeInTheDocument();
    // A newly chosen file resets the note.
    vi.spyOn(document, 'createElement').mockImplementation((name: string) =>
      name === 'video' ? longVideo(60, 1920, 1080) : realCreate(name),
    );
    await userEvent.upload(screen.getByLabelText('Video file'), new File(['x'], 'short.mp4', { type: 'video/mp4' }));
    await waitFor(() => expect(screen.queryByText(longNote)).toBeNull(), { timeout: 5000 });
  });
});

describe('the chosen video\'s thumbnail', () => {
  it('shows the poster frame when a frame is read, and it is gone after Remove', async () => {
    const mock = mockApi();
    uploadApi(mock);
    vi.mocked(readVideoPoster).mockResolvedValue('data:image/jpeg;base64,POSTER');
    await openDialog(mock, storage().options);
    await userEvent.upload(screen.getByLabelText('Video file'), video());
    await waitFor(() => expect(document.querySelector('img.create-job-video-thumb')).not.toBeNull(), { timeout: 5000 });
    expect(document.querySelector('img.create-job-video-thumb')).toHaveAttribute('src', 'data:image/jpeg;base64,POSTER');
    // Remove takes the thumbnail away with the file row it sits in.
    await userEvent.click(screen.getByRole('button', { name: 'Remove video' }));
    await waitFor(() => expect(document.querySelector('img.create-job-video-thumb')).toBeNull(), { timeout: 5000 });
    expect(screen.queryByText(/clip\.mp4/)).toBeNull();
  });

  it('falls back to the icon when no frame is read', async () => {
    const mock = mockApi();
    uploadApi(mock);
    vi.mocked(readVideoPoster).mockResolvedValue(null);
    await openDialog(mock, storage().options);
    await userEvent.upload(screen.getByLabelText('Video file'), video());
    await waitFor(() => expect(screen.getByText(/clip\.mp4/)).toBeInTheDocument(), { timeout: 5000 });
    expect(document.querySelector('img.create-job-video-thumb')).toBeNull();
    expect(document.querySelector('svg.create-job-video-thumb')).not.toBeNull();
  });
});

describe('the rules for a new job', () => {
  it('needs a job name, a label, a name on every label, unique names, and a video', () => {
    const file = video();
    expect(validateNewJob('', [], file).name).toBe('Give the job a name.');
    expect(validateNewJob('   ', [], file).name).toBe('Give the job a name.');
    expect(validateNewJob('x'.repeat(81), [], file).name).toBe('The job name can be at most 80 characters.');
    expect(validateNewJob('x'.repeat(80), [], file).name).toBeUndefined();
    expect(validateNewJob('Street cars', [], file).labels).toBe('Add at least one label.');
    expect(validateNewJob('Street cars', [{ name: ' ' }], file).labels).toBe('Every label needs a name.');
    expect(validateNewJob('Street cars', [{ name: 'Car' }, { name: 'car ' }], file).labels).toBe('Label names must be unique.');
    expect(validateNewJob('Street cars', [{ name: 'Car' }], null).video).toBe('Attach a video to create the job.');
    expect(validateNewJob('Street cars', [{ name: 'Car' }, { name: 'Bus' }], file)).toEqual({});
  });
});

describe('creating a job', () => {
  it('creates the job, closes once the server accepted the upload, and stays on the page', async () => {
    const mock = mockApi();
    uploadApi(mock);
    const store = storage();
    const { router } = await openDialog(mock, store.options);

    await userEvent.click(screen.getByRole('button', { name: 'Add label' }));
    await userEvent.type(screen.getByLabelText('Class name 1'), 'Car');
    await userEvent.upload(screen.getByLabelText('Video file'), video());
    await userEvent.click(screen.getByRole('button', { name: 'Create & start' }));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'New job' })).toBeNull(), { timeout: 4000 });
    // No navigation: the person stays where they were, and is told where the progress is.
    expect(router.state.location.pathname).toBe('/jobs');
    expect(await screen.findByText('Upload started. You can keep working; progress is in the top bar.')).toBeInTheDocument();
    // The upload carries on in the background: both blocks are sent.
    await waitFor(() => expect(store.putBlocks.sort()).toEqual([0, 1]), { timeout: 4000 }); // 8 bytes in 4-byte blocks
    expect(mock.callsTo('/api/v1/jobs').filter((c) => c.method === 'POST')).toHaveLength(1);
  });

  it('sends the label names and colours with the new job', async () => {
    const mock = mockApi();
    uploadApi(mock);
    let body: unknown;
    mock.on('POST', '/api/v1/jobs', async (request) => {
      body = await request.json();
      return json({ jobId: '2001', status: 'QUEUED', draft: true, objectsCount: 0 }, 201);
    });
    await openDialog(mock, storage().options);
    await userEvent.click(screen.getByRole('button', { name: 'Add label' }));
    await userEvent.type(screen.getByLabelText('Class name 1'), '  Car ');
    await userEvent.upload(screen.getByLabelText('Video file'), video());
    await userEvent.click(screen.getByRole('button', { name: 'Create & start' }));
    await waitFor(() => expect(body).toBeTruthy(), { timeout: 4000 });
    expect(body).toEqual({ name: 'Test job', classes: [{ name: 'Car', color: '#ef4444' }] });
  });

  it('sends the trimmed job name with the new job', async () => {
    const mock = mockApi();
    uploadApi(mock);
    let body: unknown;
    mock.on('POST', '/api/v1/jobs', async (request) => {
      body = await request.json();
      return json({ jobId: '2001', status: 'QUEUED', draft: true, objectsCount: 0 }, 201);
    });
    await openDialog(mock, storage().options);
    await userEvent.clear(screen.getByLabelText('Job name'));
    await userEvent.type(screen.getByLabelText('Job name'), '  Street cars  ');
    await userEvent.click(screen.getByRole('button', { name: 'Add label' }));
    await userEvent.type(screen.getByLabelText('Class name 1'), 'Car');
    await userEvent.upload(screen.getByLabelText('Video file'), video());
    await userEvent.click(screen.getByRole('button', { name: 'Create & start' }));
    await waitFor(() => expect(body).toBeTruthy(), { timeout: 4000 });
    expect(body).toEqual({ name: 'Street cars', classes: [{ name: 'Car', color: '#ef4444' }] });
  });

  it('blocks Create and sends nothing while the job name is empty or over the limit', async () => {
    const mock = mockApi();
    uploadApi(mock);
    await openDialog(mock, storage().options);
    await userEvent.click(screen.getByRole('button', { name: 'Add label' }));
    await userEvent.type(screen.getByLabelText('Class name 1'), 'Car');
    await userEvent.upload(screen.getByLabelText('Video file'), video());
    // Empty name: the message shows under the field and no job is made.
    await userEvent.clear(screen.getByLabelText('Job name'));
    await userEvent.click(screen.getByRole('button', { name: 'Create & start' }));
    expect(await screen.findByText(/Give the job a name\./)).toBeInTheDocument();
    expect(screen.getByLabelText('Job name')).toHaveAttribute('aria-invalid', 'true');
    expect(mock.callsTo('/api/v1/jobs').filter((c) => c.method === 'POST')).toHaveLength(0);
    // Whitespace only is the same as empty.
    await userEvent.type(screen.getByLabelText('Job name'), '   ');
    await userEvent.click(screen.getByRole('button', { name: 'Create & start' }));
    expect(await screen.findByText(/Give the job a name\./)).toBeInTheDocument();
    expect(mock.callsTo('/api/v1/jobs').filter((c) => c.method === 'POST')).toHaveLength(0);
    // Over the limit: the length message shows and still no job is made.
    await userEvent.clear(screen.getByLabelText('Job name'));
    await userEvent.type(screen.getByLabelText('Job name'), 'x'.repeat(81));
    await userEvent.click(screen.getByRole('button', { name: 'Create & start' }));
    expect(await screen.findByText(/The job name can be at most 80 characters\./)).toBeInTheDocument();
    expect(mock.callsTo('/api/v1/jobs').filter((c) => c.method === 'POST')).toHaveLength(0);
    // Exactly 80 characters is accepted: the job is made.
    await userEvent.clear(screen.getByLabelText('Job name'));
    await userEvent.type(screen.getByLabelText('Job name'), 'x'.repeat(80));
    await userEvent.click(screen.getByRole('button', { name: 'Create & start' }));
    await waitFor(() => expect(mock.callsTo('/api/v1/jobs').filter((c) => c.method === 'POST')).toHaveLength(1), { timeout: 4000 });
  });

  it('stops with a message and creates nothing when the form is incomplete', async () => {
    const mock = mockApi();
    uploadApi(mock);
    await openDialog(mock, storage().options);
    expect(screen.getByText(/Add a label for each kind of object you will box/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Create & start' }));
    expect(await screen.findByText(/Add at least one label\./)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Add label' }));
    await userEvent.click(screen.getByRole('button', { name: 'Create & start' }));
    expect(await screen.findByText(/Every label needs a name\./)).toBeInTheDocument();
    expect(screen.getByText(/Attach a video to create the job\./)).toBeInTheDocument();
    expect(mock.callsTo('/api/v1/jobs').filter((c) => c.method === 'POST')).toHaveLength(0);
  });

  it('refuses a file that is not a video as soon as it is chosen, and makes no job', async () => {
    const mock = mockApi();
    uploadApi(mock);
    await openDialog(mock, storage().options);
    await userEvent.click(screen.getByRole('button', { name: 'Add label' }));
    await userEvent.type(screen.getByLabelText('Class name 1'), 'Car');
    // The picker's accept attribute lets a video MIME through, but the name says it is not a video.
    await userEvent.upload(screen.getByLabelText('Video file'), new File(['x'], 'notes.txt', { type: 'video/mp4' }));
    expect(await screen.findByText(/That file type is not supported/)).toBeInTheDocument();
    expect(screen.queryByText(/notes\.txt/)).toBeNull();
    // Nothing was created: the form still asks for a video and no job exists.
    await userEvent.click(screen.getByRole('button', { name: 'Create & start' }));
    expect(await screen.findByText(/Attach a video to create the job\./)).toBeInTheDocument();
    expect(mock.callsTo('/api/v1/jobs').filter((c) => c.method === 'POST')).toHaveLength(0);
  });

  it('removes the empty job when the video check refuses the file after the dialog closed', async () => {
    const mock = mockApi();
    uploadApi(mock, [{ uploadId: 'u1', status: 'rejected', reasonCode: 'upload.invalid_codec', reason: 'That video format is not supported.' }]);
    mock.on('DELETE', '/api/v1/jobs/:id', () => ({ orphanedArtifacts: [] }));
    const { router } = await openDialog(mock, storage().options);
    await userEvent.click(screen.getByRole('button', { name: 'Add label' }));
    await userEvent.type(screen.getByLabelText('Class name 1'), 'Car');
    await userEvent.upload(screen.getByLabelText('Video file'), video());
    await userEvent.click(screen.getByRole('button', { name: 'Create & start' }));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'New job' })).toBeNull(), { timeout: 4000 });
    await waitFor(() => expect(mock.calls.some((c) => c.method === 'DELETE' && c.url.pathname === '/api/v1/jobs/2001')).toBe(true), { timeout: 5000 });
    expect(router.state.location.pathname).toBe('/jobs');
  });

  it('shows what the server refuses at once in the dialog, with the form intact, and removes the empty job', async () => {
    const mock = mockApi();
    uploadApi(mock);
    mock.on('POST', '/api/v1/jobs/:id/video-uploads', () => json({ code: 'upload.invalid_codec', detail: 'That video format is not supported.' }, 415));
    mock.on('DELETE', '/api/v1/jobs/:id', () => ({ orphanedArtifacts: [] }));
    await openDialog(mock, storage().options);
    await userEvent.click(screen.getByRole('button', { name: 'Add label' }));
    await userEvent.type(screen.getByLabelText('Class name 1'), 'Car');
    await userEvent.upload(screen.getByLabelText('Video file'), video());
    await userEvent.click(screen.getByRole('button', { name: 'Create & start' }));

    expect(await screen.findByText(/That video format is not supported\./, {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'New job' })).toBeInTheDocument();
    // The refused file is gone, the name and label stay, the empty job is removed and nothing offers "Try again".
    expect(screen.queryByText(/clip\.mp4/)).toBeNull();
    expect(screen.getByLabelText('Job name')).toHaveValue('Test job');
    expect(screen.getByLabelText('Class name 1')).toHaveValue('Car');
    await waitFor(() => expect(mock.calls.some((c) => c.method === 'DELETE' && c.url.pathname === '/api/v1/jobs/2001')).toBe(true), { timeout: 5000 });
    expect(screen.getByLabelText('Class name 1')).not.toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Create & start' })).toBeInTheDocument();
  });

  it.each(['upload.too_long', 'upload.too_many_frames', 'media.bad_index', 'upload.invalid_container', 'upload.too_large_dimensions'])('removes the empty job when the video check refuses it as %s', async (reasonCode) => {
    const mock = mockApi();
    uploadApi(mock, [{ uploadId: 'u1', status: 'rejected', reasonCode, reason: 'The video is not accepted.' }]);
    mock.on('DELETE', '/api/v1/jobs/:id', () => ({ orphanedArtifacts: [] }));
    await openDialog(mock, storage().options);
    await userEvent.click(screen.getByRole('button', { name: 'Add label' }));
    await userEvent.type(screen.getByLabelText('Class name 1'), 'Car');
    await userEvent.upload(screen.getByLabelText('Video file'), video());
    await userEvent.click(screen.getByRole('button', { name: 'Create & start' }));
    await waitFor(() => expect(mock.calls.some((c) => c.method === 'DELETE' && c.url.pathname === '/api/v1/jobs/2001')).toBe(true), { timeout: 5000 });
    expect(screen.queryByText(/clip\.mp4/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('the removed job leaves the list even when the delete is slow', async () => {
    const mock = mockApi();
    uploadApi(mock);
    mock.on('POST', '/api/v1/jobs/:id/video-uploads', () => json({ code: 'upload.invalid_codec', detail: 'That video format is not supported.' }, 415));
    let jobs: Array<ReturnType<typeof card>> = [];
    mock.on('GET', '/api/v1/jobs', () => ({ items: jobs, total: jobs.length, nextCursor: null }));
    mock.on('POST', '/api/v1/jobs', () => {
      jobs = [card({ jobId: '2001', videoFile: 'clip.mp4' })];
      return json({ jobId: '2001', status: 'QUEUED', draft: true, objectsCount: 0 }, 201);
    });
    let releaseDelete!: () => void;
    const deleteGate = new Promise<void>((resolve) => { releaseDelete = resolve; });
    mock.on('DELETE', '/api/v1/jobs/:id', async () => {
      await deleteGate;
      jobs = [];
      return { orphanedArtifacts: [] };
    });
    const store = storage();
    await openDialog(mock, store.options);
    await userEvent.click(screen.getByRole('button', { name: 'Add label' }));
    await userEvent.type(screen.getByLabelText('Class name 1'), 'Car');
    await userEvent.upload(screen.getByLabelText('Video file'), video());
    await userEvent.click(screen.getByRole('button', { name: 'Create & start' }));
    // The refusal shows; the job is in the list because the first refetch happened before the slow DELETE answered.
    expect(await screen.findByText(/That video format is not supported\./, {}, { timeout: 5000 })).toBeInTheDocument();
    expect(await screen.findByRole('row', { name: /clip/ })).toBeInTheDocument();
    // There is no job any more, so the footer button reads "Cancel"; the label makes the form dirty, so it asks.
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    const question = await screen.findByRole('dialog', { name: 'Discard this new job?' });
    await userEvent.click(within(question).getByRole('button', { name: 'Discard' }));
    releaseDelete();
    await waitFor(() => expect(screen.queryByRole('row', { name: /clip/ })).toBeNull(), { timeout: 5000 });
  });

  it('says so when the empty job cannot be removed', async () => {
    const mock = mockApi();
    uploadApi(mock, [{ uploadId: 'u1', status: 'rejected', reasonCode: 'upload.invalid_codec', reason: 'That video format is not supported.' }]);
    mock.on('DELETE', '/api/v1/jobs/:id', () => json({ code: 'server.error', detail: 'x' }, 500));
    await openDialog(mock, storage().options);
    await userEvent.click(screen.getByRole('button', { name: 'Add label' }));
    await userEvent.type(screen.getByLabelText('Class name 1'), 'Car');
    await userEvent.upload(screen.getByLabelText('Video file'), video());
    await userEvent.click(screen.getByRole('button', { name: 'Create & start' }));
    expect(await screen.findByText('The empty job could not be removed. You can delete it from the jobs list.', {}, { timeout: 5000 })).toBeInTheDocument();
  });

  it('says the upload failed because of a server error, quoting the trace id', async () => {
    const mock = mockApi();
    uploadApi(mock);
    mock.on('POST', '/api/v1/jobs/:id/video-uploads', () =>
      json({ code: 'server.error', detail: 'Something broke on the server.', traceId: 'trace-abc' }, 500));
    await openDialog(mock, storage().options);
    await userEvent.click(screen.getByRole('button', { name: 'Add label' }));
    await userEvent.type(screen.getByLabelText('Class name 1'), 'Car');
    await userEvent.upload(screen.getByLabelText('Video file'), video());
    await userEvent.click(screen.getByRole('button', { name: 'Create & start' }));
    expect(await screen.findByText(/The upload failed because of a server error\. Try again\. \(ref trace-abc\)/, {}, { timeout: 5000 })).toBeInTheDocument();
    // A retryable failure keeps the job: "Try again" is shown and no DELETE is sent.
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(mock.calls.some((c) => c.method === 'DELETE')).toBe(false);
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(mock.calls.filter((c) => c.method === 'POST' && c.url.pathname === '/api/v1/jobs/2001/video-uploads')).toHaveLength(2), { timeout: 5000 });
    expect(mock.callsTo('/api/v1/jobs').filter((c) => c.method === 'POST')).toHaveLength(1);
  });

  it('removes the empty job when a failure before the last byte is followed by a refused file', async () => {
    const mock = mockApi();
    uploadApi(mock, [{ uploadId: 'u1', status: 'rejected', reasonCode: 'upload.invalid_codec', reason: 'That video format is not supported.' }]);
    // The first attempt fails before any byte is sent: the job holds nothing.
    let createCalls = 0;
    mock.on('POST', '/api/v1/jobs/:id/video-uploads', () => {
      createCalls += 1;
      return createCalls === 1 ? json({ code: 'server.error', detail: 'x' }, 500) : json(TICKET, 201);
    });
    mock.on('DELETE', '/api/v1/jobs/:id', () => ({ orphanedArtifacts: [] }));
    const store = storage();
    await openDialog(mock, store.options);
    await userEvent.click(screen.getByRole('button', { name: 'Add label' }));
    await userEvent.type(screen.getByLabelText('Class name 1'), 'Car');
    await userEvent.upload(screen.getByLabelText('Video file'), video());
    await userEvent.click(screen.getByRole('button', { name: 'Create & start' }));
    expect(await screen.findByRole('button', { name: 'Try again' }, { timeout: 5000 })).toBeInTheDocument();
    // A later file is refused for what it is: the job holds no video, so it is removed.
    await userEvent.upload(screen.getByLabelText('Video file'), video());
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(mock.calls.some((c) => c.method === 'DELETE' && c.url.pathname === '/api/v1/jobs/2001')).toBe(true), { timeout: 5000 });
  }, 20000);

  it('after a refusal, pressing the primary button with no new file shows only the form\'s own message', async () => {
    const mock = mockApi();
    uploadApi(mock);
    mock.on('POST', '/api/v1/jobs/:id/video-uploads', () => json({ code: 'upload.invalid_codec', detail: 'That video format is not supported.' }, 415));
    mock.on('DELETE', '/api/v1/jobs/:id', () => ({ orphanedArtifacts: [] }));
    await openDialog(mock, storage().options);
    await userEvent.click(screen.getByRole('button', { name: 'Add label' }));
    await userEvent.type(screen.getByLabelText('Class name 1'), 'Car');
    await userEvent.upload(screen.getByLabelText('Video file'), video());
    await userEvent.click(screen.getByRole('button', { name: 'Create & start' }));
    expect(await screen.findByText(/That video format is not supported\./, {}, { timeout: 5000 })).toBeInTheDocument();
    // The refused file is gone; pressing the primary button again asks for a video, not the old server message.
    await userEvent.click(screen.getByRole('button', { name: 'Create & start' }));
    expect(await screen.findByText(/Attach a video to create the job\./)).toBeInTheDocument();
    expect(screen.queryByText(/That video format is not supported/)).toBeNull();
  }, 20000);

  it('removes the empty job when the server refuses the file type before any byte is sent', async () => {
    const mock = mockApi();
    uploadApi(mock);
    mock.on('POST', '/api/v1/jobs/:id/video-uploads', () => json({ code: 'upload.unsupported_type', detail: 'That file type is not supported.' }, 415));
    mock.on('DELETE', '/api/v1/jobs/:id', () => ({ orphanedArtifacts: [] }));
    await openDialog(mock, storage().options);
    await userEvent.click(screen.getByRole('button', { name: 'Add label' }));
    await userEvent.type(screen.getByLabelText('Class name 1'), 'Car');
    await userEvent.upload(screen.getByLabelText('Video file'), video());
    await userEvent.click(screen.getByRole('button', { name: 'Create & start' }));
    expect(await screen.findByText(/That file type is not supported\./, {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByText(/clip\.mp4/)).toBeNull();
    await waitFor(() => expect(mock.calls.some((c) => c.method === 'DELETE' && c.url.pathname === '/api/v1/jobs/2001')).toBe(true), { timeout: 5000 });
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  }, 20000);

  it('a drop on the Jobs page with no dialog open opens the New job dialog and refuses a non-video', async () => {
    const mock = mockApi();
    uploadApi(mock);
    await renderApp('/jobs', mock);
    fireEvent.drop(screen.getByRole('heading', { name: 'Jobs' }), { dataTransfer: { types: ['Files'], files: [new File(['x'], 'notes.txt')] } });
    expect(await screen.findByRole('dialog', { name: 'New job' })).toBeInTheDocument();
    expect(screen.getByText(/That file type is not supported/)).toBeInTheDocument();
    // The refused file is not attached: with a label in place, creating still makes no job.
    await userEvent.click(screen.getByRole('button', { name: 'Add label' }));
    await userEvent.type(screen.getByLabelText('Class name 1'), 'Car');
    await userEvent.click(screen.getByRole('button', { name: 'Create & start' }));
    expect(await screen.findByText(/Attach a video to create the job\./)).toBeInTheDocument();
    expect(screen.queryByText(/notes\.txt/)).toBeNull();
    expect(mock.callsTo('/api/v1/jobs').filter((c) => c.method === 'POST')).toHaveLength(0);
  });

  it('a file dropped on the open New job dialog stays in that dialog', async () => {
    const mock = mockApi();
    uploadApi(mock);
    const view = await openDialog(mock, storage().options);
    const dropData = { dataTransfer: { types: ['Files'], files: [video()] } };
    // On the drop zone: the file is attached there, and no second dialog opens.
    fireEvent.dragOver(screen.getByText('Drop a video here'), dropData);
    expect(fireEvent.drop(screen.getByText('Drop a video here'), dropData)).toBe(false);
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(screen.getByText(/clip\.mp4/)).toBeInTheDocument();
    expect(document.querySelector('.jobs-drop')).toBeNull();
    // Elsewhere on the dialog and on the backdrop: the drop is cancelled, and still one dialog.
    const dialog = screen.getByRole('dialog', { name: 'New job' });
    expect(fireEvent.drop(within(dialog).getByRole('heading', { name: 'New job' }), dropData)).toBe(false);
    expect(fireEvent.drop(document.querySelector('.modal-backdrop')!, dropData)).toBe(false);
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(document.querySelector('.jobs-drop')).toBeNull();
    view.unmount();
    // The same on the Home page: a drop on the dialog heading is cancelled.
    const home = mockApi();
    uploadApi(home);
    home.on('GET', '/api/v1/datasets', () => ({ items: [] }));
    home.on('GET', '/api/v1/models', () => []);
    home.on('GET', '/api/v1/me/notifications', () => ({ items: [], unreadCount: 0, nextCursor: null }));
    await renderApp('/', home);
    await screen.findByRole('heading', { level: 1, name: 'Video annotation projects' });
    await userEvent.click(screen.getByRole('button', { name: 'New job' }));
    const homeDialog = await screen.findByRole('dialog', { name: 'New job' });
    expect(fireEvent.drop(within(homeDialog).getByRole('heading', { name: 'New job' }), dropData)).toBe(false);
  });

  it('a file dropped on the dialog while an upload is running changes nothing', async () => {
    const mock = mockApi();
    uploadApi(mock);
    // The server never answers the create step, so the dialog stays waiting for it.
    mock.on('POST', '/api/v1/jobs/:id/video-uploads', () => new Promise<Response>(() => {}));
    await openDialog(mock, storage().options);
    await userEvent.click(screen.getByRole('button', { name: 'Add label' }));
    await userEvent.type(screen.getByLabelText('Class name 1'), 'Car');
    await userEvent.upload(screen.getByLabelText('Video file'), video());
    await userEvent.click(screen.getByRole('button', { name: 'Create & start' }));
    await waitFor(() => expect(mock.calls.filter((c) => c.method === 'POST' && c.url.pathname === '/api/v1/jobs/2001/video-uploads')).toHaveLength(1));
    const dropData = { dataTransfer: { types: ['Files'], files: [new File(['abcdefgh'], 'other.mp4', { type: 'video/mp4' })] } };
    // The drop zone refuses the drag and the drop while the upload runs: no highlight, no new file.
    expect(fireEvent.dragOver(screen.getByText('Drop a video here'), dropData)).toBe(false);
    expect(document.querySelector('.create-job-video-zone')).not.toHaveClass('create-job-video-zone--dragover');
    expect(fireEvent.drop(screen.getByText('Drop a video here'), dropData)).toBe(false);
    // The upload being started is untouched: the original file stays.
    expect(screen.getByText(/clip\.mp4/)).toBeInTheDocument();
    expect(screen.queryByText(/other\.mp4/)).toBeNull();
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(mock.calls.filter((c) => c.method === 'POST' && c.url.pathname === '/api/v1/jobs/2001/video-uploads')).toHaveLength(1);
  });

  it('after a refusal, choosing a file that is not a video shows only the type message', async () => {
    const mock = mockApi();
    uploadApi(mock);
    mock.on('POST', '/api/v1/jobs/:id/video-uploads', () => json({ code: 'upload.invalid_codec', detail: 'That video format is not supported.' }, 415));
    mock.on('DELETE', '/api/v1/jobs/:id', () => ({ orphanedArtifacts: [] }));
    await openDialog(mock, storage().options);
    await userEvent.click(screen.getByRole('button', { name: 'Add label' }));
    await userEvent.type(screen.getByLabelText('Class name 1'), 'Car');
    await userEvent.upload(screen.getByLabelText('Video file'), video());
    await userEvent.click(screen.getByRole('button', { name: 'Create & start' }));
    expect(await screen.findByText(/That video format is not supported\./, {}, { timeout: 5000 })).toBeInTheDocument();
    // Choosing a file that is not a video now: only the type message shows, and there is no "Try again".
    await userEvent.upload(screen.getByLabelText('Video file'), new File(['x'], 'notes.txt', { type: 'video/mp4' }));
    expect(await screen.findByText(/That file type is not supported/)).toBeInTheDocument();
    expect(screen.queryByText(/That video format is not supported/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('says it could not reach the server when the upload gets no answer', async () => {
    const mock = mockApi();
    uploadApi(mock);
    mock.on('POST', '/api/v1/jobs/:id/video-uploads', () => {
      throw new TypeError('Failed to fetch');
    });
    await openDialog(mock, storage().options);
    await userEvent.click(screen.getByRole('button', { name: 'Add label' }));
    await userEvent.type(screen.getByLabelText('Class name 1'), 'Car');
    await userEvent.upload(screen.getByLabelText('Video file'), video());
    await userEvent.click(screen.getByRole('button', { name: 'Create & start' }));
    expect(await screen.findByText(/Could not reach the server\. Check your connection and try again\./, {}, { timeout: 5000 })).toBeInTheDocument();
  });

  it('shows the server\'s reason when a block is refused for good', async () => {
    const mock = mockApi();
    uploadApi(mock);
    const store = storage();
    store.options.putBlock = async () => {
      throw new UploadHttpError(413, 'That block is too large.');
    };
    await openDialog(mock, store.options);
    await userEvent.click(screen.getByRole('button', { name: 'Add label' }));
    await userEvent.type(screen.getByLabelText('Class name 1'), 'Car');
    await userEvent.upload(screen.getByLabelText('Video file'), video());
    await userEvent.click(screen.getByRole('button', { name: 'Create & start' }));
    expect(await screen.findByText(/That block is too large\./, {}, { timeout: 5000 })).toBeInTheDocument();
  });

});

describe('leaving the New job dialog', () => {
  it('a. each of the four close controls asks when a label was added, and Keep editing leaves the form', async () => {
    const mock = mockApi();
    uploadApi(mock);
    await openDialog(mock, storage().options);
    await userEvent.click(screen.getByRole('button', { name: 'Add label' }));
    await userEvent.type(screen.getByLabelText('Class name 1'), 'Car');

    // The four controls, one after another; after each, "Keep editing" leaves the form untouched.
    const controls: Array<() => Promise<void>> = [
      async () => {
        await userEvent.click(within(screen.getByRole('dialog', { name: 'New job' })).getByRole('button', { name: 'Close dialog' }));
      },
      async () => {
        await userEvent.keyboard('{Escape}');
      },
      async () => {
        // The backdrop closes on mousedown, and the event is cancelled (it returns false).
        expect(fireEvent.mouseDown(document.querySelector('.modal-backdrop')!)).toBe(false);
      },
      async () => {
        await userEvent.click(within(screen.getByRole('dialog', { name: 'New job' })).getByRole('button', { name: 'Cancel' }));
      },
    ];
    for (const close of controls) {
      await close();
      const question = await screen.findByRole('dialog', { name: 'Discard this new job?' });
      expect(within(question).getByText('The video and labels you entered will be lost.')).toBeInTheDocument();
      await userEvent.click(within(question).getByRole('button', { name: 'Keep editing' }));
      expect(screen.queryByRole('dialog', { name: 'Discard this new job?' })).toBeNull();
      expect(screen.getByRole('dialog', { name: 'New job' })).toBeInTheDocument();
      expect(screen.getByLabelText('Class name 1')).toHaveValue('Car');
    }
  });

  it('b. a chosen video alone also asks, and Keep editing leaves it shown', async () => {
    const mock = mockApi();
    uploadApi(mock);
    await openDialog(mock, storage().options);
    await userEvent.upload(screen.getByLabelText('Video file'), video());
    // No label: the form is dirty only because of the video.
    await userEvent.click(within(screen.getByRole('dialog', { name: 'New job' })).getByRole('button', { name: 'Cancel' }));
    const question = await screen.findByRole('dialog', { name: 'Discard this new job?' });
    await userEvent.click(within(question).getByRole('button', { name: 'Keep editing' }));
    expect(screen.queryByRole('dialog', { name: 'Discard this new job?' })).toBeNull();
    expect(screen.getByText(/clip\.mp4/)).toBeInTheDocument();
  });

  it('c. Discard closes both dialogs', async () => {
    const mock = mockApi();
    uploadApi(mock);
    await openDialog(mock, storage().options);
    await userEvent.click(screen.getByRole('button', { name: 'Add label' }));
    await userEvent.type(screen.getByLabelText('Class name 1'), 'Car');
    await userEvent.click(within(screen.getByRole('dialog', { name: 'New job' })).getByRole('button', { name: 'Cancel' }));
    const question = await screen.findByRole('dialog', { name: 'Discard this new job?' });
    await userEvent.click(within(question).getByRole('button', { name: 'Discard' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('d. an untouched form closes at once with each control, and a dropped non-video leaves it clean', async () => {
    const mock = mockApi();
    uploadApi(mock);
    // The header close button.
    const first = await openDialog(mock, storage().options);
    await userEvent.click(within(screen.getByRole('dialog', { name: 'New job' })).getByRole('button', { name: 'Close dialog' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    // Escape.
    await userEvent.click(screen.getByRole('button', { name: 'New job' }));
    await screen.findByRole('dialog', { name: 'New job' });
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    // The backdrop.
    await userEvent.click(screen.getByRole('button', { name: 'New job' }));
    await screen.findByRole('dialog', { name: 'New job' });
    expect(fireEvent.mouseDown(document.querySelector('.modal-backdrop')!)).toBe(false);
    expect(screen.queryByRole('dialog')).toBeNull();
    // The footer Cancel.
    await userEvent.click(screen.getByRole('button', { name: 'New job' }));
    await screen.findByRole('dialog', { name: 'New job' });
    await userEvent.click(within(screen.getByRole('dialog', { name: 'New job' })).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    // A non-video dropped on the page is refused and not attached: the footer Cancel still closes at once.
    first.unmount();
    await renderApp('/jobs', mock);
    fireEvent.drop(screen.getByRole('heading', { name: 'Jobs' }), { dataTransfer: { types: ['Files'], files: [new File(['x'], 'notes.txt')] } });
    await screen.findByRole('dialog', { name: 'New job' });
    expect(screen.getByText(/That file type is not supported/)).toBeInTheDocument();
    await userEvent.click(within(screen.getByRole('dialog', { name: 'New job' })).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('f. after a failed upload, Close asks about the draft and Close anyway closes without a DELETE', async () => {
    const mock = mockApi();
    uploadApi(mock);
    mock.on('POST', '/api/v1/jobs/:id/video-uploads', () =>
      json({ code: 'server.error', detail: 'Something broke on the server.', traceId: 'trace-abc' }, 500));
    await openDialog(mock, storage().options);
    await userEvent.click(screen.getByRole('button', { name: 'Add label' }));
    await userEvent.type(screen.getByLabelText('Class name 1'), 'Car');
    await userEvent.upload(screen.getByLabelText('Video file'), video());
    await userEvent.click(screen.getByRole('button', { name: 'Create & start' }));
    expect(await screen.findByText(/The upload failed because of a server error/, {}, { timeout: 5000 })).toBeInTheDocument();
    // A draft job exists, so the footer button reads "Close".
    await userEvent.click(within(screen.getByRole('dialog', { name: 'New job' })).getByRole('button', { name: 'Close' }));
    const question = await screen.findByRole('dialog', { name: 'Close without finishing the upload?' });
    expect(within(question).getByText('The job stays in your jobs list as a draft; open it to add the video.')).toBeInTheDocument();
    await userEvent.click(within(question).getByRole('button', { name: 'Close anyway' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(mock.calls.some((c) => c.method === 'DELETE')).toBe(false);
  });

  it('g. navigating before the server accepted the upload asks, and Leave reaches the new page', async () => {
    const mock = mockApi();
    uploadApi(mock);
    mock.on('GET', '/api/v1/datasets', () => ({ items: [] }));
    // The server never answers the create step, so the dialog stays waiting for it.
    mock.on('POST', '/api/v1/jobs/:id/video-uploads', () => new Promise<Response>(() => {}));
    const { router } = await openDialog(mock, storage().options);
    await userEvent.click(screen.getByRole('button', { name: 'Add label' }));
    await userEvent.type(screen.getByLabelText('Class name 1'), 'Car');
    await userEvent.upload(screen.getByLabelText('Video file'), video());
    await userEvent.click(screen.getByRole('button', { name: 'Create & start' }));
    await waitFor(() => expect(mock.calls.some((c) => c.method === 'POST' && c.url.pathname === '/api/v1/jobs/2001/video-uploads')).toBe(true));
    // Navigate away while the upload runs: the blocker asks.
    act(() => {
      void router.navigate({ to: '/datasets' });
    });
    const question = await screen.findByRole('dialog', { name: 'Close without finishing the upload?' });
    expect(within(question).getByText('The job stays in your jobs list as a draft; open it to add the video.')).toBeInTheDocument();
    // Keep editing: the path stays /jobs.
    await userEvent.click(within(question).getByRole('button', { name: 'Keep editing' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs'));
    expect(screen.queryByRole('dialog', { name: 'Close without finishing the upload?' })).toBeNull();
    expect(screen.getByRole('dialog', { name: 'New job' })).toBeInTheDocument();
    // Navigate again and Leave: the path becomes /datasets.
    act(() => {
      void router.navigate({ to: '/datasets' });
    });
    const question2 = await screen.findByRole('dialog', { name: 'Close without finishing the upload?' });
    await userEvent.click(within(question2).getByRole('button', { name: 'Close anyway' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/datasets'));
  });

  it('h. browser Back asks, and both answers work', async () => {
    const mock = mockApi();
    uploadApi(mock);
    mock.on('GET', '/api/v1/datasets', () => ({ items: [] }));
    mock.on('GET', '/api/v1/models', () => []);
    mock.on('GET', '/api/v1/me/notifications', () => ({ items: [], unreadCount: 0, nextCursor: null }));
    // The memory history does not run blockers on back(); only the browser history does.
    window.history.replaceState(null, '', '/');
    const history = createBrowserHistory();
    const { router } = await renderApp('/', mock, {}, history);
    await screen.findByRole('heading', { level: 1, name: 'Video annotation projects' });
    await act(() => router.navigate({ to: '/jobs' }));
    await userEvent.click(screen.getByRole('button', { name: 'New job' }));
    await screen.findByRole('dialog', { name: 'New job' });
    await userEvent.click(screen.getByRole('button', { name: 'Add label' }));
    await userEvent.type(screen.getByLabelText('Class name 1'), 'Car');
    // Browser Back: the blocker asks.
    act(() => window.history.back());
    const question = await screen.findByRole('dialog', { name: 'Discard this new job?' });
    // Keep editing: the path stays /jobs and the label is unchanged.
    await userEvent.click(within(question).getByRole('button', { name: 'Keep editing' }));
    await waitFor(() => expect(window.location.pathname).toBe('/jobs'));
    expect(screen.getByLabelText('Class name 1')).toHaveValue('Car');
    // Back again and Discard: the path becomes /.
    act(() => window.history.back());
    const question2 = await screen.findByRole('dialog', { name: 'Discard this new job?' });
    await userEvent.click(within(question2).getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    history.destroy();
    window.history.replaceState(null, '', '/');
  });

  it('i. leaving during job creation starts no upload', async () => {
    const mock = mockApi();
    uploadApi(mock);
    mock.on('GET', '/api/v1/datasets', () => ({ items: [] }));
    // The job creation waits on a promise the test releases later.
    let releaseCreate!: () => void;
    const createGate = new Promise<void>((resolve) => {
      releaseCreate = resolve;
    });
    mock.on('POST', '/api/v1/jobs', async () => {
      await createGate;
      return json({ jobId: '2001', status: 'QUEUED', draft: true, objectsCount: 0 }, 201);
    });
    const { router } = await openDialog(mock, storage().options);
    await userEvent.click(screen.getByRole('button', { name: 'Add label' }));
    await userEvent.type(screen.getByLabelText('Class name 1'), 'Car');
    await userEvent.upload(screen.getByLabelText('Video file'), video());
    await userEvent.click(screen.getByRole('button', { name: 'Create & start' }));
    // Navigate away while the job is being created, then confirm leaving.
    act(() => {
      void router.navigate({ to: '/datasets' });
    });
    // The job is already on its way to the server, so the question speaks of a draft.
    const question = await screen.findByRole('dialog', { name: 'Close without finishing the upload?' });
    await userEvent.click(within(question).getByRole('button', { name: 'Close anyway' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/datasets'));
    // Release the creation: the job is made, but no upload starts for it.
    releaseCreate();
    await waitFor(() => expect(mock.calls.some((c) => c.method === 'POST' && c.url.pathname === '/api/v1/jobs')).toBe(true), { timeout: 5000 });
    expect(mock.calls.some((c) => c.url.pathname === '/api/v1/jobs/2001/video-uploads')).toBe(false);
    expect(router.state.location.pathname).toBe('/datasets');
  });

  it.each([
    { verdict: 'ready', deletes: false },
    { verdict: 'rejected', deletes: true },
  ])('k. after the dialog closed, leaving the page never stops the upload or jumps to Annotate ($verdict)', async ({ verdict, deletes }) => {
    const mock = mockApi();
    uploadApi(mock, [verdict === 'ready' ? { uploadId: 'u1', status: 'ready' } : { uploadId: 'u1', status: 'rejected', reasonCode: 'upload.invalid_codec', reason: 'x' }]);
    mock.on('GET', '/api/v1/datasets', () => ({ items: [] }));
    mock.on('DELETE', '/api/v1/jobs/:id', () => ({ orphanedArtifacts: [] }));
    // "complete" is in flight when the person goes to another page, and answers afterwards.
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    mock.on('POST', '/api/v1/jobs/:id/video-uploads/:upload/complete', async () => {
      await gate;
      return { uploadId: 'u1', status: 'probing' };
    });
    const { router } = await openDialog(mock, storage().options);
    await userEvent.click(screen.getByRole('button', { name: 'Add label' }));
    await userEvent.type(screen.getByLabelText('Class name 1'), 'Car');
    await userEvent.upload(screen.getByLabelText('Video file'), video());
    await userEvent.click(screen.getByRole('button', { name: 'Create & start' }));
    await waitFor(() => expect(mock.calls.some((c) => c.url.pathname.endsWith('/complete'))).toBe(true));
    // The dialog is closed, so nothing asks: the person goes to another page at once.
    expect(screen.queryByRole('dialog')).toBeNull();
    await act(() => router.navigate({ to: '/datasets' }));
    await act(async () => {
      release();
      // Longer than the first wait between two status checks.
      await new Promise((resolve) => setTimeout(resolve, 1000));
    });
    expect(router.state.location.pathname).toBe('/datasets');
    expect(mock.calls.some((c) => c.method === 'DELETE' && c.url.pathname === '/api/v1/jobs/2001')).toBe(deletes);
  });

  it('l. a reload or tab close warns only with something to lose', async () => {
    const mock = mockApi();
    uploadApi(mock);
    window.history.replaceState(null, '', '/jobs');
    const history = createBrowserHistory();
    await renderApp('/jobs', mock, {}, history);
    await userEvent.click(await screen.findByRole('button', { name: 'New job' }));
    await screen.findByRole('dialog', { name: 'New job' });
    const leave = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(leave()).toBe(false);
    await userEvent.click(screen.getByRole('button', { name: 'Add label' }));
    expect(leave()).toBe(true);
    history.destroy();
    window.history.replaceState(null, '', '/');
  });
});

/** The delete lives in the card's menu: open it, then choose "Delete job…". */
async function openDeleteMenu(name: string) {
  await userEvent.click(await screen.findByRole('button', { name: `More actions for ${name}` }));
  await userEvent.click(await screen.findByRole('menuitem', { name: 'Delete job…' }));
  return screen.findByRole('dialog', { name: 'Delete job' });
}

describe('deleting a job', () => {
  it('asks first, then deletes and refreshes the list', async () => {
    const mock = mockApi();
    let jobs = [card({ jobId: '7', videoFile: 'old.mp4' })];
    mock.on('GET', '/api/v1/jobs', () => ({ items: jobs, total: jobs.length, nextCursor: null }));
    mock.on('DELETE', '/api/v1/jobs/:id', () => {
      jobs = [];
      return { orphanedArtifacts: [] };
    });
    await renderApp('/jobs', mock);
    await openDeleteMenu('old');
    expect(mock.calls.some((c) => c.method === 'DELETE')).toBe(false); // nothing happens before confirming
    await userEvent.click(screen.getByRole('button', { name: 'Delete job' }));
    await waitFor(() => expect(screen.queryByRole('row', { name: /old/ })).toBeNull());
    expect(await screen.findByText('Deleted old.')).toBeInTheDocument();
  });

  it('says that what was published from the job stays, and keeps it unless the box is ticked', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/jobs', () => ({ items: [card({ jobId: '7', videoFile: 'old.mp4' })], total: 1, nextCursor: null }));
    mock.on('GET', '/api/v1/jobs/:id/versions', () => ({ items: [{ versionId: 'dsv_1', datasetId: 'ds_1', datasetName: 'Street', number: 1, name: 'v1', state: 'ready' }], draftChangedSince: false }));
    mock.on('DELETE', '/api/v1/jobs/:id', () => ({ orphanedArtifacts: [] }));
    await renderApp('/jobs', mock);
    await openDeleteMenu('old');
    expect(await screen.findByText(/The dataset Street and the models trained on it stay/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Delete job' }));
    await waitFor(() => expect(mock.calls.some((c) => c.method === 'DELETE')).toBe(true));
    expect(mock.calls.find((c) => c.method === 'DELETE')!.url.searchParams.get('keepPublished')).toBe('true');
  });

  it('also deletes the published datasets and models when asked to', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/jobs', () => ({ items: [card({ jobId: '7', videoFile: 'old.mp4' })], total: 1, nextCursor: null }));
    mock.on('GET', '/api/v1/jobs/:id/versions', () => ({ items: [{ versionId: 'dsv_1', datasetId: 'ds_1', datasetName: 'Street', number: 1, name: 'v1', state: 'ready' }], draftChangedSince: false }));
    mock.on('DELETE', '/api/v1/jobs/:id', () => ({ orphanedArtifacts: [] }));
    await renderApp('/jobs', mock);
    await openDeleteMenu('old');
    await userEvent.click(await screen.findByRole('checkbox', { name: /Also delete its published datasets and models/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete job' }));
    await waitFor(() => expect(mock.calls.some((c) => c.method === 'DELETE')).toBe(true));
    expect(mock.calls.find((c) => c.method === 'DELETE')!.url.searchParams.get('keepPublished')).toBe('false');
  });

  it('offers no choice for a job that published nothing', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/jobs', () => ({ items: [card({ jobId: '7', videoFile: 'old.mp4' })], total: 1, nextCursor: null }));
    mock.on('GET', '/api/v1/jobs/:id/versions', () => ({ items: [], draftChangedSince: true }));
    await renderApp('/jobs', mock);
    await openDeleteMenu('old');
    await screen.findByRole('button', { name: 'Delete job' });
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('leaves the job alone when the delete is cancelled, and reports a refusal', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/jobs', () => ({ items: [card({ jobId: '7', videoFile: 'busy.mp4' })], total: 1, nextCursor: null }));
    mock.on('DELETE', '/api/v1/jobs/:id', () => json({ code: 'job.running', detail: 'The job is running; stop it first.' }, 409));
    await renderApp('/jobs', mock);
    await openDeleteMenu('busy');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(mock.calls.some((c) => c.method === 'DELETE')).toBe(false);

    await openDeleteMenu('busy');
    await userEvent.click(screen.getByRole('button', { name: 'Delete job' }));
    expect(await screen.findByText(/The job is running; stop it first/)).toBeInTheDocument();
    expect(screen.getByRole('row', { name: /busy/ })).toBeInTheDocument();
  });
});

describe('the try variant of the upload dialog', () => {
  it('prefills the job name from the chosen file: the file name without its extension, trimmed, cut to 80', async () => {
    const mock = mockApi();
    uploadApi(mock);
    await openTryDialog(mock);
    await userEvent.upload(screen.getByLabelText('Video file'), new File(['12345678'], 'clip.webm', { type: 'video/webm' }));
    expect(screen.getByLabelText('Job name')).toHaveValue('clip');
    // A name with spaces is trimmed; a long name is cut to the limit.
    await userEvent.upload(screen.getByLabelText('Video file'), new File(['12345678'], '  my clip .webm', { type: 'video/webm' }));
    expect(screen.getByLabelText('Job name')).toHaveValue('my clip');
    await userEvent.upload(screen.getByLabelText('Video file'), new File(['12345678'], `${'x'.repeat(100)}.mp4`, { type: 'video/mp4' }));
    expect(screen.getByLabelText('Job name')).toHaveValue('x'.repeat(80));
  });

  it('keeps a name the person typed when a later file is chosen', async () => {
    const mock = mockApi();
    uploadApi(mock);
    await openTryDialog(mock);
    await userEvent.type(screen.getByLabelText('Job name'), 'My own name');
    await userEvent.upload(screen.getByLabelText('Video file'), new File(['12345678'], 'clip.webm', { type: 'video/webm' }));
    expect(screen.getByLabelText('Job name')).toHaveValue('My own name');
    await userEvent.upload(screen.getByLabelText('Video file'), new File(['12345678'], 'other.mp4', { type: 'video/mp4' }));
    expect(screen.getByLabelText('Job name')).toHaveValue('My own name');
  });

  it('creates the job with classes: [] when no label was added', async () => {
    const mock = mockApi();
    uploadApi(mock);
    let body: unknown;
    mock.on('POST', '/api/v1/jobs', async (request) => {
      body = await request.json();
      return json({ jobId: '2001', status: 'QUEUED', draft: true, objectsCount: 0 }, 201);
    });
    await openTryDialog(mock);
    await userEvent.upload(screen.getByLabelText('Video file'), video());
    await userEvent.click(screen.getByRole('button', { name: 'Upload' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), { timeout: 4000 });
    expect(body).toEqual({ name: 'clip', classes: [] });
  });

  it('the default variant still requires a label and does not prefill the name', async () => {
    const mock = mockApi();
    uploadApi(mock);
    await openDialog(mock, storage().options);
    // The default variant never fills the name from the file: an emptied field stays empty.
    await userEvent.clear(screen.getByLabelText('Job name'));
    await userEvent.upload(screen.getByLabelText('Video file'), video());
    expect(screen.getByLabelText('Job name')).toHaveValue('');
    await userEvent.click(screen.getByRole('button', { name: 'Create & start' }));
    expect(await screen.findByText(/Add at least one label\./)).toBeInTheDocument();
  });

  it('shows the title and the note about the job it creates', async () => {
    const mock = mockApi();
    uploadApi(mock);
    const dialog = await openTryDialog(mock);
    expect(within(dialog).getByText('Upload a video to try a model')).toBeInTheDocument();
    expect(within(dialog).getByText('This creates a job in your jobs list. You can delete it later.')).toBeInTheDocument();
  });

  it('keeps the labels collapsed by default and opens them to show a label error', async () => {
    const mock = mockApi();
    uploadApi(mock);
    const dialog = await openTryDialog(mock);
    const details = dialog.querySelector('details') as HTMLDetailsElement;
    expect(details.open).toBe(false);
    await userEvent.click(within(dialog).getByText('Labels (optional)'));
    expect(details.open).toBe(true);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add label' }));
    // Collapse again with the blank row inside, then upload: the error must be visible.
    await userEvent.click(within(dialog).getByText('Labels (optional)'));
    expect(details.open).toBe(false);
    await userEvent.upload(screen.getByLabelText('Video file'), video());
    await userEvent.click(screen.getByRole('button', { name: 'Upload' }));
    expect(await screen.findByText(/Every label needs a name\./)).toBeInTheDocument();
    expect(details.open).toBe(true);
    expect(screen.getByText(/Every label needs a name\./)).toBeVisible();
  });

  it('starts with the labels open when it has labels to start from', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/models/:id', () => ({ runId: 'train-a', modelId: 'yolo26n', status: 'COMPLETED', hasWeights: true, datasetId: 'ds_1', datasetName: 'Street', versionId: 'dsv_2', versionName: 'v2' }));
    const app = await renderApp('/models/train-a/try', mock);
    const api = createApi({ baseUrl: 'http://api.test', fetch: mock.fetch as typeof fetch });
    const services = { api, config: { apiBaseUrl: 'http://api.test' }, auth: noAuth, session: null, streamFetch: ((input: RequestInfo | URL, init?: RequestInit) => mock.fetch(new Request(input as Request | string, init))) as typeof fetch };
    render(
      <ServicesProvider services={services as never}>
        <QueryClientProvider client={app.queryClient}>
          <UploadManagerProvider>
            <RouterContextProvider router={app.router}>
              <CreateJobDialog variant="try" onClose={() => {}} initialLabels={[{ name: 'Car', color: '#ff0000' }]} />
            </RouterContextProvider>
          </UploadManagerProvider>
        </QueryClientProvider>
      </ServicesProvider>,
    );
    const dialog = await screen.findByRole('dialog', { name: 'Upload a video to try a model' });
    expect((dialog.querySelector('details') as HTMLDetailsElement).open).toBe(true);
  });

  it('a file named only by its extension gives an empty name', async () => {
    const mock = mockApi();
    uploadApi(mock);
    await openTryDialog(mock);
    await userEvent.upload(screen.getByLabelText('Video file'), new File(['12345678'], '.webm', { type: 'video/webm' }));
    expect(screen.getByLabelText('Job name')).toHaveValue('');
  });

  it('prefill never ends in a space after the cut to 80', async () => {
    const mock = mockApi();
    uploadApi(mock);
    await openTryDialog(mock);
    await userEvent.upload(screen.getByLabelText('Video file'), new File(['12345678'], `${'x'.repeat(79)} yyy.mp4`, { type: 'video/mp4' }));
    expect(screen.getByLabelText('Job name')).toHaveValue('x'.repeat(79));
  });

  it('validateNewJob: requireLabels=false lets the labels stay empty but still checks the rows', () => {
    const file = video();
    expect(validateNewJob('Street cars', [], file).labels).toBe('Add at least one label.');
    expect(validateNewJob('Street cars', [], file, false).labels).toBeUndefined();
    expect(validateNewJob('Street cars', [{ name: ' ' }], file, false).labels).toBe('Every label needs a name.');
    expect(validateNewJob('Street cars', [{ name: 'Car' }, { name: 'car ' }], file, false).labels).toBe('Label names must be unique.');
    expect(validateNewJob('Street cars', [{ name: 'Car' }], file, false)).toEqual({});
  });
});
