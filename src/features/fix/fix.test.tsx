import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import annotated from '@/test/fixtures/job-workspace-annotated.json';
import changedFixture from '@/test/fixtures/quality-issues-changed.json';
import issuesFixture from '@/test/fixtures/quality-issues.json';
import reanchorStarted from '@/test/fixtures/reanchor-started.json';
import reviewFrame from '@/test/fixtures/review-frame.json';
import { json, mockApi, type MockApi } from '@/test/mockApi.ts';
import { objectsNamedIn } from './issues.ts';
import { renderApp } from '@/test/renderApp.tsx';
import { operationPolling } from './FrameEditor.tsx';
import { checkPolling } from './FixPage.tsx';

function workspace() {
  return {
    ...annotated,
    workflow: {
      steps: { annotate: 'done', track: 'done', fix: 'available', review: 'locked', train: 'locked' },
      unlockedUpTo: 'fix',
      trackingOutOfDate: false,
    },
    video: { fileName: 'clip.mp4', width: 1280, height: 720, fps: 30, frameCount: 300 },
  };
}

interface Server {
  mock: MockApi;
  issueRequests: URLSearchParams[];
  patches: Array<{ action: string; frameIds: string[]; objectId?: number }>;
  reanchors: Array<{ items: Array<Record<string, unknown>> }>;
}

function server(page: unknown = issuesFixture): Server {
  const mock = mockApi();
  const s: Server = { mock, issueRequests: [], patches: [], reanchors: [] };
  mock.on('GET', '/api/v1/jobs', () => ({ items: [], total: 0, nextCursor: null }));
  mock.on('GET', '/api/v1/jobs/:id', () => workspace());
  mock.on('GET', '/api/v1/jobs/:id/quality-issues', (request) => {
    s.issueRequests.push(new URL(request.url).searchParams);
    return page;
  });
  mock.on('POST', '/api/v1/jobs/:id/dataset-links', async (request) => {
    const { paths } = (await request.json()) as { paths: string[] };
    return { links: Object.fromEntries(paths.map((p) => [p, `https://blob.test/${p}?sig=1`])) };
  });
  mock.on('PATCH', '/api/v1/jobs/:id/quality-issues', async (request) => {
    const body = (await request.json()) as { action: string; frameIds: string[] };
    s.patches.push(body);
    return { ...changedFixture, action: body.action, applied: body.frameIds };
  });
  mock.on('GET', '/api/v1/jobs/:id/review/frames/:n', () => ({ ...reviewFrame, imageUrl: 'https://blob.test/previews/000000.jpg?sig=1' }));
  mock.on('POST', '/api/v1/jobs/:id/reanchors', async (request) => {
    s.reanchors.push((await request.json()) as { items: Array<Record<string, unknown>> });
    return json({ ...reanchorStarted, operationId: 'op-1' }, 202);
  });
  mock.on('GET', '/api/v1/jobs/:id/reanchors/:op', () => ({ ...reanchorStarted, operationId: 'op-1', status: 'COMPLETED' }));
  return s;
}

beforeEach(() => {
  checkPolling.ms = 20;
  operationPolling.ms = 20;
});
afterEach(() => {
  checkPolling.ms = 1500;
  operationPolling.ms = 1500;
});

async function open(s: Server) {
  const view = await renderApp('/jobs/1001/fix', s.mock);
  await screen.findByRole('group', { name: 'Flagged frames' });
  return view;
}

const strip = () => screen.getByRole('group', { name: 'Flagged frames' });

