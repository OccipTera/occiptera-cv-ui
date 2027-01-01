import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { json, mockApi } from '@/test/mockApi.ts';
import { renderApp } from '@/test/renderApp.tsx';
import type { VersionImage } from './queries.ts';

const CLASSES = [
  { classId: 0, name: 'car' },
  { classId: 1, name: 'truck' },
  { classId: 2, name: 'boat' },
  { classId: 3, name: 'bike' },
];

/** 120 synthetic images: the split alternates, every fourth is "both", every twelfth carries a finding. */
function images(count = 120): VersionImage[] {
  return Array.from({ length: count }, (_, frame) => ({
    frame,
    split: frame % 4 === 3 ? 'both' : frame % 2 === 0 ? 'train' : 'val',
    jobId: '1001',
    previewUrl: `/api/v1/preview/ds_1/${frame}`,
    boxes: [{ classId: frame % 4, className: CLASSES[frame % 4]!.name, box: [20, 30, 120, 80], outline: null }],
    findings: frame % 12 === 0 ? [{ reason: 'tiny boxes', detail: 'A box is under 8 px on its short side.' }] : [],
  }));
}

interface ServerOpts {
  fail?: number;
  pictures?: { available: boolean; message?: string | null; reason?: string | null };
  jobDeleted?: boolean;
}

/** The images endpoint's answer for one request, from the query the page sent: split, classId, finding, every, limit and cursor. */
function imagesResponse(request: Request, pictures?: { available: boolean; message?: string | null; reason?: string | null }): unknown {
  const url = new URL(request.url);
  const split = url.searchParams.get('split');
  const classId = url.searchParams.get('classId');
  const finding = url.searchParams.get('finding');
  const every = Number(url.searchParams.get('every') ?? '10');
  const limit = Number(url.searchParams.get('limit') ?? '48');
  const cursor = Number(url.searchParams.get('cursor') ?? '0');
  const all = images();
  let list = all;
  if (split) list = list.filter((image) => image.split === split || image.split === 'both');
  if (classId !== null) list = list.filter((image) => image.boxes.some((box) => box.classId === Number(classId)));
  if (finding) list = list.filter((image) => image.findings.some((entry) => entry.reason === finding));
  const stepped = list.filter((_, index) => index % every === 0);
  const page = stepped.slice(cursor, cursor + limit);
  return {
    items: page,
    total: stepped.length,
    nextCursor: cursor + limit < stepped.length ? String(cursor + limit) : null,
    filters: {
      splits: { train: all.filter((image) => image.split === 'train').length, val: all.filter((image) => image.split === 'val').length },
      classes: CLASSES.map((entry) => ({ ...entry, images: all.filter((image) => image.boxes.some((box) => box.classId === entry.classId)).length })),
      findings: { checked: true, message: null, truncated: false, items: [{ reason: 'tiny boxes', images: all.filter((image) => image.findings.length > 0).length }] },
    },
    frame: { width: 320, height: 180 },
    pictures: pictures ?? { available: true, message: null, reason: null },
    indexTruncated: false,
    skippedFiles: 0,
    skippedLines: 0,
  };
}

function server(opts: ServerOpts = {}) {
  const mock = mockApi();
  mock.on('GET', '/api/v1/datasets/:id', () => ({
    datasetId: 'ds_1', name: 'Street', createdAt: '2026-11-10T10:00:00+00:00', updatedAt: '2026-11-18T10:00:00+00:00', sourceJobIds: ['1001'],
    sourceVideo: 'street.mp4', jobDeleted: opts.jobDeleted ?? false, versionCount: 1, newestVersion: null, frameCount: 120,
    classCounts: { car: 30, truck: 30, boat: 30, bike: 30 }, outputsCount: 0,
  }));
  mock.on('GET', '/api/v1/datasets/:id/versions', () => ({
    items: [{ versionId: 'dsv_1', jobId: '1001', datasetId: 'ds_1', number: 1, name: 'v1', notes: '', createdAt: '2026-11-18T10:00:00+00:00', source: 'draft', state: 'ready', error: null, frameCount: 120, classCounts: { car: 30 }, split: { train: 90, val: 30 }, sizeBytes: 1 }],
  }));
  mock.on('GET', '/api/v1/datasets/:id/versions/:vid/images', (request) => {
    if (opts.fail) return json({ code: 'http.409', detail: 'busy' }, opts.fail);
    return imagesResponse(request, opts.pictures);
  });
  return mock;
}

const imagesCalls = (mock: ReturnType<typeof mockApi>) => mock.calls.filter((call) => call.url.pathname.endsWith('/images'));
const lastQuery = (mock: ReturnType<typeof mockApi>) => imagesCalls(mock)[imagesCalls(mock).length - 1]!.url.searchParams;

