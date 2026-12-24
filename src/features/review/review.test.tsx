import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import annotated from '@/test/fixtures/job-workspace-annotated.json';
import issuesFixture from '@/test/fixtures/quality-issues.json';
import { json, mockApi, type MockApi } from '@/test/mockApi.ts';
import { renderApp } from '@/test/renderApp.tsx';
import { editsReducer, savePayload, type Edits } from './overrides.ts';

const TOTAL = 20;

function workspace(reviewDone = false, flaggedPending = 0, total = TOTAL) {
  return {
    ...annotated,
    workflow: {
      steps: { annotate: 'done', track: 'done', review: reviewDone ? 'done' : 'available', publish: 'available', dataset: 'locked' },
      unlockedUpTo: reviewDone ? 'train' : 'review',
      trackingOutOfDate: false,
      flaggedPending,
    },
    video: { fileName: 'clip.mp4', width: 1280, height: 720, fps: 30, frameCount: total },
  };
}

interface Server {
  mock: MockApi;
  frameRequests: number[];
  saves: Array<{ frames: Record<string, Record<string, number[] | null>> }>;
  patches: Array<{ action: string; frameIds: string[] }>;
  excluded: string[];
  saved: Record<number, Record<string, number[]>>;
  gates: Map<number, Promise<void>>;
}

function server(flaggedPending = 0, total = TOTAL): Server {
  const mock = mockApi();
  const s: Server = { mock, frameRequests: [], saves: [], patches: [], excluded: [], saved: {}, gates: new Map() };
  const finished = false;
  mock.on('GET', '/api/v1/jobs', () => ({ items: [], total: 0, nextCursor: null }));
  mock.on('GET', '/api/v1/jobs/:id', () => workspace(finished, flaggedPending, total));
  mock.on('GET', '/api/v1/jobs/:id/dataset/files/content', () => new Response(new Blob(['x'], { type: 'image/jpeg' }), { status: 200 }));
  const frameBody = (n: number) => ({
    frame: n,
    imageUrl: `/api/v1/jobs/1001/dataset/files/content?path=previews/${String(n).padStart(6, '0')}.jpg`,
    // Each frame's box sits at a different place, so mixing frames would show.
    boxes: [{ objectId: 1, bbox: [100 + n * 10, 100, 200, 120] }],
    overrides: s.saved[n] ?? {},
  });
  mock.on('GET', '/api/v1/jobs/:id/review/frames/:n', async (_request, params) => {
    const n = Number(params.n);
    s.frameRequests.push(n);
    await s.gates.get(n);
    return frameBody(n);
  });
  // The batch route the All frames view uses: the frames in [from, from + count), the ones past the end absent.
  mock.on('GET', '/api/v1/jobs/:id/review/frames', async (request) => {
    const query = new URL(request.url).searchParams;
    const from = Number(query.get('from') ?? 0);
    const count = Number(query.get('count') ?? 32);
    s.frameRequests.push(...Array.from({ length: Math.max(0, Math.min(count, total - from)) }, (_, index) => from + index));
    await s.gates.get(from);
    return { frames: Array.from({ length: Math.max(0, Math.min(count, total - from)) }, (_, index) => frameBody(from + index)) };
  });
  mock.on('PUT', '/api/v1/jobs/:id/review/overrides', async (request) => {
    const body = (await request.json()) as Server['saves'][number];
    s.saves.push(body);
    for (const [key, objs] of Object.entries(body.frames)) {
      const n = Number(key);
      s.saved[n] = { ...(s.saved[n] ?? {}) };
      for (const [id, box] of Object.entries(objs)) {
        if (box) s.saved[n]![id] = box;
        else delete s.saved[n]![id];
      }
    }
    return { status: 'ok', updated: 1, deleted: 0 };
  });
  mock.on('GET', '/api/v1/jobs/:id/quality-issues', () => ({
    ...issuesFixture,
    items: s.excluded.map((frameId) => ({ frameId, fileName: `${frameId}.jpg`, errors: [], warnings: [], status: 'ignored' })),
    total: s.excluded.length,
  }));
  mock.on('PATCH', '/api/v1/jobs/:id/quality-issues', async (request) => {
    const body = (await request.json()) as Server['patches'][number];
    s.patches.push(body);
    s.excluded = body.action === 'ignore' ? [...new Set([...s.excluded, ...body.frameIds])] : s.excluded.filter((f) => !body.frameIds.includes(f));
    return { action: body.action, applied: body.frameIds, skipped: [] };
  });
  return s;
}

