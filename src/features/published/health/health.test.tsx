import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import ready from '@/test/fixtures/dataset-health-ready.json';
import { json, mockApi, type MockApi } from '@/test/mockApi.ts';
import { renderApp } from '@/test/renderApp.tsx';
import { startedAgo } from './HealthBox.tsx';
import { healthPolling } from './queries.ts';

const HEALTH = '/api/v1/datasets/ds_1/versions/dsv_3/health';
/** The Health tab of the dataset page; the old report address redirects to it. */
const TAB = '/datasets/ds_1?tab=health&version=dsv_3';

function server(health: () => unknown, opts: { jobDeleted?: boolean; readiness?: unknown[] } = {}) {
  const mock = mockApi();
  const version = { versionId: 'dsv_3', jobId: '1001', datasetId: 'ds_1', number: 3, name: 'v3', notes: '', createdAt: '2026-12-22T07:00:00+00:00', source: 'draft', state: 'ready', error: null, frameCount: 1240, classCounts: { 0: 5 }, classNames: { 0: 'forklift' }, split: { train: 992, val: 248 }, readiness: opts.readiness };
  mock.on('GET', '/api/v1/datasets/:id', () => ({ datasetId: 'ds_1', name: 'Forklift yard', createdAt: version.createdAt, updatedAt: version.createdAt, sourceJobIds: opts.jobDeleted ? [] : ['1001'], sourceVideo: 'yard.mp4', jobDeleted: opts.jobDeleted ?? false, versionCount: 1, newestVersion: version, frameCount: 1240, classCounts: { 0: 5 }, outputsCount: 0 }));
  mock.on('GET', '/api/v1/datasets/:id/versions', () => ({ items: [version] }));
  mock.on('GET', '/api/v1/datasets/:id/versions/:vid', () => version);
  mock.on('GET', '/api/v1/datasets/:id/versions/:vid/outputs', () => ({ items: [] }));
  mock.on('GET', '/api/v1/datasets/:id/versions/:vid/images', () => ({ items: [], total: 0, nextCursor: null, filters: { splits: {}, classes: [], findings: { checked: true, message: null, truncated: false, items: [{ reason: 'Near copy', images: 0 }] } }, frame: { width: 320, height: 180 }, pictures: { available: true, message: null, reason: null }, indexTruncated: false, skippedFiles: 0, skippedLines: 0 }));
  mock.on('GET', HEALTH, () => health() as object);
  return mock;
}

const withReport = (over: Record<string, unknown> = {}, summary: Record<string, unknown> = {}) => ({ ...ready, report: { ...ready.report, summary: { ...ready.report.summary, ...summary }, ...over } });
const posts = (mock: MockApi) => mock.calls.filter((c) => c.method === 'POST' && c.url.pathname === HEALTH);

afterEach(() => {
  healthPolling.ms = 2000;
});

describe('how long ago a check started', () => {
  const now = Date.parse('2026-12-22T08:00:00Z');
  const at = (secondsAgo: number) => new Date(now - secondsAgo * 1000).toISOString();
  it('counts seconds where the shared helper would say Just now', () => {
    expect(startedAgo(at(2), now)).toBe('just now');
    expect(startedAgo(at(40), now)).toBe('40 seconds ago');
    expect(startedAgo(at(59), now)).toBe('59 seconds ago');
    expect(startedAgo(at(180), now)).toBe('3 min ago');
  });
});

describe('the Health tab while it loads', () => {
  it('shows a skeleton and no report until the answer lands', async () => {
    healthPolling.ms = 30;
    await renderApp(TAB, server(() => new Promise<never>(() => undefined)));
    expect(await screen.findByRole('status', { name: 'Loading health' })).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
  });
});

