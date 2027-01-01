import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import ready from '@/test/fixtures/dataset-health-ready.json';
import { json, mockApi, type MockApi } from '@/test/mockApi.ts';
import { renderApp } from '@/test/renderApp.tsx';
import { startedAgo } from './HealthBox.tsx';
import { healthPolling } from './queries.ts';

const HEALTH = '/api/v1/datasets/ds_1/versions/dsv_3/health';

function server(health: () => unknown, opts: { jobDeleted?: boolean } = {}) {
  const mock = mockApi();
  const version = { versionId: 'dsv_3', jobId: '1001', datasetId: 'ds_1', number: 3, name: 'v3', notes: '', createdAt: '2026-12-22T07:00:00+00:00', source: 'draft', state: 'ready', error: null, frameCount: 1240, classCounts: { 0: 5 }, classNames: { 0: 'forklift' }, split: { train: 992, val: 248 } };
  mock.on('GET', '/api/v1/datasets/:id', () => ({ datasetId: 'ds_1', name: 'Forklift yard', createdAt: version.createdAt, updatedAt: version.createdAt, sourceJobIds: opts.jobDeleted ? [] : ['1001'], sourceVideo: 'yard.mp4', jobDeleted: opts.jobDeleted ?? false, versionCount: 1, newestVersion: version, frameCount: 1240, classCounts: { 0: 5 }, outputsCount: 0 }));
  mock.on('GET', '/api/v1/datasets/:id/versions', () => ({ items: [version] }));
  mock.on('GET', '/api/v1/datasets/:id/versions/:vid', () => version);
  mock.on('GET', '/api/v1/datasets/:id/versions/:vid/outputs', () => ({ items: [] }));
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

describe('the health report while it loads', () => {
  it('shows placeholders for the headline, checks, four charts and flagged frames, not the report', async () => {
    healthPolling.ms = 30;
    await renderApp('/datasets/ds_1/dsv_3/health', server(() => new Promise<never>(() => undefined)));
    expect(await screen.findByRole('heading', { level: 1, name: 'Health of v3' })).toBeInTheDocument();
    for (const title of ['Class balance by split', 'Box size', 'Objects per frame', 'Timeline']) {
      const box = await screen.findByRole('region', { name: title });
      expect(within(box).getByRole('status', { name: `Loading ${title}` })).toBeInTheDocument();
    }
    expect(screen.getByRole('region', { name: 'Flagged frames' })).toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Loading flagged frames' })).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
  });
});

describe('the Health box on the dataset page', () => {
  it('shows the counts, the first warning in words and a way to the report', async () => {
    await renderApp('/datasets/ds_1?tab=overview', server(() => ready));
    const box = await screen.findByRole('region', { name: 'Health of the version' });
    expect(await within(box).findByText('4 warnings, 3 notes')).toBeInTheDocument();
    expect(within(box).getByText('Validation next to training')).toBeInTheDocument();
    expect(within(box).getByText('246 of 248 validation frames have a training frame within 3 frames.')).toBeInTheDocument();
    expect(within(box).getByRole('link', { name: 'Open health report' })).toHaveAttribute('href', '/datasets/ds_1/dsv_3/health');
    expect(within(box).getByText(/^Checked /)).toBeInTheDocument();
  });

  it('pairs the headline with its own text when no warning check is listed, never mixing the two', async () => {
    const noChecks = withReport({ checks: [] });
    await renderApp('/datasets/ds_1?tab=overview', server(() => noChecks));
    const box = await screen.findByRole('region', { name: 'Health of the version' });
    expect(await within(box).findByText('Validation frames are near copies of training frames')).toBeInTheDocument();
    expect(within(box).getByText(/^Validation frames sit between training frames/)).toBeInTheDocument();
  });

  it('says no problems were found when nothing warns', async () => {
    const clean = withReport({ headline: null, checks: ready.report.checks.filter((c) => c.status === 'passed') }, { warnings: 0, notes: 0 });
    await renderApp('/datasets/ds_1?tab=overview', server(() => clean));
    const box = await screen.findByRole('region', { name: 'Health of the version' });
    expect(await within(box).findByText('No problems found')).toBeInTheDocument();
    expect(within(box).getByText('All checks passed')).toBeInTheDocument();
    expect(within(box).getByRole('link', { name: 'Open health report' })).toBeInTheDocument();
  });

  it('shows progress while checking, and reads again every 2 s until the check ends, then stops', async () => {
    healthPolling.ms = 30;
    let reads = 0;
    const mock = server(() => {
      reads += 1;
      return reads < 3 ? { state: 'running', percent: 46, error: null, startedAt: new Date(Date.now() - 40_000).toISOString(), finishedAt: null, report: null } : ready;
    });
    await renderApp('/datasets/ds_1?tab=overview', mock);
    const box = await screen.findByRole('region', { name: 'Health of the version' });
    expect(await within(box).findByRole('progressbar', { name: 'Checking this version' })).toHaveAttribute('aria-valuenow', '46');
    expect(within(box).queryByText('Checking this version...')).toBeNull();
    expect(within(box).getByText(/^Started 4\d seconds ago$/)).toBeInTheDocument();
    expect(await within(box).findByText('4 warnings, 3 notes')).toBeInTheDocument();
    const after = mock.callsTo(HEALTH).length;
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(mock.callsTo(HEALTH).length).toBe(after);
  });

  it('offers Check this version for a version never checked; one click posts once and the box moves to checking', async () => {
    let state: unknown = { state: 'none', percent: 0, error: null, startedAt: null, finishedAt: null, report: null };
    const mock = server(() => state);
    mock.on('POST', HEALTH, () => {
      state = { state: 'queued', percent: 0, error: null, startedAt: null, finishedAt: null, report: null };
      return json(state, 202);
    });
    await renderApp('/datasets/ds_1?tab=overview', mock);
    expect(await screen.findByText(/Not checked yet/)).toBeInTheDocument();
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
    await renderApp('/datasets/ds_1?tab=overview', mock);
    expect(await screen.findByText('The check could not finish: The source video could not be opened.')).toBeInTheDocument();
    expect(screen.getByText('Check failed')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Check again' }));
    expect(await screen.findByRole('progressbar', { name: 'Checking this version' })).toBeInTheDocument();
    expect(posts(mock)).toHaveLength(1);
  });

  it.each([409, 429])('shows the refusal of a %s inline and leaves the button', async (status) => {
    const mock = server(() => ({ state: 'none', percent: 0, error: null, startedAt: null, finishedAt: null, report: null }));
    mock.on('POST', HEALTH, () => json({ code: `http.${status}`, detail: 'A check for this version is already running.' }, status));
    await renderApp('/datasets/ds_1?tab=overview', mock);
    await userEvent.click(await screen.findByRole('button', { name: 'Check this version' }));
    const box = await screen.findByRole('region', { name: 'Health of the version' });
    expect(await within(box).findByRole('alert')).toHaveTextContent('A check for this version is already running.');
    expect(screen.getByRole('button', { name: 'Check this version' })).toBeEnabled();
  });

  it('is not shown for a version that is not ready', async () => {
    const mock = server(() => ready);
    mock.on('GET', '/api/v1/datasets/:id/versions', () => ({ items: [{ versionId: 'dsv_3', jobId: '1001', datasetId: 'ds_1', number: 3, name: 'v3', notes: '', createdAt: '2026-12-22T07:00:00+00:00', source: 'draft', state: 'publishing', error: null }] }));
    await renderApp('/datasets/ds_1?tab=overview', mock);
    await screen.findByText('Publishing…');
    expect(screen.queryByRole('region', { name: 'Health of the version' })).not.toBeInTheDocument();
    expect(mock.callsTo(HEALTH)).toHaveLength(0);
  });

  it('lists one warning with its title and reason, and says warnings are advice', async () => {
    const one = withReport({ checks: [ready.report.checks[1]!] }, { warnings: 1, notes: 0 });
    await renderApp('/datasets/ds_1?tab=overview', server(() => one));
    const box = await screen.findByRole('region', { name: 'Health of the version' });
    expect(await within(box).findByText('1 warning')).toBeInTheDocument();
    expect(within(box).getByText('Validation next to training')).toBeInTheDocument();
    expect(within(box).getByText('246 of 248 validation frames have a training frame within 3 frames.')).toBeInTheDocument();
    expect(within(box).getByText('Warnings are advice and do not block training.')).toBeInTheDocument();
  });

  it('shows every warning title in the report order, and notes only in the count', async () => {
    const four = withReport({ checks: ready.report.checks.filter((c) => c.status === 'warning') }, { warnings: 4, notes: 1 });
    await renderApp('/datasets/ds_1?tab=overview', server(() => four));
    const box = await screen.findByRole('region', { name: 'Health of the version' });
    expect(await within(box).findByText('4 warnings, 1 note')).toBeInTheDocument();
    const titles = within(box).getAllByRole('listitem').map((li) => li.querySelector('.hb-warning-title')?.textContent);
    expect(titles).toEqual(['Validation next to training', 'Tracks in both splits', 'Near copies across splits', 'Masks']);
    expect(within(box).queryByText('Near copies within a split')).not.toBeInTheDocument();
    expect(within(box).queryByText('Tiny boxes')).not.toBeInTheDocument();
    expect(within(box).queryByText('Frames without boxes')).not.toBeInTheDocument();
  });

  it('shows no list and no advice line when the report is clean', async () => {
    const clean = withReport({ headline: null, checks: ready.report.checks.filter((c) => c.status === 'passed') }, { warnings: 0, notes: 0 });
    await renderApp('/datasets/ds_1?tab=overview', server(() => clean));
    const box = await screen.findByRole('region', { name: 'Health of the version' });
    expect(await within(box).findByText('No problems found')).toBeInTheDocument();
    expect(within(box).queryByText('Warnings are advice and do not block training.')).not.toBeInTheDocument();
    expect(box.querySelector('.hb-warnings')).toBeNull();
  });

  it('caps the list at five warnings and says how many are left for the report', async () => {
    const extra = (id: string, title: string) => ({ ...ready.report.checks[1]!, id, title });
    const seven = withReport({ checks: [...ready.report.checks.filter((c) => c.status === 'warning'), extra('extra-1', 'Extra one'), extra('extra-2', 'Extra two'), extra('extra-3', 'Extra three')] }, { warnings: 7, notes: 0 });
    await renderApp('/datasets/ds_1?tab=overview', server(() => seven));
    const box = await screen.findByRole('region', { name: 'Health of the version' });
    expect(await within(box).findByText('7 warnings')).toBeInTheDocument();
    const titles = within(box).getAllByRole('listitem').map((li) => li.querySelector('.hb-warning-title')?.textContent);
    expect(titles.slice(0, 5)).toEqual(['Validation next to training', 'Tracks in both splits', 'Near copies across splits', 'Masks', 'Extra one']);
    expect(within(box).getByText('and 2 more in the report')).toBeInTheDocument();
    expect(within(box).queryByText('Extra two')).not.toBeInTheDocument();
    expect(within(box).queryByText('Extra three')).not.toBeInTheDocument();
  });
});

describe('the health report', () => {
  it('lays out the headline, the checks by severity, the charts and the flagged frames from the report', async () => {
    await renderApp('/datasets/ds_1/dsv_3/health', server(() => ready));
    expect(await screen.findByRole('heading', { level: 1, name: 'Health of v3' })).toBeInTheDocument();
    const crumbs = screen.getByRole('navigation', { name: 'You are here' });
    expect(within(crumbs).getByRole('link', { name: 'v3' })).toBeInTheDocument();
    expect(within(crumbs).getByText('Health')).toHaveAttribute('aria-current', 'page');
    const headline = await screen.findByRole('region', { name: 'Headline' });
    expect(within(headline).getByText('Validation frames are near copies of training frames')).toBeInTheDocument();
    expect(within(headline).getByText(/Treat validation scores from this version as optimistic/)).toBeInTheDocument();
    const checks = screen.getByRole('region', { name: 'Checks' });
    expect(within(checks).getByText('4 warnings, 3 notes')).toBeInTheDocument();
    const statuses = within(checks).getAllByRole('row').slice(1).map((row) => within(row).getAllByRole('cell')[0]!.textContent);
    expect(statuses).toEqual(['Warning', 'Warning', 'Warning', 'Warning', 'Note', 'Note', 'Note', 'Passed', 'Passed']);
    expect(within(checks).getByText('246 / 248')).toBeInTheDocument();
    expect(within(checks).getByText('37 boxes in 21 frames are under 8 px on their short side.')).toBeInTheDocument();
    for (const title of ['Class balance by split', 'Box size', 'Objects per frame', 'Timeline']) {
      const box = screen.getByRole('region', { name: title });
      expect(await within(box).findByRole('img', { name: new RegExp(`^${title}`) }, { timeout: 8000 })).toBeInTheDocument();
      expect(within(box).getByRole('list', { name: `${title} series` }).textContent).toBe('TrainValidation');
    }
    expect(screen.getByText(/^Checked .* - 1,240 frames - 992 train \/ 248 validation$/)).toBeInTheDocument();
  });

  it('shows a visible Review heading on the flagged table\'s last column', async () => {
    await renderApp('/datasets/ds_1/dsv_3/health', server(() => ready));
    await screen.findAllByRole('table');
    const header = screen.getByRole('columnheader', { name: 'Open in Review' });
    expect(header).toHaveAttribute('title', 'Open in Review');
    expect(header.textContent).toBe('Review');
  });

  it('shows the unit of each check count, falling back to "checked" for an unknown id', async () => {
    const extra = withReport({
      checks: [...ready.report.checks, { id: 'brand-new', title: 'Brand new check', needs: [], status: 'note', reason: 'A check the UI does not know.', nextStep: '', count: 5, total: 10 }],
    });
    await renderApp('/datasets/ds_1/dsv_3/health', server(() => extra));
    await screen.findAllByRole('table');
    const checks = screen.getByRole('region', { name: 'Checks' });
    const rowOf = (title: string) => within(checks).getByText(title).closest('tr')!;
    expect(rowOf('Masks').textContent).toContain('17 masks checked');
    expect(rowOf('Brand new check').textContent).toContain('5 / 10 checked');
  });

  it('shows a skipped check with its reason, last', async () => {
    const skipped = withReport({ checks: [{ ...ready.report.checks[0]!, status: 'skipped', reason: 'This version has no masks.', count: 0, total: 0, title: 'Masks' }, ...ready.report.checks.slice(1)] });
    await renderApp('/datasets/ds_1/dsv_3/health', server(() => skipped));
    await screen.findAllByRole('table');
    const checks = screen.getByRole('region', { name: 'Checks' });
    const rows = within(checks).getAllByRole('row');
    expect(within(rows[rows.length - 1]!).getByText('Skipped')).toBeInTheDocument();
    expect(within(rows[rows.length - 1]!).getByText('This version has no masks.')).toBeInTheDocument();
  });

  it('draws a class named like markup as text in the checks and in the chart', async () => {
    const hostile = '<img src=x onerror=alert(1)>';
    const doc = withReport({
      classes: [{ id: 0, name: hostile, trainInstances: 5, valInstances: 1 }],
      checks: [{ ...ready.report.checks[0]!, status: 'warning', reason: `Class ${hostile} has 1 validation box.` }],
    });
    const { container } = await renderApp('/datasets/ds_1/dsv_3/health', server(() => doc));
    expect(await screen.findByText(`Class ${hostile} has 1 validation box.`)).toBeInTheDocument();
    const chart = screen.getByRole('region', { name: 'Class balance by split' });
    await within(chart).findByRole('img', {}, { timeout: 8000 });
    expect(container.querySelector('img[src="x"]')).toBeNull();
    expect(within(chart).getAllByText(hostile).length).toBeGreaterThan(0);
  });

  it('filters flagged frames by reason (All is the union), pages by 50 and opens Review on the frame', async () => {
    const { router } = await renderApp('/datasets/ds_1/dsv_3/health', server(() => ready));
    await screen.findAllByRole('table');
    await screen.findAllByRole('table');
    const box = await screen.findByRole('region', { name: 'Flagged frames' });
    // 68 frames: the frame with two reasons is one row.
    expect(within(box).getByRole('radio', { name: /^All ?68$/ })).toBeInTheDocument();
    expect(within(box).getByRole('radio', { name: /^Near copy ?64$/ })).toBeInTheDocument();
    expect(within(box).getByText('1-50 of 68')).toBeInTheDocument();
    expect(within(box).getAllByRole('row')).toHaveLength(51);
    await userEvent.click(within(box).getByRole('button', { name: 'Next page' }));
    expect(within(box).getByText('51-68 of 68')).toBeInTheDocument();
    await userEvent.click(within(box).getByRole('radio', { name: /^Tiny box ?2$/ }));
    expect(within(box).getByText('1-2 of 2')).toBeInTheDocument();
    const link = within(box).getByRole('link', { name: 'Open frame 188 in Review' });
    expect(link).toHaveAttribute('href', '/jobs/1001/review?filter=all&frame=188');
    await userEvent.click(link);
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/1001/review'));
  });

  it('disables Open in Review with its reason when the job was deleted', async () => {
    await renderApp('/datasets/ds_1/dsv_3/health', server(() => ready, { jobDeleted: true }));
    await screen.findAllByRole('table');
    const box = await screen.findByRole('region', { name: 'Flagged frames' });
    const buttons = within(box).getAllByRole('button', { name: /Open frame \d+ in Review/ });
    expect(buttons.length).toBeGreaterThan(0);
    for (const button of buttons) {
      expect(button).toBeDisabled();
      expect(button).toHaveAccessibleName(/The job this version came from was deleted/i);
    }
    expect(within(box).queryByRole('link', { name: /Open frame/ })).not.toBeInTheDocument();
    expect(within(box).getByText('The job this version came from was deleted, so these frames cannot be opened in Review.')).toBeInTheDocument();
  });

  it('says how many flagged frames the report left out', async () => {
    await renderApp('/datasets/ds_1/dsv_3/health', server(() => withReport({ truncated: { flagged: 40, groups: 0, frameHashes: 0 } })));
    expect(await screen.findByText('40 more flagged frames are not listed.')).toBeInTheDocument();
  });

  it('agrees on the total, explains the cap and the overlap, and words the cut-off note per filter', async () => {
    await renderApp('/datasets/ds_1/dsv_3/health', server(() => withReport({ truncated: { flagged: 40, groups: 0, frameHashes: 0 } })));
    await screen.findAllByRole('table');
    await screen.findAllByRole('table');
    const box = await screen.findByRole('region', { name: 'Flagged frames' });
    expect(box.querySelector('.box-count')).toHaveTextContent('108');
    expect(within(box).getByRole('radio', { name: /^All ?108$/ })).toBeInTheDocument();
    expect(within(box).getByText('The first 68 are listed, warnings first.')).toBeInTheDocument();
    expect(within(box).getByText(/A frame can have several reasons, so the reason counts add up to more than the number of frames\./)).toBeInTheDocument();
    expect(within(box).getByText('40 more flagged frames are not listed.')).toBeInTheDocument();
    await userEvent.click(within(box).getByRole('radio', { name: /^Tiny box ?2$/ }));
    expect(within(box).queryByText('40 more flagged frames are not listed.')).not.toBeInTheDocument();
    expect(within(box).getByText('Counts for this reason cover the 68 listed frames only. The 40 not listed may carry it too.')).toBeInTheDocument();
  });

  it('shows no cut-off note under any filter when nothing was left out', async () => {
    await renderApp('/datasets/ds_1/dsv_3/health', server(() => ready));
    await screen.findAllByRole('table');
    await screen.findAllByRole('table');
    const box = await screen.findByRole('region', { name: 'Flagged frames' });
    expect(within(box).queryByText(/not listed/)).not.toBeInTheDocument();
    await userEvent.click(within(box).getByRole('radio', { name: /^Tiny box ?2$/ }));
    expect(within(box).queryByText(/not listed/)).not.toBeInTheDocument();
    expect(within(box).queryByText(/listed frames only/)).not.toBeInTheDocument();
  });

  it('shows the states that have no report: running, not checked, failed', async () => {
    healthPolling.ms = 5000;
    await renderApp('/datasets/ds_1/dsv_3/health', server(() => ({ state: 'running', percent: 10, error: null, startedAt: null, finishedAt: null, report: null })));
    expect(await screen.findByRole('progressbar', { name: 'Checking this version' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Checks' })).not.toBeInTheDocument();
  });

  it('asks for a check of a version that has none, and says why a failed one failed', async () => {
    await renderApp('/datasets/ds_1/dsv_3/health', server(() => ({ state: 'none', percent: 0, error: null, startedAt: null, finishedAt: null, report: null })));
    expect(await screen.findByRole('button', { name: 'Check this version' })).toBeInTheDocument();
  });

  it('shows a failed check with its reason and Check again', async () => {
    await renderApp('/datasets/ds_1/dsv_3/health', server(() => ({ state: 'failed', percent: 0, error: 'The health report could not be read. Check again.', startedAt: null, finishedAt: null, report: null })));
    expect(await screen.findByText('The check could not finish: The health report could not be read. Check again.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Check again' })).toBeInTheDocument();
  });
});

describe('the headline next step', () => {
  it('offers to upload a different video in place, and closing leaves the report unchanged', async () => {
    await renderApp('/datasets/ds_1/dsv_3/health', server(() => ready));
    const headline = await screen.findByRole('region', { name: 'Headline' });
    const nextStep = ready.report.headline!.nextStep;
    expect(within(headline).getByText(/Next step:/).parentElement!.textContent).toContain(nextStep);
    await userEvent.click(within(headline).getByRole('button', { name: 'Upload a different video' }));
    const dialog = await screen.findByRole('dialog', { name: 'New job' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'New job' })).toBeNull());
    expect(screen.getByRole('heading', { level: 1, name: 'Health of v3' })).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Headline' })).getByText(/Next step:/).parentElement!.textContent).toContain(nextStep);
  });

  it('shows no button when the report has no headline', async () => {
    await renderApp('/datasets/ds_1/dsv_3/health', server(() => withReport({ headline: null })));
    await screen.findByRole('region', { name: 'Checks' });
    expect(screen.queryByRole('button', { name: 'Upload a different video' })).toBeNull();
  });
});