function sizeStage() {
  const svg = screen.getByRole('group', { name: 'Boxes on the current frame' });
  svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 640, height: 360, right: 640, bottom: 360, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
  return svg;
}

/** The page's own status line (the stage keeps a separate one for keyboard announcements). */
function pageStatus() {
  return screen.getAllByRole('status').find((el) => el.classList.contains('visually-hidden'))!;
}

async function open(s: Server, path = '/jobs/1001/review') {
  const view = await renderApp(path, s.mock);
  await screen.findByText(/Frame 1 of 20/);
  await waitFor(() => expect(screen.getByRole('img', { name: 'Frame 1' })).toBeInTheDocument());
  return view;
}

async function dragBox(dx: number) {
  await waitFor(() => expect(screen.getAllByRole('button', { name: /^car.* box$/ })).toHaveLength(1));
  const svg = sizeStage();
  const box = screen.getByRole('button', { name: /^car.* box$/ });
  fireEvent.pointerDown(box, { clientX: 100, clientY: 100, pointerId: 1 });
  fireEvent.pointerMove(svg, { clientX: 100 + dx, clientY: 100, pointerId: 1 });
  fireEvent.pointerUp(svg, { clientX: 100 + dx, clientY: 100, pointerId: 1 });
}

describe('the review step', () => {
  it('shows the frame with its tracked boxes', async () => {
    await open(server());
    expect(screen.getByRole('img', { name: 'Frame 1' })).toHaveAttribute('data-source', '/api/v1/jobs/1001/dataset/files/content?path=previews/000000.jpg');
    await waitFor(() => expect(screen.getByRole('button', { name: 'car box' })).toHaveAttribute('x', '100'));
    expect(pageStatus()).toHaveTextContent('All edits saved');
  });

  it('opens on the frame the address names (a link from the health report), with all frames in view even when frames are flagged', async () => {
    await renderApp('/jobs/1001/review?frame=12', server(3).mock);
    await screen.findByText(/Frame 13 of 20/);
    expect(screen.queryByText(/Frame 1 of 20/)).not.toBeInTheDocument();
  });

  it('shows the frame id the Health report uses next to the position, and follows Next', async () => {
    await renderApp('/jobs/1001/review?filter=all&frame=5', server().mock);
    await screen.findByText(/Frame 6 of 20, id 000005/);
    const counter = document.querySelector('.review-frame-counter');
    expect(counter?.textContent).toMatch(/^6 \/ 20/);
    expect(document.querySelector('.review-frame-id')).toHaveTextContent('000005');
    await userEvent.click(screen.getByRole('button', { name: 'Next frame' }));
    await screen.findByText(/Frame 7 of 20, id 000006/);
    expect(document.querySelector('.review-frame-id')).toHaveTextContent('000006');
  });

  it('opens on the last frame when the address names one past the end', async () => {
    await renderApp('/jobs/1001/review?filter=all&frame=500', server().mock);
    await screen.findByText(/Frame 20 of 20/);
    expect(screen.getByText((_, el) => el?.tagName === 'SPAN' && el.textContent === '1 looked at')).toBeInTheDocument();
  });

  it.each(['-1', 'abc', '1.5', ''])('opens on the first frame for ?frame=%s', async (value) => {
    await renderApp(`/jobs/1001/review?filter=all&frame=${value}`, server().mock);
    await screen.findByText(/Frame 1 of 20/);
  });

  it('steps with the buttons, the slider and the arrow keys (only inside the review)', async () => {
    await open(server());
    await userEvent.click(screen.getByRole('button', { name: 'Next frame' }));
    await screen.findByText(/Frame 2 of 20/);
    fireEvent.change(screen.getByLabelText('Frame'), { target: { value: '7' } });
    await screen.findByText(/Frame 8 of 20/);
    fireEvent.keyDown(document.body, { key: 'ArrowRight' }); // not in the review: ignored
    expect(screen.getByText(/Frame 8 of 20/)).toBeInTheDocument();
    fireEvent.keyDown(screen.getByLabelText('Review'), { key: 'ArrowRight' });
    await screen.findByText(/Frame 9 of 20/);
    fireEvent.keyDown(screen.getByLabelText('Review'), { key: 'ArrowLeft', shiftKey: true });
    await screen.findByText(/Frame 1 of 20/);
  });

  it('the picture and the boxes always belong to the same frame, even when answers arrive late', async () => {
    const s = server();
    let release!: () => void;
    s.gates.set(5, new Promise<void>((resolve) => { release = resolve; }));
    await open(s);
    fireEvent.change(screen.getByLabelText('Frame'), { target: { value: '5' } }); // slow
    fireEvent.change(screen.getByLabelText('Frame'), { target: { value: '6' } }); // fast
    await screen.findByText(/Frame 7 of 20/);
    await waitFor(() => expect(screen.getByRole('img', { name: 'Frame 7' })).toHaveAttribute('data-source', expect.stringContaining('000006.jpg')));
    release(); // the slow answer for frame 5 arrives now
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(screen.getByRole('img', { name: 'Frame 7' })).toHaveAttribute('data-source', expect.stringContaining('000006.jpg'));
    expect(screen.getByRole('button', { name: 'car box' })).toHaveAttribute('x', '160'); // frame 6's box: 100 + 6 * 10
  });

  it('warms the next frames so stepping forward is instant', async () => {
    const s = server();
    await open(s);
    // The frames come in one window of 32, so the first frame's window already holds the ones ahead.
    await waitFor(() => expect(s.frameRequests).toEqual(expect.arrayContaining([0, 1, 2])));
    await userEvent.click(screen.getByRole('button', { name: 'Next frame' }));
    await screen.findByText(/Frame 2 of 20/);
    expect(s.frameRequests.filter((n) => n === 1)).toHaveLength(1); // frame 1 was already loaded
  });

  it('asks for the pictures of the frames ahead and behind, the current one first', async () => {
    const s = server();
    const asked: string[] = [];
    const realFetch = s.mock.fetch;
    s.mock.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : (input as Request).url;
      if (url.includes('/dataset/files/content')) asked.push(url);
      return (realFetch as typeof fetch)(input, init);
    }) as typeof fetch;
    try {
      await open(s);
      await waitFor(() => expect(asked.length).toBeGreaterThanOrEqual(4));
      // The current frame's picture is asked for first, then the ones ahead of it.
      expect(asked[0]).toContain('previews/000000.jpg');
      expect(asked.slice(1, 4).map((url) => url.match(/previews\/(\d+)\.jpg/)?.[1]).sort()).toEqual(['000001', '000002', '000003']);
    } finally {
      s.mock.fetch = realFetch;
    }
  });
});