describe('the Health tab of the dataset page', () => {
  it('shows the counts line, the headline and the checks, warnings first', async () => {
    await renderApp(TAB, server(() => ready));
    expect(await screen.findByText(/4 warnings, 3 notes, 2 passed\. Checked/)).toBeInTheDocument();
    expect(screen.getByText(/Warnings never block training\./)).toBeInTheDocument();
    const headline = screen.getByRole('region', { name: 'Headline' });
    expect(within(headline).getByText('Validation frames are near copies of training frames')).toBeInTheDocument();
    const checks = screen.getByRole('region', { name: 'Checks' });
    const statuses = within(checks).getAllByRole('row').slice(1).map((row) => within(row).getAllByRole('cell')[0]!.textContent);
    expect(statuses).toEqual(['Warning', 'Warning', 'Warning', 'Warning', 'Note', 'Note', 'Note', 'Passed', 'Passed']);
  });

  it('shows progress while checking, and reads again every 2 s until the check ends, then stops', async () => {
    healthPolling.ms = 30;
    let reads = 0;
    const mock = server(() => {
      reads += 1;
      return reads < 3 ? { state: 'running', percent: 46, error: null, startedAt: new Date(Date.now() - 40_000).toISOString(), finishedAt: null, report: null } : ready;
    });
    await renderApp(TAB, mock);
    expect(await screen.findByRole('progressbar', { name: 'Checking this version' })).toHaveAttribute('aria-valuenow', '46');
    expect(await screen.findByText(/4 warnings, 3 notes, 2 passed\. Checked/)).toBeInTheDocument();
    const after = mock.callsTo(HEALTH).length;
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(mock.callsTo(HEALTH).length).toBe(after);
  });

  it('offers Check this version for a version never checked; one click posts once and the tab moves to checking', async () => {
    let state: unknown = { state: 'none', percent: 0, error: null, startedAt: null, finishedAt: null, report: null };
    const mock = server(() => state);
    mock.on('POST', HEALTH, () => {
      state = { state: 'queued', percent: 0, error: null, startedAt: null, finishedAt: null, report: null };
      return json(state, 202);
    });
    await renderApp(TAB, mock);
    expect(await screen.findByText('This version has not been checked yet.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Check this version' }));
    expect(await screen.findByRole('progressbar', { name: 'Checking this version' })).toBeInTheDocument();
    expect(posts(mock)).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Check this version' })).not.toBeInTheDocument();
  });

  it('says why a check failed and checks again with one request', async () => {
    let state: unknown = { state: 'failed', percent: 0, error: 'The source video could not be opened.', startedAt: null, finishedAt: null, report: null };
    const mock = server(() => state);
    mock.on('POST', HEALTH, () => {
      state = { state: 'queued', percent: 0, error: null, startedAt: null, finishedAt: null, report: null };
      return json(state, 202);
    });
    await renderApp(TAB, mock);
    expect(await screen.findByText('The check could not finish: The source video could not be opened.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Check again' }));
    expect(await screen.findByRole('progressbar', { name: 'Checking this version' })).toBeInTheDocument();
    expect(posts(mock)).toHaveLength(1);
  });

  it.each([409, 429])('shows the refusal of a %s inline and leaves the button', async (status) => {
    const mock = server(() => ({ state: 'none', percent: 0, error: null, startedAt: null, finishedAt: null, report: null }));
    mock.on('POST', HEALTH, () => json({ code: `http.${status}`, detail: 'A check for this version is already running.' }, status));
    await renderApp(TAB, mock);
    await userEvent.click(await screen.findByRole('button', { name: 'Check this version' }));
    const box = await screen.findByRole('region', { name: 'Not checked' });
    expect(await within(box).findByRole('alert')).toHaveTextContent('A check for this version is already running.');
    expect(screen.getByRole('button', { name: 'Check this version' })).toBeEnabled();
  });

  it('is not shown for a version that is not ready', async () => {
    const mock = server(() => ready);
    mock.on('GET', '/api/v1/datasets/:id/versions', () => ({ items: [{ versionId: 'dsv_3', jobId: '1001', datasetId: 'ds_1', number: 3, name: 'v3', notes: '', createdAt: '2026-12-22T07:00:00+00:00', source: 'draft', state: 'publishing', error: null }] }));
    await renderApp(TAB, mock);
    await screen.findByText('Publishing…');
    expect(mock.callsTo(HEALTH)).toHaveLength(0);
  });

  it('shows the readiness warnings as cards, with the way into the job when it exists', async () => {
    const readiness = [
      { code: 'class_rare', severity: 'warn', reason: 'pallet has 6 labelled boxes.', nextStep: 'Label more pallets in the job and publish again.', classIds: ['1'] },
      { code: 'small_dataset', severity: 'info', reason: '142 frames are labelled.', nextStep: 'Train now to see where it struggles.', classIds: [] },
    ];
    await renderApp(TAB, server(() => ready, { readiness }));
    const cards = await screen.findByRole('group', { name: 'Before training' });
    expect(within(cards).getByText('pallet has 6 labelled boxes.')).toBeInTheDocument();
    expect(within(cards).getByText('Label more pallets in the job and publish again.')).toBeInTheDocument();
    // Each card carries its own way into the job, as the mock shows.
    expect(within(cards).getAllByRole('link', { name: 'Fix labels in the job' })).toHaveLength(2);
  });

  it('leaves out the job link when the job is gone', async () => {
    const readiness = [{ code: 'few_frames', severity: 'warn', reason: 'Only 3 frames.', nextStep: 'Label more.', classIds: [] }];
    await renderApp(TAB, server(() => ready, { readiness, jobDeleted: true }));
    expect(await screen.findByText('Only 3 frames.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Fix labels in the job' })).toBeNull();
  });

  it('opens the Images tab with the finding chosen from a check that flags frames', async () => {
    const { router } = await renderApp(TAB, server(() => ready));
    const checks = await screen.findByRole('region', { name: 'Checks' });
    const row = within(checks).getByText('Validation next to training').closest('tr')!;
    await userEvent.click(within(row).getByRole('link', { name: 'Show images' }));
    await waitFor(() => expect(router.state.location.search).toMatchObject({ tab: 'images', finding: 'Near copy', version: 'dsv_3' }));
    expect(screen.getByRole('combobox', { name: 'Finding' })).toHaveTextContent('Near copy');
  });

  it('has no Show images link on a check whose reason no flagged frame carries', async () => {
    await renderApp(TAB, server(() => ready));
    const checks = await screen.findByRole('region', { name: 'Checks' });
    const row = within(checks).getByText('Tracks in both splits').closest('tr')!;
    expect(within(row).queryByRole('link', { name: 'Show images' })).toBeNull();
  });

  it('draws a class named like markup as text in the checks and in the chart', async () => {
    const hostile = '<img src=x onerror=alert(1)>';
    const doc = withReport({
      classes: [{ id: 0, name: hostile, trainInstances: 5, valInstances: 1 }],
      checks: [{ ...ready.report.checks[0]!, status: 'warning', reason: `Class ${hostile} has 1 validation box.` }],
    });
    const { container } = await renderApp(TAB, server(() => doc));
    expect(await screen.findByText(`Class ${hostile} has 1 validation box.`)).toBeInTheDocument();
    const chart = screen.getByRole('region', { name: 'Class balance by split' });
    await within(chart).findByRole('img', {}, { timeout: 8000 });
    expect(container.querySelector('img[src="x"]')).toBeNull();
    expect(within(chart).getAllByText(hostile).length).toBeGreaterThan(0);
  });

  it('shows the unit of each check count, falling back to "checked" for an unknown id', async () => {
    const extra = withReport({
      checks: [...ready.report.checks, { id: 'brand-new', title: 'Brand new check', needs: [], status: 'note', reason: 'A check the UI does not know.', nextStep: '', count: 5, total: 10 }],
    });
    await renderApp(TAB, server(() => extra));
    const checks = await screen.findByRole('region', { name: 'Checks' });
    const rowOf = (title: string) => within(checks).getByText(title).closest('tr')!;
    expect(rowOf('Masks').textContent).toContain('17 masks checked');
    expect(rowOf('Brand new check').textContent).toContain('5 / 10 checked');
  });

  it('shows a skipped check with its reason, last', async () => {
    const skipped = withReport({ checks: [{ ...ready.report.checks[0]!, status: 'skipped', reason: 'This version has no masks.', count: 0, total: 0, title: 'Masks' }, ...ready.report.checks.slice(1)] });
    await renderApp(TAB, server(() => skipped));
    const checks = await screen.findByRole('region', { name: 'Checks' });
    const rows = within(checks).getAllByRole('row');
    expect(within(rows[rows.length - 1]!).getByText('Skipped')).toBeInTheDocument();
    expect(within(rows[rows.length - 1]!).getByText('This version has no masks.')).toBeInTheDocument();
  });

  it('draws the four distribution charts with the Train and Validation legend', async () => {
    await renderApp(TAB, server(() => ready));
    await screen.findByRole('region', { name: 'Checks' });
    for (const title of ['Class balance by split', 'Box size', 'Objects per frame', 'Timeline']) {
      const box = screen.getByRole('region', { name: title });
      expect(await within(box).findByRole('img', { name: new RegExp(`^${title}`) }, { timeout: 8000 })).toBeInTheDocument();
    }
    expect(screen.getByRole('list', { name: 'Distribution series' })).toBeInTheDocument();
  });
});

