import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import annotated from '@/test/fixtures/job-workspace-annotated.json';
import changedFixture from '@/test/fixtures/quality-issues-changed.json';
import issuesFixture from '@/test/fixtures/quality-issues.json';
import reanchorStarted from '@/test/fixtures/reanchor-started.json';
import reviewFrame from '@/test/fixtures/review-frame.json';
import { json, mockApi, type MockApi } from '@/test/mockApi.ts';
import { renderApp } from '@/test/renderApp.tsx';
import { computeKeys } from '@/features/compute/queries.ts';
import { polling as runsPolling } from '@/features/runs/jobRuns.ts';
import { useToasts } from '@/shared/ui/toast.ts';
import { operationPolling } from './FrameEditor.tsx';

function workspace() {
  return {
    ...annotated,
    workflow: {
      steps: { annotate: 'done', track: 'done', review: 'attention', publish: 'attention', dataset: 'locked' },
      unlockedUpTo: 'fix',
      trackingOutOfDate: false,
    },
    video: { fileName: 'clip.mp4', width: 1280, height: 720, fps: 30, frameCount: 300 },
  };
}

interface Server {
  mock: MockApi;
  issueRequests: URLSearchParams[];
  frameRequests: number[];
  patches: Array<{ action: string; frameIds: string[]; objectId?: number }>;
  reanchors: Array<{ items: Array<Record<string, unknown>>; target?: unknown }>;
}

function server(page: unknown = issuesFixture): Server {
  const mock = mockApi();
  const s: Server = { mock, issueRequests: [], frameRequests: [], patches: [], reanchors: [] };
  mock.on('GET', '/api/v1/jobs', () => ({ items: [], total: 0, nextCursor: null }));
  mock.on('GET', '/api/v1/jobs/:id', () => workspace());
  mock.on('GET', '/api/v1/jobs/:id/quality-issues', (request) => {
    s.issueRequests.push(new URL(request.url).searchParams);
    return page;
  });
  mock.on('GET', '/api/v1/jobs/:id/dataset/files/content', () => new Response(new Blob(['x'], { type: 'image/jpeg' }), { status: 200 }));
  mock.on('PATCH', '/api/v1/jobs/:id/quality-issues', async (request) => {
    const body = (await request.json()) as { action: string; frameIds: string[] };
    s.patches.push(body);
    return { ...changedFixture, action: body.action, applied: body.frameIds };
  });
  mock.on('GET', '/api/v1/jobs/:id/review/frames/:n', (_request, params) => {
    s.frameRequests.push(Number(params.n));
    return { ...reviewFrame, imageUrl: `/api/v1/jobs/1001/dataset/files/content?path=previews/${String(params.n).padStart(6, '0')}.jpg` };
  });
  // No machines are paired in these tests: re-anchors go to the cloud.
  mock.on('GET', '/api/v1/compute/machines', () => ({ items: [] }));
  mock.on('POST', '/api/v1/jobs/:id/reanchors', async (request) => {
    s.reanchors.push((await request.json()) as { items: Array<Record<string, unknown>>; target?: unknown });
    return json({ ...reanchorStarted, operationId: 'op-1' }, 202);
  });
  mock.on('GET', '/api/v1/jobs/:id/reanchors/:op', () => ({ ...reanchorStarted, operationId: 'op-1', status: 'COMPLETED' }));
  return s;
}