describe('loading a frame', () => {
  it('shows skeletons in the picture and the boxes list while a frame loads, after the short delay', async () => {
    const s = server();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    // Hold the window that holds the first frames open, so the picture and the boxes list are both still loading.
    s.mock.on('GET', '/api/v1/jobs/:id/review/frames', async () => {
      await gate;
      return {
        frames: Array.from({ length: 3 }, (_, n) => ({
          frame: n,
          imageUrl: `/api/v1/jobs/1001/dataset/files/content?path=previews/${String(n).padStart(6, '0')}.jpg`,
          boxes: [{ objectId: 1, bbox: [100 + n * 10, 100, 200, 120] }],
          overrides: {},
        })),
      };
    });
    await renderApp('/jobs/1001/review', s.mock);
    await screen.findByText(/Frame 1 of 20/);
    // No loose "Loading frame…" / "Loading…" text while the frame is on its way.
    expect(screen.queryByText('Loading frame…')).toBeNull();
    expect(screen.queryByText('Loading…')).toBeNull();
    vi.useFakeTimers();
    try {
      expect(document.querySelector('.skeleton')).toBeNull();
      act(() => {
        vi.advanceTimersByTime(300);
      });
      expect(screen.getByRole('status', { name: 'Loading frame' })).toBeInTheDocument();
      expect(screen.getByRole('status', { name: 'Loading boxes' })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
    release();
    await waitFor(() => expect(document.querySelector('.skeleton')).toBeNull());
    await waitFor(() => expect(screen.getByRole('img', { name: 'Frame 1' })).toBeInTheDocument());
  });
});

describe('the picture on screen', () => {
  it('keeps the previous picture, dimmed and with a progress bar, while the next one is on its way', async () => {
    const s = server();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    // Hold the next frame's picture back from the start, so the prefetch cannot cache it before the jump.
    s.mock.on('GET', '/api/v1/jobs/:id/dataset/files/content', async (request) => {
      if ((new URL(request.url).searchParams.get('path') ?? '').includes('000001')) await gate;
      return new Response(new Blob(['x'], { type: 'image/jpeg' }), { status: 200 });
    });
    await open(s);
    await waitFor(() => expect(screen.getByRole('img', { name: 'Frame 1' })).toHaveAttribute('data-source', expect.stringContaining('000000.jpg')));
    fireEvent.change(screen.getByLabelText('Frame'), { target: { value: '1' } }); // the range slider holds the frame index
    // The previous picture stays on screen until the new one is decoded, dimmed, with a progress bar.
    expect(screen.getByRole('img', { name: 'Frame 2' })).toHaveAttribute('data-source', expect.stringContaining('000000.jpg'));
    expect(screen.getByRole('progressbar', { name: 'Loading the frame' })).toBeInTheDocument();
    release();
    await waitFor(() => expect(screen.getByRole('img', { name: 'Frame 2' })).toHaveAttribute('data-source', expect.stringContaining('000001.jpg')));
  });

  it('dims the old picture and shows a progress bar while a cold jump\'s data is on its way', async () => {
    const s = server(0, 100); // more frames than one window: a jump leaves the window behind
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    s.gates.set(32, gate); // the window holding frame 34 is slow
    await renderApp('/jobs/1001/review', s.mock);
    await screen.findByText(/Frame 1 of 100/);
    await waitFor(() => expect(screen.getByRole('img', { name: 'Frame 1' })).toHaveAttribute('data-source', expect.stringContaining('000000.jpg')));
    fireEvent.change(screen.getByLabelText('Frame'), { target: { value: '33' } }); // frame index 33: the next window
    // The old picture stays, dimmed, with a progress bar, while the new window is asked for.
    expect(screen.getByRole('img', { name: 'Frame 34' })).toHaveAttribute('data-source', expect.stringContaining('000000.jpg'));
    expect(screen.getByRole('progressbar', { name: 'Loading the frame' })).toBeInTheDocument();
    release();
    await waitFor(() => expect(screen.getByRole('img', { name: 'Frame 34' })).toHaveAttribute('data-source', expect.stringContaining('000033.jpg')));
  });

  it('shows the error state for a picture that failed, hides the boxes, and loads on "Try again"', async () => {
    const s = server();
    let fail = true;
    s.mock.on('GET', '/api/v1/jobs/:id/dataset/files/content', () => {
      if (fail) return json({ code: 'http.404', detail: 'not found' }, 404);
      return new Response(new Blob(['x'], { type: 'image/jpeg' }), { status: 200 });
    });
    await renderApp('/jobs/1001/review', s.mock);
    expect(await screen.findByText('This frame’s picture could not load.')).toBeInTheDocument();
    // The boxes overlay is held back with the error, as in the mock.
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Boxes on the current frame' })).toBeNull());
    fail = false;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getByRole('img', { name: 'Frame 1' })).toBeInTheDocument());
  });

  it('says so, instead of waiting for ever, when the batch has no such frame', async () => {
    const s = server();
    s.mock.on('GET', '/api/v1/jobs/:id/review/frames', () => ({ frames: [] }));
    await renderApp('/jobs/1001/review', s.mock);
    expect(await screen.findByText('This frame’s picture could not load.')).toBeInTheDocument();
    expect(screen.queryByRole('progressbar', { name: 'Loading the frame' })).toBeNull();
  });
});