describe('the old health address', () => {
  it('lands on the dataset page with the Health tab open', async () => {
    const { router } = await renderApp('/datasets/ds_1/dsv_3/health', server(() => ready));
    await waitFor(() => expect(router.state.location.pathname).toBe('/datasets/ds_1'));
    expect(router.state.location.search).toEqual({ version: 'dsv_3', tab: 'health' });
    expect(await screen.findByText(/4 warnings, 3 notes, 2 passed\. Checked/)).toBeInTheDocument();
  });
});

describe('the headline next step', () => {
  it('offers to upload a different video in place, and closing leaves the report unchanged', async () => {
    await renderApp(TAB, server(() => ready));
    const headline = await screen.findByRole('region', { name: 'Headline' });
    const nextStep = ready.report.headline!.nextStep;
    expect(within(headline).getByText(/Next step:/).parentElement!.textContent).toContain(nextStep);
    await userEvent.click(within(headline).getByRole('button', { name: 'Upload a different video' }));
    const dialog = await screen.findByRole('dialog', { name: 'New job' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'New job' })).toBeNull());
    expect(within(screen.getByRole('region', { name: 'Headline' })).getByText(/Next step:/).parentElement!.textContent).toContain(nextStep);
  });

  it('shows no button when the report has no headline', async () => {
    await renderApp(TAB, server(() => withReport({ headline: null })));
    expect(await screen.findByText(/4 warnings, 3 notes, 2 passed\. Checked/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Upload a different video' })).not.toBeInTheDocument();
  });
});
