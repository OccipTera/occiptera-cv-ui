import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import predictionListFixture from '@/test/fixtures/prediction-list.json';
import predictionRunningFixture from '@/test/fixtures/prediction-running.json';
import { json, mockApi } from '@/test/mockApi.ts';
import { card, renderApp } from '@/test/renderApp.tsx';
import { predictionPolling } from './queries.ts';

const PATH = '/models/train-a/try';

beforeEach(() => {
  predictionPolling.ms = 25;
});
afterEach(() => {
  predictionPolling.ms = 2000;
});

function server(opts: { list?: unknown; one?: unknown; jobs?: Array<Record<string, unknown>>; start?: (body: { jobId: string }) => Response | unknown } = {}) {
  const mock = mockApi();
  const posts: Array<{ body: { jobId: string }; key: string | null }> = [];
  const deletes: string[] = [];
  let items: Array<Record<string, unknown>> = (opts.list as { items?: Array<Record<string, unknown>> } | undefined)?.items ?? [];
  mock.on('GET', '/api/v1/models/:id', () => ({ runId: 'train-a', modelId: 'yolo26n', status: 'COMPLETED', hasWeights: true, datasetId: 'ds_1', datasetName: 'Street', versionId: 'dsv_2', versionName: 'v2' }));
  mock.on('GET', '/api/v1/training-runs/:id/predictions', () => ({ runnable: true, reason: null, message: null, items }));
  mock.on('GET', '/api/v1/training-runs/:id/predictions/:pid', () => opts.one ?? json({ code: 'http.404', detail: 'Not found.' }, 404));
  mock.on('POST', '/api/v1/training-runs/:id/predictions', async (request) => {
    const body = (await request.json()) as { jobId: string };
    posts.push({ body, key: request.headers.get('Idempotency-Key') });
    if (opts.start) return opts.start(body);
    return json({ ...predictionRunningFixture, predictionId: 'pr_new', state: 'QUEUED', stage: null, percent: 0 }, 202);
  });
  mock.on('DELETE', '/api/v1/training-runs/:id/predictions/:pid', (_request, params) => {
    deletes.push(params.pid ?? '');
    items = items.filter((item) => item.predictionId !== params.pid);
    return json({}, 200);
  });
  mock.on('GET', '/api/v1/jobs', () => ({ items: opts.jobs ?? [], total: (opts.jobs ?? []).length, nextCursor: null }));
  return { mock, posts, deletes };
}