describe('a frame without a picture', () => {
  it.each([null, ''])('says so and holds the boxes back, never showing the last frame\u2019s picture (%j)', async (none) => {
    const s = server();
    let url: string | null = none;
    s.mock.on('GET', '/api/v1/jobs/:id/review/frames', () => ({
      frames: [0, 1].map((n) => ({
        frame: n,
        imageUrl: n === 0 ? '/api/v1/jobs/1001/dataset/files/content?path=previews/000000.jpg' : url,
        boxes: [{ objectId: 1, bbox: [100, 100, 200, 120] }],
        overrides: {},
      })),
    }));
    await open(s);
    await userEvent.click(screen.getByRole('button', { name: 'Next frame' }));
    expect(await screen.findByText('This frame has no picture.')).toBeInTheDocument();
    expect(document.querySelector('img.review-preview')).toBeNull();
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Boxes on the current frame' })).toBeNull());
    url = '/api/v1/jobs/1001/dataset/files/content?path=previews/000001.jpg';
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getByRole('img', { name: 'Frame 2' })).toHaveAttribute('data-source', url));
  });
});

describe('prefetching across a window\u2019s edge', () => {
  it('asks for the pictures of the next window\u2019s frames before they are reached', async () => {
    const s = server(0, 100);
    await renderApp('/jobs/1001/review', s.mock);
    await screen.findByText(/Frame 1 of 100/);
    fireEvent.change(screen.getByLabelText('Frame'), { target: { value: '30' } });
    const asked = () => s.mock.calls.map((call) => decodeURIComponent(call.url.href)).join(' ');
    await waitFor(() => {
      expect(asked()).toContain('previews/000032.jpg');
      expect(asked()).toContain('previews/000033.jpg');
    });
  });
});