beforeEach(() => {
  runsPolling.ms = 20;
  operationPolling.ms = 20;
});
afterEach(() => {
  runsPolling.ms = 5000;
  operationPolling.ms = 1500;
  // The toast store is shared by every test in the file and de-duplicates by key: a toast an
  // earlier test showed would swallow the one a later test looks for.
  useToasts.setState({ toasts: [] });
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
    // The totals sit in the Flagged frames card beside the frame, not in the toolbar.
    const summary = screen.getByLabelText('Flagged frames summary');
    expect(within(summary).getByText('2')).toBeInTheDocument();
    expect(within(summary).getByText('40')).toBeInTheDocument();
    expect(within(summary).getByText('flagged')).toBeInTheDocument();
    expect(within(summary).getByText('frames in all')).toBeInTheDocument();
    const frames = within(strip()).getAllByRole('button');
    expect(frames.map((f) => f.getAttribute('aria-label'))).toEqual(['Frame 0', 'Frame 20']);
    await waitFor(() => expect(strip().querySelectorAll('img')[0]).toHaveAttribute('data-source', '/api/v1/jobs/1001/dataset/files/content?path=previews/000000.jpg'));
    expect(strip().querySelectorAll('img')).toHaveLength(2);
  });

  it('reads each picture through the signed-in route, never from an open link', async () => {
    const s = server();
    await open(s);
    await waitFor(() => expect(strip().querySelectorAll('img')).toHaveLength(2));
    await waitFor(() => expect(s.mock.callsTo('/api/v1/jobs/1001/dataset/files/content').length).toBeGreaterThanOrEqual(2));
    expect(s.mock.callsTo('/api/v1/jobs/1001/dataset-links')).toHaveLength(0);
  });

  it('says so in place when nothing is flagged, inside Review, and does not leave the page', async () => {
    const empty = { items: [], summary: null, total: 0, nextCursor: null };
    const s = server(empty);
    // Hold the flagged list open so the in-place empty state can be seen before the Flagged switch turns off.
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    s.mock.on('GET', '/api/v1/jobs/:id/quality-issues', async () => {
      await gate;
      return empty;
    });
    // Inside Review the flagged view is embedded: the empty state is said in place, and the Flagged switch is turned off.
    const { router } = await renderApp('/jobs/1001/review?filter=flagged', s.mock);
    expect(await screen.findByRole('button', { name: 'Run the check again' })).toBeInTheDocument();
    // The empty state lives only a moment (the Flagged switch turns off right after it is said), so catch it at the
    // instant it is put in the document.
    let saidInPlace = false;
    const originalAppend = Node.prototype.appendChild;
    Node.prototype.appendChild = function <T extends Node>(node: T): T {
      if (node.nodeType === 1 && (node as unknown as Element).textContent?.includes('No frame is waiting for a decision')) saidInPlace = true;
      return originalAppend.call(this, node) as T;
    };
    release();
    // The Flagged switch is off and All frames stays in view.
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Flagged' })).toBeDisabled());
    expect(screen.getByRole('radio', { name: 'All frames' })).toBeEnabled();
    Node.prototype.appendChild = originalAppend;
    expect(saidInPlace).toBe(true); // said in place on the review page, not with a redirect
    expect(router.state.location.pathname).toBe('/jobs/1001/review');
  });

  it('loads the next page of frames as the strip is scrolled to its end, with no Load more button', async () => {
    const frame = (id: string) => ({ frameId: id, fileName: `${id}.jpg`, errors: ['x'], warnings: [], status: 'pending' });
    const pageOne = { items: [frame('000000')], summary: { flaggedFrames: 2, goodFrames: 38, totalFrames: 40 }, total: 2, nextCursor: 'c1' };
    const pageTwo = { items: [frame('000020')], summary: { flaggedFrames: 2, goodFrames: 38, totalFrames: 40 }, total: 2, nextCursor: null };
    const s = server(pageOne);
    s.mock.on('GET', '/api/v1/jobs/:id/quality-issues', (request) => {
      s.issueRequests.push(new URL(request.url).searchParams);
      return new URL(request.url).searchParams.get('cursor') === 'c1' ? pageTwo : pageOne;
    });
    // The test setup leaves IntersectionObserver off; stand one up that reports the watched node as visible.
    // The classes of the nodes watched with the strip as root (the strip's own sentinel; the pictures use a rootMargin).
    const watched: string[] = [];
    class FakeObserver {
      callback: (entries: Array<{ isIntersecting: boolean }>) => void;
      options?: { root?: Element | null };
      constructor(callback: (entries: Array<{ isIntersecting: boolean }>) => void, options?: { root?: Element | null }) {
        this.callback = callback;
        this.options = options;
      }
      observe(node: Element) {
        if (this.options?.root) watched.push(node.className);
        this.callback([{ isIntersecting: true }]);
      }
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal('IntersectionObserver', FakeObserver);
    await open(s);
    expect(within(strip()).getByRole('button', { name: 'Frame 0' })).toBeInTheDocument();
    // There is no Load more button any more; the end of the strip is watched instead, and it coming into
    // view brings the second page in.
    expect(screen.queryByRole('button', { name: 'Load more frames' })).toBeNull();
    await waitFor(() => expect(watched).toContain('issue-strip-end'));
    await waitFor(() => expect(within(strip()).getByRole('button', { name: 'Frame 20' })).toBeInTheDocument());
    await waitFor(() => expect(s.issueRequests.some((q) => q.get('cursor') === 'c1')).toBe(true));
  });

  it('shows a check that is running, with its percent, after a reload', async () => {
    const s = server();
    s.mock.on('GET', '/api/v1/jobs/:id/runs', () => ({
      items: [
        {
          runId: 'chk-9',
          jobId: '1001',
          kind: 'quality',
          state: 'RUNNING',
          percent: 60,
          stage: 'checking', // the stage name the worker reports
          currentFrame: null,
          totalFrames: null,
          etaSeconds: null,
          queuePosition: null,
          queuedAt: null,
          startedAt: null,
          finishedAt: null,
          error: null,
          ended: false,
          cancellable: true,
        },
      ],
    }));
    await open(s);
    // The running check is the shared run progress (stage and percent on one bar), not a spinner and a bar.
    expect(await screen.findByText('Quality check')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Quality check: Checking quality · 60%' })).toHaveAttribute('aria-valuenow', '60');
    expect(document.querySelector('.qc-spinner')).toBeNull();
    expect(document.querySelector('.qc-progress')).toBeNull();
    expect(s.mock.callsTo('/api/v1/jobs/1001/quality-checks')).toHaveLength(0); // a reload does not start a new check
  });

  it('shows a skeleton in the picture while the frame loads, after the short delay', async () => {
    const s = server();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    // Hold the first frame's answer open (the newest route wins).
    s.mock.on('GET', '/api/v1/jobs/:id/review/frames/:n', async () => {
      await gate;
      return { ...reviewFrame, imageUrl: '/api/v1/jobs/1001/dataset/files/content?path=previews/000000.jpg' };
    });
    await open(s);
    // No loose "Loading frame…" text while the picture is on its way.
    expect(screen.queryByText('Loading frame…')).toBeNull();
    vi.useFakeTimers();
    try {
      expect(document.querySelector('.skeleton')).toBeNull();
      act(() => {
        vi.advanceTimersByTime(300);
      });
      expect(screen.getByRole('status', { name: 'Loading frame' })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
    release();
    // The picture lands and takes the skeleton's place.
    await waitFor(() => expect(document.querySelector('img.issue-preview')).not.toBeNull());
    expect(document.querySelector('.skeleton-region')).toBeNull();
    expect(screen.getByRole('img', { name: 'Frame 0' })).toHaveAttribute('data-source', '/api/v1/jobs/1001/dataset/files/content?path=previews/000000.jpg');
  });

  it('the mouse wheel scrolls the strip sideways', async () => {
    await open(server());
    const row = strip();
    expect(row.scrollLeft).toBe(0);
    fireEvent.wheel(row, { deltaY: 120 });
    expect(row.scrollLeft).toBe(120);
  });

  it('a plain Shift+click picks a range from the frame in view, with no Ctrl needed', async () => {
    const many = {
      ...issuesFixture,
      items: ['000001', '000002', '000003', '000004'].map((frameId) => ({ frameId, fileName: `${frameId}.jpg`, errors: ['x'], warnings: [], status: 'pending' })),
    };
    await open(server(many));
    fireEvent.click(screen.getByRole('button', { name: 'Frame 3' }), { shiftKey: true });
    expect(screen.getByText('3 frames selected')).toBeInTheDocument(); // frames 1 to 3: the first was in view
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
    expect(screen.getByRole('button', { name: 'Previous flagged frame' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Next flagged frame' }));
    expect(await screen.findByText('Frame 2 of 2')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Frame 20' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Next flagged frame' })).toBeDisabled();
  });

  it('shows the server total in the frame counter before every page has loaded', async () => {
    const frame = (id: string) => ({ frameId: id, fileName: `${id}.jpg`, errors: ['x'], warnings: [], status: 'pending' });
    // One frame is loaded, but the server counts 223 flagged frames and offers a next page.
    const pageOne = { items: [frame('000000')], summary: { flaggedFrames: 223, goodFrames: 0, totalFrames: 223 }, total: 223, nextCursor: 'c1' };
    await open(server(pageOne));
    expect(await screen.findByText('Frame 1 of 223')).toBeInTheDocument();
  });

  it('lists every flagged frame and has no Show control', async () => {
    const s = server();
    await open(s);
    expect(s.issueRequests[0]!.get('status')).toBeNull(); // every flagged frame is listed until the check is run again
    expect(screen.queryByLabelText('Show')).toBeNull();
  });

});

describe('moving between flagged frames', () => {
  const many = (ids: string[]) => ({
    ...issuesFixture,
    items: ids.map((frameId) => ({ frameId, fileName: `${frameId}.jpg`, errors: ['obj1: empty mask'], warnings: [], status: 'pending' })),
  });

  it('prefetches the next 2 and the previous 1 flagged frames, the current one first', async () => {
    const s = server(many(['000000', '000020', '000040', '000060']));
    await open(s);
    // The frame in view is the first; the next two (20, 40) are asked for, and the previous one (none, it is first).
    await waitFor(() => expect(s.frameRequests).toContain(20));
    await waitFor(() => expect(s.frameRequests).toContain(40));
    expect(s.frameRequests).toContain(0); // the frame in view
    // Move to the second frame: now 40 and 60 are the next two, and 0 is the previous one.
    await userEvent.click(screen.getByRole('button', { name: 'Next flagged frame' }));
    await screen.findByText('Frame 2 of 4');
    await waitFor(() => expect(s.frameRequests).toContain(60));
    expect(s.frameRequests).toContain(20); // the frame in view now
  });

  it('keeps the same picture element when moving to the next flagged frame', async () => {
    const s = server(many(['000000', '000020']));
    await open(s);
    await waitFor(() => expect(document.querySelector('img.issue-preview')).not.toBeNull());
    const before = document.querySelector('img.issue-preview');
    await userEvent.click(screen.getByRole('button', { name: 'Next flagged frame' }));
    await screen.findByText('Frame 2 of 2');
    // The picture is not remounted: the same node carries the next frame's picture.
    await waitFor(() => expect(document.querySelector('img.issue-preview')).toBe(before));
  });

  it('does not carry the edits of one flagged frame to the next', async () => {
    const s = server(many(['000000', '000020']));
    await open(s);
    await userEvent.click(screen.getByRole('button', { name: 'Frame 0' }));
    const editor = await screen.findByRole('group', { name: 'Frame 0' });
    const svg = within(editor).getByRole('group', { name: 'Boxes on the current frame' });
    svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 640, height: 360, right: 640, bottom: 360, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    const box = await within(editor).findByRole('button', { name: 'car box' }, { timeout: 3000 });
    fireEvent.pointerDown(box, { clientX: 10, clientY: 20, pointerId: 1 });
    fireEvent.pointerMove(svg, { clientX: 30, clientY: 20, pointerId: 1 });
    fireEvent.pointerUp(svg, { clientX: 30, clientY: 20, pointerId: 1 });
    expect(screen.getByRole('button', { name: /Re-annotate from this frame/ })).toBeEnabled(); // the moved box is a change
    await userEvent.click(screen.getByRole('button', { name: 'Next flagged frame' }));
    await screen.findByText('Frame 2 of 2');
    // The new frame starts with no edits of its own.
    expect(screen.getByRole('button', { name: /Re-annotate from this frame/ })).toBeDisabled();
  });

  it('shows the error state for a frame whose picture failed, and loads on "Try again"', async () => {
    const s = server(many(['000000']));
    let fail = true;
    s.mock.on('GET', '/api/v1/jobs/:id/dataset/files/content', () => {
      if (fail) return json({ code: 'http.404', detail: 'not found' }, 404);
      return new Response(new Blob(['x'], { type: 'image/jpeg' }), { status: 200 });
    });
    await open(s);
    expect(await screen.findByText('This frame’s picture could not load.')).toBeInTheDocument();
    // The boxes overlay is held back with the error.
    expect(screen.queryByRole('group', { name: 'Boxes on the current frame' })).toBeNull();
    fail = false;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getByRole('img', { name: 'Frame 0' })).toBeInTheDocument());
  });

  it('Next stays enabled and loads the next page at the end of the loaded frames', async () => {
    const frame = (id: string) => ({ frameId: id, fileName: `${id}.jpg`, errors: ['x'], warnings: [], status: 'pending' });
    const pageOne = { items: [frame('000000')], summary: { flaggedFrames: 2, goodFrames: 38, totalFrames: 40 }, total: 2, nextCursor: 'c1' };
    const pageTwo = { items: [frame('000020')], summary: { flaggedFrames: 2, goodFrames: 38, totalFrames: 40 }, total: 2, nextCursor: null };
    const s = server(pageOne);
    s.mock.on('GET', '/api/v1/jobs/:id/quality-issues', (request) => {
      s.issueRequests.push(new URL(request.url).searchParams);
      return new URL(request.url).searchParams.get('cursor') === 'c1' ? pageTwo : pageOne;
    });
    await open(s);
    // The only loaded frame is the last one, but the server holds a next page, so Next is not dead.
    expect(screen.getByRole('button', { name: 'Next flagged frame' })).toBeEnabled();
    await userEvent.click(screen.getByRole('button', { name: 'Next flagged frame' }));
    expect(await screen.findByText('Frame 2 of 2')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Frame 20' })).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => expect(s.issueRequests.some((q) => q.get('cursor') === 'c1')).toBe(true));
  });

  it('Select all to check picks the frames of every page', async () => {
    const frame = (id: string) => ({ frameId: id, fileName: `${id}.jpg`, errors: ['x'], warnings: [], status: 'pending' });
    const pageOne = { items: [frame('000000'), frame('000010')], summary: { flaggedFrames: 3, goodFrames: 0, totalFrames: 3 }, total: 3, nextCursor: 'c1' };
    const pageTwo = { items: [frame('000020')], summary: { flaggedFrames: 3, goodFrames: 0, totalFrames: 3 }, total: 3, nextCursor: null };
    const s = server(pageOne);
    s.mock.on('GET', '/api/v1/jobs/:id/quality-issues', (request) => {
      s.issueRequests.push(new URL(request.url).searchParams);
      return new URL(request.url).searchParams.get('cursor') === 'c1' ? pageTwo : pageOne;
    });
    await open(s);
    await userEvent.click(screen.getByRole('button', { name: 'Select all to check' }));
    expect(await screen.findByText('3 frames selected')).toBeInTheDocument();
  });
  it('Select all to check ends when a page fails to load, keeps the loaded frames and can be used again', async () => {
    const frame = (id: string) => ({ frameId: id, fileName: `${id}.jpg`, errors: ['x'], warnings: [], status: 'pending' });
    const pageOne = { items: [frame('000000'), frame('000010')], summary: { flaggedFrames: 3, goodFrames: 0, totalFrames: 3 }, total: 3, nextCursor: 'c1' };
    const s = server(pageOne);
    let cursorRequests = 0;
    s.mock.on('GET', '/api/v1/jobs/:id/quality-issues', (request) => {
      if (new URL(request.url).searchParams.get('cursor') === 'c1') {
        cursorRequests += 1;
        return json({ title: 'boom' }, 500);
      }
      return pageOne;
    });
    await open(s);
    await userEvent.click(screen.getByRole('button', { name: 'Select all to check' }));
    expect(await screen.findByText('2 frames selected')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Select all to check' })).toBeEnabled());
    const seen = cursorRequests;
    expect(seen).toBeGreaterThan(0);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(cursorRequests).toBe(seen);
  });

  it('Select all to check is enabled and works when the first page has no pending frame but the next does', async () => {
    const frame = (id: string, status: string) => ({ frameId: id, fileName: `${id}.jpg`, errors: ['x'], warnings: [], status });
    const pageOne = { items: [frame('000000', 'accepted'), frame('000010', 'accepted')], summary: { flaggedFrames: 4, goodFrames: 0, totalFrames: 4 }, total: 4, nextCursor: 'c1' };
    const pageTwo = { items: [frame('000020', 'pending'), frame('000030', 'pending')], summary: { flaggedFrames: 4, goodFrames: 0, totalFrames: 4 }, total: 4, nextCursor: null };
    const s = server(pageOne);
    s.mock.on('GET', '/api/v1/jobs/:id/quality-issues', (request) => (new URL(request.url).searchParams.get('cursor') === 'c1' ? pageTwo : pageOne));
    await open(s);
    const button = screen.getByRole('button', { name: 'Select all to check' });
    expect(button).toBeEnabled();
    await userEvent.click(button);
    expect(await screen.findByText('2 frames selected')).toBeInTheDocument();
  });
});

describe('thumbnails and the picture cache', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('lets a thumbnail\u2019s picture go when it leaves the viewport, and takes it up again when it returns', async () => {
    const watching = new Map<Element, (entries: Array<{ isIntersecting: boolean }>) => void>();
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        callback: (entries: Array<{ isIntersecting: boolean }>) => void;
        constructor(callback: (entries: Array<{ isIntersecting: boolean }>) => void) {
          this.callback = callback;
        }
        observe(node: Element) {
          watching.set(node, this.callback);
        }
        unobserve() {}
        disconnect() {}
      },
    );
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:thumb');
    await open(server());
    const image = strip().querySelector('img')!;
    const see = (isIntersecting: boolean) => act(() => watching.get(image)!([{ isIntersecting }]));
    see(true);
    await waitFor(() => expect(image).toHaveAttribute('src', 'blob:thumb'));
    see(false);
    expect(image.getAttribute('src')).toMatch(/^data:/);
    see(true);
    await waitFor(() => expect(image).toHaveAttribute('src', 'blob:thumb'));
  });
});

