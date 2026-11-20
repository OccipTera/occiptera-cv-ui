import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { json, mockApi } from '@/test/mockApi.ts';
import { renderApp, workspace } from '@/test/renderApp.tsx';

const OPEN = {
  steps: { annotate: 'done', track: 'done', review: 'done', publish: 'done', dataset: 'available' },
  unlockedUpTo: 'dataset',
  versions: 2,
};

function version(number: number, over: Record<string, unknown> = {}) {
  return {
    versionId: `dsv_${number}`, jobId: '1001', number, name: `v${number}`, notes: '', createdAt: '2026-11-18T10:00:00+00:00', source: 'draft',
    state: 'ready', error: null, frameCount: 120 * number, classCounts: { '0': 50 }, split: { train: 96, val: 24 }, ...over,
  };
}

function output(id: string, over: Record<string, unknown> = {}) {
  return {
    outputId: id, tool: 'train', kind: 'training', jobId: '1001', versionId: 'dsv_2', settings: { modelId: 'yolov8n', epochs: 50, imageSize: 640 },
    state: 'COMPLETED', percent: 100, createdAt: '2026-11-19T10:00:00+00:00', endedAt: '2026-11-19T11:00:00+00:00', error: null,
    result: { modelRunId: id, downloadPath: null }, ...over,
  };
}

function server(opts: { versions?: unknown[]; draftChangedSince?: boolean; outputs?: Record<string, unknown[]> } = {}) {
  const mock = mockApi();
  const versions = opts.versions ?? [version(2), version(1)];
  mock.on('GET', '/api/v1/jobs/:id', () => workspace({ workflow: OPEN }));
  mock.on('GET', '/api/v1/jobs/:id/versions', () => ({ items: versions, draftChangedSince: opts.draftChangedSince ?? false }));
  mock.on('GET', '/api/v1/jobs/:id/versions/:vid/outputs', (_request, params) => ({ items: opts.outputs?.[params.vid!] ?? [] }));
  return mock;
}

describe('the Dataset workspace', () => {
  it('opens on the newest ready version, with its facts and the tools grouped by what you want to do', async () => {
    await renderApp('/jobs/1001/dataset', server());
    expect(await screen.findByRole('heading', { name: 'v2' })).toBeInTheDocument();
    expect(screen.getByText('240 frames · 1 classes · 96 train / 24 validation')).toBeInTheDocument();
    expect(screen.getByText('Build a model')).toBeInTheDocument();
    expect(screen.getByText('Take it out')).toBeInTheDocument();
    expect(screen.queryByText('Check a model')).toBeNull(); // no tool in the group, so no empty group
    expect(screen.getByRole('link', { name: /Train/ })).toHaveAttribute('href', '/jobs/1001/dataset/dsv_2/train');
    expect(screen.getByRole('link', { name: /Export/ })).toHaveAttribute('href', '/jobs/1001/dataset/dsv_2/export');
  });

  it('shows another version when it is picked, and remembers it in the address', async () => {
    const { router } = await renderApp('/jobs/1001/dataset', server());
    await screen.findByRole('heading', { name: 'v2' });
    await userEvent.click(within(screen.getByLabelText('Versions')).getByRole('button', { name: /v1/ }));
    expect(await screen.findByRole('heading', { name: 'v1' })).toBeInTheDocument();
    expect(router.state.location.search).toMatchObject({ version: 'dsv_1' });
  });

  it('says whether the draft changed since the newest version, and links to publishing the next one', async () => {
    await renderApp('/jobs/1001/dataset', server({ draftChangedSince: true }));
    const link = await screen.findByRole('link', { name: /Draft/ });
    expect(link).toHaveTextContent('Changed since v2');
    expect(link).toHaveTextContent('Publish v3');
    expect(link).toHaveAttribute('href', '/jobs/1001/publish');
  });

  it('says there are no changes when the draft matches the newest version', async () => {
    await renderApp('/jobs/1001/dataset', server());
    const link = await screen.findByRole('link', { name: /Draft/ });
    expect(link).toHaveTextContent('No changes since v2');
    expect(link).not.toHaveTextContent('Publish v3');
  });

  it('lists what was made from the version, with its state and a Run again for each', async () => {
    const s = server({
      outputs: {
        dsv_2: [
          output('train-b', { state: 'FAILED', error: 'Out of memory.' }),
          output('exp_1', { tool: 'export', kind: 'export', settings: { format: 'coco', includeFrames: true }, result: { downloadPath: '/api/v1/jobs/1001/exports/exp_1/download' } }),
        ],
      },
    });
    await renderApp('/jobs/1001/dataset', s);
    const list = await screen.findByRole('list', { name: 'Made from v2' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('Failed');
    expect(rows[0]).toHaveTextContent('yolov8n, 50 epochs, 640 px');
    expect(rows[0]).toHaveTextContent('Out of memory.');
    expect(rows[1]).toHaveTextContent('COCO JSON, with frames');
    expect(within(rows[1]!).getByRole('button', { name: 'Download' })).toBeInTheDocument();
    expect(within(rows[0]!).getByRole('link', { name: 'Run again' })).toHaveAttribute('href', '/jobs/1001/dataset/dsv_2/train?from=train-b');
    expect(within(rows[1]!).getByRole('link', { name: 'Run again' })).toHaveAttribute('href', '/jobs/1001/dataset/dsv_2/export?from=exp_1');
  });

  it('shows a run that is still going with its progress, not a state badge', async () => {
    const s = server({ outputs: { dsv_2: [output('train-r', { state: 'TRAINING', percent: 34 })] } });
    await renderApp('/jobs/1001/dataset', s);
    const bar = await screen.findByRole('progressbar');
    expect(bar).toHaveAttribute('aria-valuenow', '34');
  });

  it('names the first tools to try when nothing has been made yet', async () => {
    await renderApp('/jobs/1001/dataset', server());
    expect(await screen.findByText(/Nothing has been made from v2 yet/)).toBeInTheDocument();
  });

  it('downloads an export through a short link, asked for without a redirect', async () => {
    const s = server({ outputs: { dsv_2: [output('exp_1', { tool: 'export', kind: 'export', settings: { format: 'yolo', includeFrames: false }, result: { downloadPath: '/x' } })] } });
    s.on('GET', '/api/v1/jobs/:id/exports/:eid/download', () => json({ url: 'https://files.example/exp_1.zip' }));
    await renderApp('/jobs/1001/dataset', s);
    await userEvent.click(await screen.findByRole('button', { name: 'Download' }));
    await waitFor(() => expect(s.calls.some((c) => c.url.pathname.endsWith('/exports/exp_1/download') && c.url.searchParams.get('redirect') === 'false')).toBe(true));
  });

  it('offers no tools for a version that is still being built, and says so', async () => {
    const s = server({ versions: [version(1, { state: 'publishing', frameCount: 0 })] });
    await renderApp('/jobs/1001/dataset', s);
    expect(await screen.findByText('Publishing…')).toBeInTheDocument();
    expect(screen.queryByText('Build a model')).toBeNull();
  });

  it('points to Publish when there is no version yet', async () => {
    const s = server({ versions: [] });
    s.on('GET', '/api/v1/jobs/:id', () => workspace({ workflow: { ...OPEN, versions: 0 } }));
    await renderApp('/jobs/1001/dataset', s);
    expect(await screen.findByRole('link', { name: 'Publish a version' })).toHaveAttribute('href', '/jobs/1001/publish');
  });
});