describe('editing boxes', () => {
  it('a moved box is unsaved until it is saved, then saved in one request in [x, y, w, h]', async () => {
    const s = server();
    await open(s);
    await dragBox(20); // 20 screen px = 40 video px
    expect(screen.getByRole('button', { name: /^car.* box$/ })).toHaveAttribute('x', '140');
    expect(pageStatus()).toHaveTextContent('Unsaved edits');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(pageStatus()).toHaveTextContent('All edits saved'));
    expect(s.saves).toEqual([{ frames: { '000000': { '1': [140, 100, 200, 120] } } }]);
  });

  it('saves by itself after a short pause', async () => {
    const s = server();
    await open(s);
    await dragBox(20);
    await waitFor(() => expect(s.saves).toHaveLength(1), { timeout: 5000 });
    await waitFor(() => expect(pageStatus()).toHaveTextContent('All edits saved'));
  });

  it('moving a box and putting it back is not a change', async () => {
    const s = server();
    await open(s);
    await dragBox(20);
    await dragBox(-20);
    expect(pageStatus()).toHaveTextContent('All edits saved');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('keeps edits from several frames and sends them together', async () => {
    const s = server();
    await open(s);
    await dragBox(20);
    await userEvent.click(screen.getByRole('button', { name: 'Next frame' }));
    await screen.findByText(/Frame 2 of 20/);
    await waitFor(() => expect(screen.getByRole('button', { name: 'car box' })).toHaveAttribute('x', '110'));
    await dragBox(10);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(s.saves).toHaveLength(1));
    expect(Object.keys(s.saves[0]!.frames)).toEqual(['000000', '000001']);
  });

  it('"undo my changes" drops the unsaved edits of this frame', async () => {
    await open(server());
    await dragBox(20);
    await userEvent.click(screen.getByRole('button', { name: 'Undo my changes on this frame' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'car box' })).toHaveAttribute('x', '100'));
    expect(pageStatus()).toHaveTextContent('All edits saved');
  });

  it('"use the tracked boxes" removes a saved edit', async () => {
    const s = server();
    s.saved[0] = { '1': [300, 100, 200, 120] };
    await open(s);
    await waitFor(() => expect(screen.getByRole('button', { name: /^car.* box$/ })).toHaveAttribute('x', '300'));
    await userEvent.click(screen.getByRole('button', { name: 'Use the tracked boxes' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(s.saves).toEqual([{ frames: { '000000': { '1': null } } }]));
  });

  it('asks before leaving with unsaved edits', async () => {
    const s = server();
    const { router } = await open(s);
    await dragBox(20);
    void router.navigate({ to: '/jobs' });
    const dialog = await screen.findByRole('dialog', { name: 'Leave with unsaved edits?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Stay' }));
    expect(router.state.location.pathname).toBe('/jobs/1001/review');
  });
});