describe('re-anchoring from a flagged frame', () => {
  const reanchorRun = (over: Record<string, unknown>) => ({
    runId: 'ra-1', jobId: '1001', kind: 'reanchor', state: 'RUNNING', percent: 0, stage: 'tracking', currentFrame: null, totalFrames: null,
    etaSeconds: null, queuePosition: null, queuedAt: null, startedAt: null, finishedAt: null, error: null, ended: false, cancellable: true, ...over,
  });

  it('shows a queued re-anchor of the job on any frame, after a reload, and holds back a second start', async () => {
    const s = server();
    s.mock.on('GET', '/api/v1/jobs/:id/runs', () => ({ items: [reanchorRun({ state: 'QUEUED', stage: 'queued' })] }));
    await open(s);
    const status = await screen.findByRole('status', { name: 'Re-anchor status' });
    expect(within(status).getByText('Re-anchor')).toBeInTheDocument();
    expect(within(status).getByText(/Waiting for a machine/)).toBeInTheDocument();
    expect(within(status).getByText(/Another one can be started when it ends/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Frame 0' }));
    await screen.findByRole('group', { name: 'Frame 0' });
    expect(screen.getByText('A re-anchor is already running for this job.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Re-annotate from this frame/ })).toBeDisabled();
    expect(s.reanchors).toHaveLength(0);
  });

  it('shows the percent and the time left of a running re-anchor, and removes the status when it ends', async () => {
    const s = server();
    let ended = false;
    s.mock.on('GET', '/api/v1/jobs/:id/runs', () => ({
      items: [ended ? reanchorRun({ state: 'COMPLETED', ended: true, percent: 100 }) : reanchorRun({ percent: 40, etaSeconds: 150, startedAt: '2026-01-01T00:00:00Z' })],
    }));
    await open(s);
    expect(await screen.findByRole('progressbar', { name: 'Re-anchor: Tracking · 40%' })).toHaveAttribute('aria-valuenow', '40');
    expect(screen.getByText(/3 min left/)).toBeInTheDocument();
    ended = true;
    await waitFor(() => expect(screen.queryByRole('status', { name: 'Re-anchor status' })).toBeNull(), { timeout: 3000 });
  });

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
    // No saved choice: the re-anchor goes to the cloud (no target sent).
    expect(s.reanchors[0]!.target).toBeUndefined();
  });

  it('explains a refused start (409) by pointing at the re-anchor that is running', async () => {
    const s = server();
    s.mock.on('POST', '/api/v1/jobs/:id/reanchors', () => json({ code: 'reanchor.in_progress', detail: 'A re-anchor is already in progress for this job.' }, 409));
    await open(s);
    await userEvent.click(screen.getByRole('button', { name: 'Frame 0' }));
    const editor = await screen.findByRole('group', { name: 'Frame 0' });
    const svg = within(editor).getByRole('group', { name: 'Boxes on the current frame' });
    svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 640, height: 360, right: 640, bottom: 360, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    const box = await within(editor).findByRole('button', { name: 'car box' }, { timeout: 3000 }).catch(() => within(editor).getAllByRole('button').find((el) => el.getAttribute('data-object-id') === '1')!);
    fireEvent.pointerDown(box, { clientX: 10, clientY: 20, pointerId: 1 });
    fireEvent.pointerMove(svg, { clientX: 30, clientY: 20, pointerId: 1 });
    fireEvent.pointerUp(svg, { clientX: 30, clientY: 20, pointerId: 1 });
    await userEvent.click(screen.getByRole('button', { name: /Re-annotate from this frame/ }));
    expect(await screen.findByText(/already running for this job\. Its progress is shown above the frames/)).toBeInTheDocument();
  });

  it('sends the saved re-anchor target when one is remembered', async () => {
    const s = server();
    // The user saved a machine for re-anchors (registered before the page renders).
    s.mock.on('GET', '/api/v1/me/preferences', () => ({ computeTargets: { 'reanchor.run': 'machine:AG01' } }));
    await open(s);
    await userEvent.click(screen.getByRole('button', { name: 'Frame 0' }));
    const editor = await screen.findByRole('group', { name: 'Frame 0' });
    const svg = within(editor).getByRole('group', { name: 'Boxes on the current frame' });
    svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 640, height: 360, right: 640, bottom: 360, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    const box = await within(editor).findByRole('button', { name: 'car box' }, { timeout: 3000 }).catch(() => within(editor).getAllByRole('button').find((el) => el.getAttribute('data-object-id') === '1')!);
    fireEvent.pointerDown(box, { clientX: 10, clientY: 20, pointerId: 1 });
    fireEvent.pointerMove(svg, { clientX: 30, clientY: 20, pointerId: 1 });
    fireEvent.pointerUp(svg, { clientX: 30, clientY: 20, pointerId: 1 });
    await userEvent.click(screen.getByRole('button', { name: /Re-annotate from this frame/ }));
    await waitFor(() => expect(s.reanchors).toHaveLength(1));
    // The saved choice is sent with the re-anchor (the result line names the machine, which the operation view lacks).
    expect(s.reanchors[0]!.target).toEqual({ type: 'machine', machineId: 'AG01' });
  });

  it('sends the machine without the device id when the saved re-anchor pins a GPU', async () => {
    const s = server();
    // The user saved a machine and a GPU for re-anchors (registered before the page renders).
    s.mock.on('GET', '/api/v1/me/preferences', () => ({ computeTargets: { 'reanchor.run': 'machine:AG01:GPU-0' } }));
    s.mock.on('GET', '/api/v1/compute/targets', () => ({
      default: 'cloud',
      targets: [
        { type: 'cloud', available: true },
        {
          type: 'machine',
          machineId: 'AG01',
          name: 'Desk PC',
          available: true,
          devices: [
            { deviceId: 'GPU-0', name: 'RTX 3090', vramMb: 24576, freeVramMb: 21000, available: true },
            { deviceId: 'GPU-1', name: 'RTX 3060', vramMb: 12288, freeVramMb: 12288, available: true },
          ],
        },
      ],
    }));
    const view = await open(s);
    // Wait until the targets list has been made and answered, so the saved choice is checked against it.
    await waitFor(() => expect(s.mock.callsTo('/api/v1/compute/targets')).toHaveLength(1));
    await waitFor(() => expect(view.queryClient.getQueryState(computeKeys.targets('reanchor.run'))?.status).toBe('success'));
    await userEvent.click(screen.getByRole('button', { name: 'Frame 0' }));
    const editor = await screen.findByRole('group', { name: 'Frame 0' });
    const svg = within(editor).getByRole('group', { name: 'Boxes on the current frame' });
    svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 640, height: 360, right: 640, bottom: 360, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    const box = await within(editor).findByRole('button', { name: 'car box' }, { timeout: 3000 }).catch(() => within(editor).getAllByRole('button').find((el) => el.getAttribute('data-object-id') === '1')!);
    fireEvent.pointerDown(box, { clientX: 10, clientY: 20, pointerId: 1 });
    fireEvent.pointerMove(svg, { clientX: 30, clientY: 20, pointerId: 1 });
    fireEvent.pointerUp(svg, { clientX: 30, clientY: 20, pointerId: 1 });
    await userEvent.click(screen.getByRole('button', { name: /Re-annotate from this frame/ }));
    await waitFor(() => expect(s.reanchors).toHaveLength(1));
    // The re-anchor never pins a GPU: the target carries the machine, and no device id.
    expect(s.reanchors[0]!.target).toEqual({ type: 'machine', machineId: 'AG01' });
    expect(s.reanchors[0]!.target).not.toHaveProperty('deviceId');
  });

  it('sends the machine the targets list shows when the saved re-anchor machine is gone', async () => {
    const s = server();
    // The user saved a machine for re-anchors that is no longer paired (registered before the page renders).
    s.mock.on('GET', '/api/v1/me/preferences', () => ({ computeTargets: { 'reanchor.run': 'machine:GONE' } }));
    s.mock.on('GET', '/api/v1/compute/targets', () => ({
      default: 'cloud',
      targets: [
        { type: 'cloud', available: true },
        { type: 'machine', machineId: 'AG01', name: 'Desk PC', available: true },
      ],
    }));
    const view = await open(s);
    // Wait until the targets list has been made and answered, so the saved choice is checked against it.
    await waitFor(() => expect(s.mock.callsTo('/api/v1/compute/targets')).toHaveLength(1));
    await waitFor(() => expect(view.queryClient.getQueryState(computeKeys.targets('reanchor.run'))?.status).toBe('success'));
    await userEvent.click(screen.getByRole('button', { name: 'Frame 0' }));
    const editor = await screen.findByRole('group', { name: 'Frame 0' });
    const svg = within(editor).getByRole('group', { name: 'Boxes on the current frame' });
    svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 640, height: 360, right: 640, bottom: 360, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    const box = await within(editor).findByRole('button', { name: 'car box' }, { timeout: 3000 }).catch(() => within(editor).getAllByRole('button').find((el) => el.getAttribute('data-object-id') === '1')!);
    fireEvent.pointerDown(box, { clientX: 10, clientY: 20, pointerId: 1 });
    fireEvent.pointerMove(svg, { clientX: 30, clientY: 20, pointerId: 1 });
    fireEvent.pointerUp(svg, { clientX: 30, clientY: 20, pointerId: 1 });
    await userEvent.click(screen.getByRole('button', { name: /Re-annotate from this frame/ }));
    await waitFor(() => expect(s.reanchors).toHaveLength(1));
    // The saved machine is gone: the re-anchor goes to the machine the list shows instead of earning a 404.
    expect(s.reanchors[0]!.target).toEqual({ type: 'machine', machineId: 'AG01' });
    // The result line names the machine (the machines list is empty here, so it says "your machine").
    expect(await screen.findByText(/^Re-anchored on /)).toBeInTheDocument();
    // The fallback is only sent: nothing was saved.
    expect(s.mock.callsTo('/api/v1/me/preferences').filter((call) => call.method === 'PATCH')).toHaveLength(0);
  });

  it('sends the cloud when the saved re-anchor machine is gone and none is paired', async () => {
    const s = server();
    s.mock.on('GET', '/api/v1/me/preferences', () => ({ computeTargets: { 'reanchor.run': 'machine:GONE' } }));
    s.mock.on('GET', '/api/v1/compute/targets', () => ({ default: 'cloud', targets: [{ type: 'cloud', available: true }] }));
    const view = await open(s);
    await waitFor(() => expect(s.mock.callsTo('/api/v1/compute/targets')).toHaveLength(1));
    await waitFor(() => expect(view.queryClient.getQueryState(computeKeys.targets('reanchor.run'))?.status).toBe('success'));
    await userEvent.click(screen.getByRole('button', { name: 'Frame 0' }));
    const editor = await screen.findByRole('group', { name: 'Frame 0' });
    const svg = within(editor).getByRole('group', { name: 'Boxes on the current frame' });
    svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 640, height: 360, right: 640, bottom: 360, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    const box = await within(editor).findByRole('button', { name: 'car box' }, { timeout: 3000 }).catch(() => within(editor).getAllByRole('button').find((el) => el.getAttribute('data-object-id') === '1')!);
    fireEvent.pointerDown(box, { clientX: 10, clientY: 20, pointerId: 1 });
    fireEvent.pointerMove(svg, { clientX: 30, clientY: 20, pointerId: 1 });
    fireEvent.pointerUp(svg, { clientX: 30, clientY: 20, pointerId: 1 });
    await userEvent.click(screen.getByRole('button', { name: /Re-annotate from this frame/ }));
    await waitFor(() => expect(s.reanchors).toHaveLength(1));
    // The saved machine is gone and none is paired: the re-anchor goes to the cloud.
    expect(s.reanchors[0]!.target).toEqual({ type: 'cloud' });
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