describe('the try page', () => {
  it('picking a video and starting posts the job once with an Idempotency-Key and lands on the prediction', async () => {
    const s = server({
      one: { ...predictionRunningFixture, predictionId: 'pr_new', state: 'QUEUED', stage: null, percent: 0 },
      jobs: [card({ jobId: '1001', name: 'Forklift aisle', videoFile: 'aisle.mp4', createdAt: '2026-12-27T00:00:00+00:00' }), card({ jobId: '1002', name: 'Loading bay', videoFile: 'bay.mp4', createdAt: '2026-12-22T00:00:00+00:00' })],
    });
    const { router } = await renderApp(PATH, s.mock);
    const rows = within(await screen.findByRole('radiogroup', { name: 'A video you have' })).getAllByRole('radio');
    expect(rows).toHaveLength(2);
    await userEvent.click(rows[1]!);
    expect(rows[1]).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Run the model' }));
    await waitFor(() => expect(s.posts).toHaveLength(1));
    expect(s.posts[0]!.body.jobId).toBe('1002');
    expect(/^[0-9a-f-]{36}$/.test(s.posts[0]!.key ?? '')).toBe(true);
    await waitFor(() => expect(router.state.location.search.prediction).toBe('pr_new'));
    // The running part takes over: the progress bar and Stop.
    expect(await screen.findByRole('progressbar')).toHaveAccessibleName(/Prediction/);
    expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument();
  });

  it('shows the API\'s message when a start is refused with 409', async () => {
    const s = server({ jobs: [card({ jobId: '1001', videoFile: 'aisle.mp4' })], start: () => json({ code: 'http.409', title: 'Conflict', status: 409, detail: 'A run is already active.' }, 409) });
    await renderApp(PATH, s.mock);
    await userEvent.click(await screen.findByRole('button', { name: 'Run the model' }));
    expect(await screen.findByText('A run is already active.')).toBeInTheDocument();
  });

  it('words a 429 on start plainly', async () => {
    const limited = server({ jobs: [card({ jobId: '1001', videoFile: 'aisle.mp4' })], start: () => json({ code: 'http.429', title: 'Too many', status: 429, detail: 'Slow down.' }, 429) });
    await renderApp(PATH, limited.mock);
    await userEvent.click(await screen.findByRole('button', { name: 'Run the model' }));
    expect(await screen.findByText('You have started the most runs allowed for now. Try again in a minute.')).toBeInTheDocument();
  });

  it('shows the running run\'s progress and Stop removes it and returns to the start part', async () => {
    const s = server({ one: { ...predictionRunningFixture, state: 'RUNNING', stage: 'predicting', percent: 60 }, jobs: [card({ jobId: '1001', videoFile: 'aisle.mp4' })] });
    await renderApp(`${PATH}?prediction=pr_3123456789abcdef`, s.mock);
    expect(await screen.findByRole('progressbar')).toHaveAccessibleName(/Predicting · 60%/);
    await userEvent.click(screen.getByRole('button', { name: 'Stop' }));
    await waitFor(() => expect(s.deletes).toEqual(['pr_3123456789abcdef']));
    await waitFor(() => expect(screen.queryByRole('progressbar')).not.toBeInTheDocument());
    expect(await screen.findByRole('button', { name: 'Run the model' })).toBeInTheDocument();
    // The one-shot notice on the start part; it is page state, so a reload does not show it again.
    expect(screen.getByText('Run stopped and removed.')).toBeInTheDocument();
  });

  it('says picture in the progress line of a picture run that is downloading', async () => {
    const s = server({ one: { ...predictionRunningFixture, state: 'RUNNING', stage: 'downloading', percent: 0, source: 'image' }, jobs: [] });
    await renderApp(`${PATH}?prediction=pr_3123456789abcdef`, s.mock);
    expect(await screen.findByRole('progressbar')).toHaveAccessibleName(/Downloading the picture/);
  });

  it('says video in the progress line of a video run that is downloading', async () => {
    const s = server({ one: { ...predictionRunningFixture, state: 'RUNNING', stage: 'downloading', percent: 0, source: 'video' }, jobs: [] });
    await renderApp(`${PATH}?prediction=pr_3123456789abcdef`, s.mock);
    expect(await screen.findByRole('progressbar')).toHaveAccessibleName(/Downloading the video/);
  });

  it('shows a failed run\'s reason, Try again and Delete', async () => {
    const s = server({ one: { ...predictionRunningFixture, state: 'FAILED', stage: null, percent: 40, error: 'The video is no longer available.' }, jobs: [] });
    await renderApp(`${PATH}?prediction=pr_3123456789abcdef`, s.mock);
    expect(await screen.findByText('The video is no longer available.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    // Back at the start part, on the failed run's source type: the empty video state.
    await waitFor(() => expect(screen.queryByRole('progressbar')).not.toBeInTheDocument());
    expect(await screen.findByText('You have no video yet.')).toBeInTheDocument();
  });

  it('deleting an earlier result asks first, and says an active run is stopped', async () => {
    const s = server({ list: predictionListFixture, jobs: [] });
    await renderApp(PATH, s.mock);
    await userEvent.click(await screen.findByRole('button', { name: 'Delete the result on Image' }));
    let dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('The result will be removed.')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(s.deletes).toHaveLength(0);

    await userEvent.click(screen.getByRole('button', { name: 'Delete the result on Image' }));
    dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(s.deletes).toEqual(['pr_0123456789abcdef']));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Delete the result on Image' })).not.toBeInTheDocument());
  });

  it('says an active run\'s delete stops it', async () => {
    const active = server({ list: { runnable: true, items: [{ ...predictionRunningFixture, predictionId: 'pr_live' }] }, jobs: [] });
    await renderApp(PATH, active.mock);
    await userEvent.click(await screen.findByRole('button', { name: 'Delete the result on Forklift aisle' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('The run is still going. Deleting it stops it and removes the result.')).toBeInTheDocument();
  });

  it('says a result the API answers 404 for could not be found, with a link back to the start part', async () => {
    const s = server({ jobs: [] });
    await renderApp(`${PATH}?prediction=pr_gone`, s.mock);
    expect(await screen.findByText('This result could not be found.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: 'Back to the start' }));
    await waitFor(() => expect(screen.queryByText('This result could not be found.')).not.toBeInTheDocument());
    expect(await screen.findByRole('button', { name: 'Run the model' })).toBeInTheDocument();
  });

  it('renders the placeholder for a completed run', async () => {
    await renderApp(`${PATH}?prediction=pr_0123456789abcdef`, server({ one: predictionListFixture.items[0], jobs: [] }).mock);
    expect(await screen.findByTestId('prediction-result')).toBeInTheDocument();
  });
});