describe('the boxes list', () => {
  it('each row is a real button that selects the box', async () => {
    await open(server());
    const row = screen.getByRole('button', { name: /car #1/ });
    expect(row).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(row);
    expect(row).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'car box' })).toHaveAttribute('aria-pressed', 'true');
    // And it works from the keyboard.
    row.focus();
    await userEvent.keyboard('{Enter}');
    expect(row).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('leaving frames out', () => {
  it('leaves the frame out and moves on to the next one that is still in', async () => {
    const s = server();
    s.excluded = ['000001'];
    await open(s);
    await userEvent.click(screen.getByRole('switch', { name: 'Include in dataset' }));
    expect(s.patches).toEqual([{ action: 'ignore', frameIds: ['000000'] }]);
    await screen.findByText(/Frame 3 of 20/); // frame 2 (index 1) was already out, so it is skipped
    // The figures are separate elements: the "left out" one says 2.
    const figures = within(screen.getByLabelText('Dataset summary'));
    const leftOut = figures.getByText('left out', { exact: false }).closest('span')!;
    expect(within(leftOut).getByText('2')).toBeInTheDocument();
  });

  it('shows a banner on a frame that is out, and puts it back on request', async () => {
    const s = server();
    s.excluded = ['000000'];
    await open(s);
    expect(await screen.findByText('Left out of training')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('switch', { name: 'Include in dataset' }));
    await waitFor(() => expect(screen.queryByText('Left out of training')).toBeNull());
    expect(s.patches).toEqual([{ action: 'restore', frameIds: ['000000'] }]);
  });

  it('E toggles it from the keyboard', async () => {
    const s = server();
    await open(s);
    fireEvent.keyDown(screen.getByLabelText('Review'), { key: 'e' });
    await waitFor(() => expect(s.patches).toHaveLength(1));
  });
});

describe('leaving the review', () => {
  it('has no "Finish review" step: Publish is what makes the result final, and the job bar\'s Publish opens the dialog', async () => {
    const s = server();
    await open(s);
    expect(screen.queryByRole('button', { name: 'Finish review' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Publish' }));
    expect(await screen.findByRole('dialog', { name: 'Publish a version' })).toBeInTheDocument();
  });

  it('opens on All frames when no flagged frame needs a decision, and lets the person switch views', async () => {
    const s = server();
    const { router } = await open(s);
    expect(screen.getByRole('radio', { name: 'All frames' })).toBeChecked();
    await userEvent.click(screen.getByRole('radio', { name: /^Flagged/ }));
    await waitFor(() => expect(router.state.location.search).toMatchObject({ filter: 'flagged' }));
    expect(router.state.location.pathname).toBe('/jobs/1001/review');
  });

  it('turns the Flagged switch off when the flagged view reports nothing, and keeps All frames in view', async () => {
    const s = server(); // nothing flagged in the workspace, so the switch may turn off
    s.mock.on('GET', '/api/v1/jobs/:id/quality-issues', () => ({ items: [], total: 0, nextCursor: null, summary: null }));
    // Open on Flagged from the address: the flagged view reports nothing, so the switch to it turns off
    // and All frames is what stays in view.
    await renderApp('/jobs/1001/review?filter=flagged', s.mock);
    const flagged = await screen.findByRole('radio', { name: /^Flagged/ });
    expect(flagged).toBeDisabled();
    expect(screen.getByRole('radio', { name: 'All frames' })).toBeChecked();
  });
});

describe('the frame cache between the Flagged and All frames views', () => {
  /** A server whose quality-issues list carries the flagged frames, plus the picture and machines the flagged editor needs. */
  function flaggedServer(): Server {
    const s = server(2);
    s.mock.on('GET', '/api/v1/jobs/:id/quality-issues', () => ({
      items: [
        { frameId: '000000', fileName: '000000.jpg', errors: ['obj1: empty mask'], warnings: [], status: 'pending' },
        { frameId: '000020', fileName: '000020.jpg', errors: ['obj1: large center jump'], warnings: [], status: 'pending' },
      ],
      total: 2,
      nextCursor: null,
      summary: { flaggedFrames: 2, goodFrames: 38, totalFrames: 40 },
    }));
    s.mock.on('GET', '/api/v1/jobs/:id/dataset/files/content', () => new Response(new Blob(['x'], { type: 'image/jpeg' }), { status: 200 }));
    s.mock.on('GET', '/api/v1/compute/machines', () => ({ items: [] }));
    return s;
  }

  it('Flagged then All frames shows the frame and its boxes', async () => {
    await renderApp('/jobs/1001/review?filter=flagged', flaggedServer().mock);
    await screen.findByRole('img', { name: 'Frame 0' }); // the flagged editor's picture
    await userEvent.click(screen.getByRole('radio', { name: 'All frames' }));
    await screen.findByText(/Frame 1 of 20/);
    await waitFor(() => expect(document.querySelector('.review-box-row')).not.toBeNull());
    expect(screen.queryByText('This job could not be opened')).toBeNull();
  });

  it('All frames then Flagged shows the boxes to fix', async () => {
    const { queryClient } = await renderApp('/jobs/1001/review?filter=all', flaggedServer().mock);
    await screen.findByText(/Frame 1 of 20/);
    await waitFor(() => expect(document.querySelector('.review-box-row')).not.toBeNull());
    // The production staleTime: a cached frame is not asked for again within 15 s.
    queryClient.setDefaultOptions({ queries: { retry: false, staleTime: 15_000 } });
    await userEvent.click(screen.getByRole('radio', { name: /^Flagged/ }));
    // Only the flagged editor has this control; the All frames box row is gone with the view switch.
    const object = await screen.findByRole('combobox', { name: 'Object to re-anchor' });
    expect(object).toHaveValue('1');
    expect(within(object).getByText('car #1')).toBeInTheDocument();
  });
});

describe('the edits themselves', () => {
  const box = { x1: 0, y1: 0, x2: 10, y2: 10 };

  it('collects edits per frame and drops only what was asked', () => {
    let edits: Edits = {};
    edits = editsReducer(edits, { type: 'set', frame: 3, objectId: 1, box: { box: { ...box, x2: 20 }, base: box } });
    edits = editsReducer(edits, { type: 'set', frame: 4, objectId: 2, box: null });
    expect(savePayload(edits)).toEqual({ '000003': { '1': [0, 0, 20, 10] }, '000004': { '2': null } });
    expect(savePayload(editsReducer(edits, { type: 'undoFrame', frame: 3 }))).toEqual({ '000004': { '2': null } });
    expect(editsReducer(edits, { type: 'clear' })).toEqual({});
  });

  it('an edit that equals what the server shows is not sent', () => {
    const edits = editsReducer({}, { type: 'set', frame: 1, objectId: 1, box: { box, base: box } });
    expect(savePayload(edits)).toEqual({});
  });
});