describe('the fix step', () => {
  it('lists the flagged frames with their pictures and the totals', async () => {
    await open(server());
    expect(screen.getByText('2 of 40 frames flagged')).toBeInTheDocument();
    const frames = within(strip()).getAllByRole('button');
    expect(frames.map((f) => f.getAttribute('aria-label'))).toEqual(['Frame 0', 'Frame 20']);
    await waitFor(() => expect(strip().querySelectorAll('img')).toHaveLength(2));
    expect(strip().querySelectorAll('img')[0]).toHaveAttribute('src', 'https://blob.test/previews/000000.jpg?sig=1');
  });

  it('asks for the pictures of all frames in one request', async () => {
    const s = server();
    await open(s);
    await waitFor(() => expect(strip().querySelectorAll('img')).toHaveLength(2));
    expect(s.mock.callsTo('/api/v1/jobs/1001/dataset-links')).toHaveLength(1);
  });

  it('says so when the check has not been run, and when nothing is flagged', async () => {
    const empty = { items: [], summary: null, total: 0, nextCursor: null };
    await renderApp('/jobs/1001/fix', server(empty).mock);
    expect(await screen.findByText(/The quality check has not been run for this job\./)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Run the quality check' })).toBeEnabled();
  });

  it('the mouse wheel scrolls the strip sideways', async () => {
    await open(server());
    const row = strip();
    expect(row.scrollLeft).toBe(0);
    fireEvent.wheel(row, { deltaY: 120 });
    expect(row.scrollLeft).toBe(120);
  });

  it('click picks one frame, Ctrl+click adds, Shift+click picks a range', async () => {
    const many = {
      ...issuesFixture,
      items: ['000001', '000002', '000003', '000004'].map((frameId) => ({ frameId, fileName: `${frameId}.jpg`, errors: ['x'], warnings: [], status: 'pending' })),
    };
    await open(server(many));
    const frame = (n: number) => screen.getByRole('button', { name: `Frame ${n}` });
    await userEvent.click(frame(1));
    expect(frame(1)).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(frame(3), { ctrlKey: true });
    expect(screen.getByText('2 selected')).toBeInTheDocument();
    await userEvent.click(frame(2));
    fireEvent.click(frame(4), { shiftKey: true });
    expect(screen.getByText('3 selected')).toBeInTheDocument();
    expect([2, 3, 4].every((n) => frame(n).getAttribute('aria-pressed') === 'true')).toBe(true);
  });

  it('applies an action to the selected frames, showing progress while it runs and the result after', async () => {
    const s = server();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    s.mock.on('PATCH', '/api/v1/jobs/:id/quality-issues', async (request) => {
      const body = (await request.json()) as { action: string; frameIds: string[] };
      s.patches.push(body);
      await gate;
      return { action: body.action, applied: body.frameIds, skipped: [] };
    });
    await open(s);
    await userEvent.click(screen.getByRole('button', { name: 'Select all to check' }));
    expect(screen.getByText('2 selected')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Ignore 2 frames' }));
    expect(await screen.findByText('Ignore 2 frames…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Accept 2 frames' })).toBeDisabled(); // no second action while one runs
    release();
    expect(await screen.findByText('Ignore: 2 frames.')).toBeInTheDocument();
    expect(s.patches).toEqual([{ action: 'ignore', frameIds: ['000000', '000020'] }]);
  });

  it('marks the object the check named as not visible on every selected frame, using the object chosen in the FIX card', async () => {
    const s = server();
    await open(s);
    await userEvent.click(screen.getByRole('button', { name: 'Select all to check' }));
    const object = await screen.findByLabelText('Object to re-anchor');
    await waitFor(() => expect(object).toHaveValue('1')); // the fixture's issues name obj1
    const button = screen.getByRole('button', { name: 'Object not visible on 2 frames' });
    await waitFor(() => expect(button).toBeEnabled());
    expect(s.patches).toEqual([]); // nothing is sent until the button is pressed
    await userEvent.click(button);
    await waitFor(() => expect(s.patches).toEqual([{ action: 'mark-not-visible', frameIds: ['000000', '000020'], objectId: 1 }]));
  });

  it('skips just the frame in view when only one is picked', async () => {
    const s = server();
    await open(s);
    await userEvent.click(await screen.findByRole('button', { name: 'Ignore frame' }));
    await waitFor(() => expect(s.patches).toEqual([{ action: 'ignore', frameIds: ['000000'] }]));
  });

  it('moves between flagged frames with Previous and Next', async () => {
    await open(server());
    expect(await screen.findByText('Frame 1 of 2')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '← Previous' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Next →' }));
    expect(await screen.findByText('Frame 2 of 2')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Frame 20' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Next →' })).toBeDisabled();
  });

  it('names objects found in the check messages', () => {
    const issue = (errors: string[], warnings: string[] = []) => ({ frameId: '1', fileName: '', errors, warnings, status: 'pending' });
    expect(objectsNamedIn([issue(['obj3: empty mask'], ['obj1: jump']), issue(['obj3: again', 'nothing here'])])).toEqual([3, 1]);
    expect(objectsNamedIn([issue(['object 2 is odd'])])).toEqual([]);
  });

  it('resets the whole check after a confirmation, and not before', async () => {
    const s = server();
    await open(s);
    await userEvent.click(screen.getByRole('button', { name: 'Reset the check' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reset the quality check?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(s.patches).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Reset the check' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Reset the check' }));
    await waitFor(() => expect(s.patches).toEqual([{ action: 'reset', frameIds: [] }]));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('sends the status filter to the server', async () => {
    const s = server();
    await open(s);
    expect(s.issueRequests[0]!.get('status')).toBe('pending');
    await userEvent.selectOptions(screen.getByLabelText('Show'), 'ignored');
    await waitFor(() => expect(s.issueRequests.some((q) => q.get('status') === 'ignored')).toBe(true));
  });

  it('runs the quality check, follows it to the end and refreshes the list', async () => {
    const s = server();
    let polls = 0;
    s.mock.on('POST', '/api/v1/jobs/:id/quality-checks', () => json({ runId: 'chk-1', state: 'QUEUED', progress: 0 }, 202));
    s.mock.on('GET', '/api/v1/jobs/:id/quality-checks/:check', () => {
      polls += 1;
      return polls < 3 ? { runId: 'chk-1', state: 'RUNNING', progress: 50 } : { runId: 'chk-1', state: 'COMPLETED', progress: 100 };
    });
    await open(s);
    const before = s.issueRequests.length;
    await userEvent.click(screen.getByRole('button', { name: 'Run the check again' }));
    expect(await screen.findByText('Running the quality check…')).toBeInTheDocument();
    expect(await screen.findByText('Quality check finished.')).toBeInTheDocument();
    await waitFor(() => expect(s.issueRequests.length).toBeGreaterThan(before));
    expect(screen.queryByText('Running the quality check…')).toBeNull();
  });
});

describe('re-anchoring from a flagged frame', () => {
  it('shows what was found, and re-anchors only the objects whose box was moved, in one request', async () => {
    const s = server();
    await open(s);
    await userEvent.click(screen.getByRole('button', { name: 'Frame 0' }));
    const editor = await screen.findByRole('group', { name: 'Frame 0' });
    expect(screen.getByText('✕ Empty mask')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Re-annotate from this frame/ })).toBeDisabled();

    // Review frame boxes: object 1 at (10,20)-(40,60); the stage shows 1280x720 at half size.
    const svg = within(editor).getByRole('group', { name: 'Boxes on the current frame' });
    svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 640, height: 360, right: 640, bottom: 360, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    const box = await within(editor).findByRole('button', { name: 'car box' }, { timeout: 3000 }).catch(() => within(editor).getAllByRole('button').find((el) => el.getAttribute('data-object-id') === '1')!);
    fireEvent.pointerDown(box, { clientX: 10, clientY: 20, pointerId: 1 });
    fireEvent.pointerMove(svg, { clientX: 30, clientY: 20, pointerId: 1 });
    fireEvent.pointerUp(svg, { clientX: 30, clientY: 20, pointerId: 1 });

    const button = screen.getByRole('button', { name: /Re-annotate from this frame/ });
    expect(button).toBeEnabled();
    await userEvent.click(button);

    expect(await screen.findByText(/Re-anchored\./)).toBeInTheDocument();
    // A re-annotated frame is dealt with: the server is told, so it leaves the to-check list.
    expect(s.patches).toContainEqual({ action: 'mark-reannotated', frameIds: ['000000'] });
    expect(s.reanchors).toHaveLength(1);
    expect(s.reanchors[0]!.items).toHaveLength(1);
    expect(s.reanchors[0]!.items[0]).toMatchObject({ objectId: 1, startFrame: 0 });
    // The box moved 20 screen px right = 40 video px.
    expect((s.reanchors[0]!.items[0] as { bbox: { x1: number } }).bbox.x1).toBe(50);
  });

  it('a keyboard move of a box enables Re-annotate, just like a drag', async () => {
    const s = server();
    await open(s);
    await userEvent.click(screen.getByRole('button', { name: 'Frame 0' }));
    const editor = await screen.findByRole('group', { name: 'Frame 0' });
    expect(screen.getByRole('button', { name: /Re-annotate from this frame/ })).toBeDisabled();

    // Object 1 at (10,20)-(40,60) is selected by default in the Fix step.
    const box = await within(editor).findByRole('button', { name: 'car box' }, { timeout: 3000 });
    box.focus();
    await userEvent.keyboard('{ArrowRight}{ArrowRight}{ArrowDown}');
    expect(box).toHaveAttribute('x', '12');
    expect(box).toHaveAttribute('y', '21');

    const button = screen.getByRole('button', { name: /Re-annotate from this frame/ });
    expect(button).toBeEnabled();
    await userEvent.click(button);
    expect(await screen.findByText(/Re-anchored\./)).toBeInTheDocument();
    expect(s.reanchors).toHaveLength(1);
    expect(s.reanchors[0]!.items).toHaveLength(1);
    expect(s.reanchors[0]!.items[0]).toMatchObject({ objectId: 1, startFrame: 0 });
    // Two arrow presses right, one down: (10,20) -> (12,21).
    expect((s.reanchors[0]!.items[0] as { bbox: { x1: number; y1: number } }).bbox).toMatchObject({ x1: 12, y1: 21 });
  });
});
