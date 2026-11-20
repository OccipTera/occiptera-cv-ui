import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { json, mockApi } from '@/test/mockApi.ts';
import { renderApp } from '@/test/renderApp.tsx';

const VERSIONS = [
  { versionId: 'dsv_2', jobId: '1001', videoFile: 'street.mp4', number: 2, name: 'v2', createdAt: '2026-11-18T10:00:00+00:00', state: 'ready', frameCount: 240, classCounts: { '0': 10, '1': 4 }, outputsCount: 3 },
  { versionId: 'dsv_7', jobId: '1002', videoFile: 'harbour.mp4', number: 1, name: 'v1', createdAt: '2026-11-10T10:00:00+00:00', state: 'ready', frameCount: 90, classCounts: { '0': 5 }, outputsCount: 0 },
];
const MODELS = [
  { runId: 'train-a', jobId: '1001', videoFile: 'street.mp4', versionId: 'dsv_2', versionName: 'v2', modelId: 'yolov8n', startedAt: '2026-11-19T10:00:00+00:00', finishedAt: '2026-11-19T11:00:00+00:00', finalMetrics: { map50: 0.712 } },
  { runId: 'train-b', jobId: '1002', videoFile: 'harbour.mp4', versionId: null, versionName: null, modelId: 'yolov8s', startedAt: '2026-11-01T10:00:00+00:00', finishedAt: null, finalMetrics: null },
];

function server() {
  const mock = mockApi();
  mock.on('GET', '/api/v1/versions', () => VERSIONS);
  mock.on('GET', '/api/v1/models', () => MODELS);
  return mock;
}

describe('the Datasets library', () => {
  it('lists every version across the jobs with where it came from, and opens it in its job', async () => {
    await renderApp('/datasets', server());
    const table = await screen.findByRole('table');
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('v2');
    expect(rows[0]).toHaveTextContent('street');
    expect(rows[0]).toHaveTextContent('240');
    expect(within(rows[0]!).getByRole('link', { name: 'v2' })).toHaveAttribute('href', '/jobs/1001/dataset?version=dsv_2');
    expect(within(rows[1]!).getByRole('link', { name: 'v1' })).toHaveAttribute('href', '/jobs/1002/dataset?version=dsv_7');
  });

  it('narrows by what is typed, and says when nothing matches or nothing exists', async () => {
    await renderApp('/datasets', server());
    await screen.findByRole('table');
    await userEvent.type(screen.getByLabelText('Search datasets'), 'harbour');
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(2);
    await userEvent.clear(screen.getByLabelText('Search datasets'));
    await userEvent.type(screen.getByLabelText('Search datasets'), 'zzz');
    expect(screen.getByText('No dataset matches that search.')).toBeInTheDocument();
  });

  it('explains an empty library', async () => {
    const mock = server();
    mock.on('GET', '/api/v1/versions', () => []);
    await renderApp('/datasets', mock);
    expect(await screen.findByText(/No dataset has been published yet/)).toBeInTheDocument();
  });

  it('marks the sidebar entry as the current page', async () => {
    await renderApp('/datasets', server());
    await screen.findByRole('table');
    expect(screen.getByRole('link', { name: 'Datasets' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Models' })).not.toHaveAttribute('aria-current');
  });
});

describe('the Models library', () => {
  it('lists every model with the version it was trained on and its main number', async () => {
    await renderApp('/models', server());
    const table = await screen.findByRole('table');
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows[0]).toHaveTextContent('yolov8n');
    expect(rows[0]).toHaveTextContent('0.71');
    expect(within(rows[0]!).getAllByRole('link', { name: /v2|Open/ })[0]).toHaveAttribute('href', '/jobs/1001/dataset?version=dsv_2');
    expect(rows[1]).toHaveTextContent('before versions');
    expect(within(rows[1]!).queryByRole('link', { name: 'Open' })).toBeNull();
  });

  it('downloads the weights through a short link, asked for without a redirect', async () => {
    const mock = server();
    mock.on('GET', '/api/v1/training-runs/:id/artifacts/model', () => json({ url: 'https://files.example/best.pt' }));
    await renderApp('/models', mock);
    const row = (await screen.findAllByRole('row'))[1]!;
    await userEvent.click(within(row).getByRole('button', { name: 'Download' }));
    await screen.findByRole('table');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(mock.calls.some((c) => c.url.pathname.endsWith('/train-a/artifacts/model') && c.url.searchParams.get('redirect') === 'false')).toBe(true);
  });

  it('explains an empty library', async () => {
    const mock = server();
    mock.on('GET', '/api/v1/models', () => []);
    await renderApp('/models', mock);
    expect(await screen.findByText(/No model has been trained yet/)).toBeInTheDocument();
  });
});