describe('the Images tab of the dataset page', () => {
  it('asks for every 10th image by default and every image after the switch', async () => {
    const mock = server();
    await renderApp('/datasets/ds_1', mock);
    await screen.findByRole('button', { name: 'Frame 000000' });
    expect(lastQuery(mock).get('every')).toBe('10');
    expect(lastQuery(mock).get('limit')).toBe('48');
    await userEvent.click(screen.getByRole('combobox', { name: 'How many images to show' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Every image' }));
    await waitFor(() => expect(lastQuery(mock).get('every')).toBe('1'));
  });

  it('puts the split, the class and the finding in the address and sends them to the API', async () => {
    const mock = server();
    const { router } = await renderApp('/datasets/ds_1', mock);
    await screen.findByRole('button', { name: 'Frame 000000' });
    await userEvent.click(screen.getByRole('radio', { name: /Validation/ }));
    await waitFor(() => expect(lastQuery(mock).get('split')).toBe('val'));
    expect(router.state.location.search).toMatchObject({ split: 'val' });
    await userEvent.click(screen.getByRole('button', { name: /car/ }));
    await waitFor(() => expect(lastQuery(mock).get('classId')).toBe('0'));
    expect(router.state.location.search).toMatchObject({ cls: '0' });
    await userEvent.click(screen.getByRole('combobox', { name: 'Finding' }));
    await userEvent.click(await screen.findByRole('option', { name: /tiny boxes/ }));
    await waitFor(() => expect(lastQuery(mock).get('finding')).toBe('tiny boxes'));
    expect(router.state.location.search).toMatchObject({ finding: 'tiny boxes' });
  });

  it('hides the boxes on the tiles and the side picture when the labels are off', async () => {
    await renderApp('/datasets/ds_1', server());
    await screen.findByRole('button', { name: 'Frame 000000' });
    expect(document.querySelectorAll('.di-tile svg rect').length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole('button', { name: /Labels/ }));
    await waitFor(() => expect(document.querySelectorAll('.di-tile svg rect').length).toBe(0));
    expect(document.querySelectorAll('.di-side svg rect').length).toBe(0);
  });

  it('lists the chosen frame boxes as text with their sizes and its findings', async () => {
    await renderApp('/datasets/ds_1?frame=0', server());
    expect(await screen.findByRole('heading', { name: 'Frame 000000' })).toBeInTheDocument();
    const boxes = screen.getByRole('list', { name: 'Boxes' });
    expect(within(boxes).getAllByRole('listitem')[0]).toHaveTextContent('car');
    expect(within(boxes).getAllByRole('listitem')[0]).toHaveTextContent('120 × 80 px');
    expect(screen.getByText('tiny boxes')).toBeInTheDocument();
    expect(screen.getByText('A box is under 8 px on its short side.')).toBeInTheDocument();
  });

  it('links Fix in Review to the job review at the frame', async () => {
    await renderApp('/datasets/ds_1?frame=20', server());
    await screen.findByRole('heading', { name: 'Frame 000020' });
    expect(screen.getByRole('link', { name: /Fix in Review/ })).toHaveAttribute('href', '/jobs/1001/review?frame=20');
    expect(screen.getByText('Opens this frame in the job. Publish again to put the fix in the next version.')).toBeInTheDocument();
  });

  it('disables Fix in Review with its reason when the job is deleted', async () => {
    await renderApp('/datasets/ds_1', server({ jobDeleted: true }));
    await screen.findByRole('button', { name: 'Frame 000000' });
    const fix = screen.getByRole('button', { name: /Fix in Review/ });
    expect(fix).toBeDisabled();
    expect(fix).toHaveAttribute('title', 'The job was deleted, so this frame cannot be opened.');
    expect(screen.getByText('The job was deleted, so this frame cannot be opened.')).toBeInTheDocument();
  });

  it('draws the boxes on a plain ground and says why when there are no pictures', async () => {
    await renderApp('/datasets/ds_1', server({ pictures: { available: false, message: 'The video was replaced.', reason: 'video_replaced' } }));
    await screen.findByRole('button', { name: 'Frame 000000' });
    expect(screen.getByRole('status')).toHaveTextContent('The video was replaced.');
    expect(document.querySelectorAll('.di-tile img').length).toBe(0);
    expect(document.querySelectorAll('.di-tile svg rect').length).toBeGreaterThan(0);
  });

  it('says no images match the filters and clears them', async () => {
    await renderApp('/datasets/ds_1?finding=nothing-here', server());
    expect(await screen.findByText('No images match these filters.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await screen.findByRole('button', { name: 'Frame 000000' });
  });

  it('says the version has no images when nothing is filtered', async () => {
    const mock = server();
    mock.on('GET', '/api/v1/datasets/:id/versions/:vid/images', () => ({ items: [], total: 0, nextCursor: null, filters: { splits: {}, classes: [], findings: { checked: true, message: null, truncated: false, items: [] } }, frame: { width: 320, height: 180 }, pictures: { available: true, message: null, reason: null }, indexTruncated: false, skippedFiles: 0, skippedLines: 0 }));
    await renderApp('/datasets/ds_1', mock);
    expect(await screen.findByText('This version has no images.')).toBeInTheDocument();
  });

  it('shows the error with Try again, and the 409 own words', async () => {
    const opts: ServerOpts = { fail: 409 };
    const mock = server(opts);
    await renderApp('/datasets/ds_1', mock);
    // The app also raises an error toast for the failed request; the page's own alert is the one holding its words.
    const alert = await screen.findByText('The files of this version cannot be read just now. Try again in a moment.');
    expect(alert.closest('[role="alert"]')).not.toBeNull();
    opts.fail = 0;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByRole('button', { name: 'Frame 000000' });
  });

  it('loads the next page with the cursor when Load more is pressed', async () => {
    const mock = server();
    await renderApp('/datasets/ds_1?every=all', mock);
    await screen.findByRole('button', { name: 'Frame 000000' });
    expect(screen.getAllByRole('button', { name: /^Frame / })).toHaveLength(48);
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(screen.getAllByRole('button', { name: /^Frame / })).toHaveLength(96));
    expect(lastQuery(mock).get('cursor')).toBe('48');
  });

  it('keeps the gallery when the next page fails and loads it on Try again', async () => {
    const mock = server();
    let failNext = true;
    let calls = 0;
    mock.on('GET', '/api/v1/datasets/:id/versions/:vid/images', (request) => {
      calls += 1;
      if (failNext && calls > 1) return json({ code: 'http.500', detail: 'The next page could not be read.' }, 500);
      return imagesResponse(request);
    });
    await renderApp('/datasets/ds_1?every=all', mock);
    await screen.findByRole('button', { name: 'Frame 000000' });
    expect(screen.getAllByRole('button', { name: /^Frame / })).toHaveLength(48);
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
    // The gallery keeps its tiles; the inline alert stands beside Load more, and the full error box is not there.
    const line = await screen.findByText('More images could not be loaded.');
    expect(line.closest('[role="alert"]')).not.toBeNull();
    expect(screen.getAllByRole('button', { name: /^Frame / })).toHaveLength(48);
    expect(screen.queryByText('The images could not be loaded.')).not.toBeInTheDocument();
    failNext = false;
    await userEvent.click(within(line.closest('[role="alert"]')!).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getAllByRole('button', { name: /^Frame / })).toHaveLength(96));
  });

  it('keeps the filter row mounted and focused while a changed filter loads', async () => {
    const mock = server();
    let release: (() => void) | undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let calls = 0;
    mock.on('GET', '/api/v1/datasets/:id/versions/:vid/images', async (request) => {
      calls += 1;
      if (calls > 1) await held;
      return imagesResponse(request);
    });
    await renderApp('/datasets/ds_1', mock);
    await screen.findByRole('button', { name: 'Frame 000000' });
    const chip = screen.getByRole('button', { name: /car/ });
    chip.focus();
    expect(chip).toHaveFocus();
    await userEvent.click(chip);
    // The second response is held open: the filter row is the same node, still in the document and still focused.
    expect(screen.getByRole('button', { name: /car/ })).toBe(chip);
    expect(chip).toBeInTheDocument();
    expect(chip).toHaveFocus();
    release!();
    await waitFor(() => expect(lastQuery(mock).get('classId')).toBe('0'));
    expect(screen.getByRole('button', { name: /car/ })).toBe(chip);
    expect(chip).toHaveFocus();
  });

  it('reaches a tile with Tab and selects it with Space', async () => {
    await renderApp('/datasets/ds_1', server());
    await screen.findByRole('button', { name: 'Frame 000000' });
    let reached = false;
    for (let press = 0; press < 60 && !reached; press++) {
      await userEvent.tab();
      reached = (document.activeElement as HTMLElement | null)?.classList.contains('di-tile') ?? false;
    }
    expect(reached).toBe(true);
    const frame = (document.activeElement as HTMLElement).getAttribute('aria-label');
    await userEvent.keyboard('{Space}');
    await waitFor(() => expect(document.activeElement).toHaveAttribute('aria-pressed', 'true'));
    expect(screen.getByRole('heading', { name: frame! })).toBeInTheDocument();
  });
});
