import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import annotated from '@/test/fixtures/job-workspace-annotated.json';
import problemStale from '@/test/fixtures/problem-stale.json';
import saved from '@/test/fixtures/annotations-saved.json';
import { json, mockApi, type MockApi } from '@/test/mockApi.ts';
import { renderApp } from '@/test/renderApp.tsx';

const VIDEO = { fileName: 'clip.mp4', width: 1280, height: 720, fps: 30, frameCount: 300 };

function workspace(over: Record<string, unknown> = {}) {
  return {
    ...annotated,
    workflow: { steps: { annotate: 'available', track: 'locked', fix: 'locked', review: 'locked', train: 'locked' }, unlockedUpTo: 'annotate' },
    video: VIDEO,
    media: { videoUrl: 'https://blob.test/video.mp4', thumbnailUrl: 'https://blob.test/t.jpg' },
    ...over,
  };
}

interface Server {
  mock: MockApi;
  puts: Array<{ ifMatch: string | null; body: { objects: Array<Record<string, unknown>>; classes: unknown } }>;
}

function server(ws: unknown = workspace(), put?: (n: number) => Response | unknown): Server {
  const mock = mockApi();
  const puts: Server['puts'] = [];
  mock.on('GET', '/api/v1/jobs', () => ({ items: [], total: 0, nextCursor: null }));
  // The workspace always reports the newest version, like the real server after a save.
  let latestEtag: string | null = null;
  mock.on('GET', '/api/v1/jobs/:id', () => (latestEtag ? { ...(ws as object), annotationsEtag: latestEtag } : ws));
  mock.on('GET', '/api/v1/jobs/:id/annotations', () => json({ classes: [], objects: [] }, 200, { etag: 'W/"fresh"' }));
  mock.on('PUT', '/api/v1/jobs/:id/annotations', async (request) => {
    puts.push({ ifMatch: request.headers.get('if-match'), body: await request.json() });
    const custom = put?.(puts.length);
    latestEtag = `W/"saved-${puts.length}"`;
    return custom ?? json(saved, 200, { etag: latestEtag });
  });
  return { mock, puts };
}

/** Make the overlay report a size, so a pointer position can be turned into video pixels (1280x720 shown at half size). */
function sizeStage() {
  const svg = screen.getByRole('group', { name: 'Boxes on the current frame' });
  svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 640, height: 360, right: 640, bottom: 360, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
  return svg;
}

function drag(svg: Element, from: [number, number], to: [number, number]) {
  fireEvent.pointerDown(svg, { clientX: from[0], clientY: from[1], pointerId: 1 });
  fireEvent.pointerMove(svg, { clientX: to[0], clientY: to[1], pointerId: 1 });
  fireEvent.pointerUp(svg, { clientX: to[0], clientY: to[1], pointerId: 1 });
}

async function open(s: Server) {
  const view = await renderApp('/jobs/1001/annotate', s.mock);
  await screen.findByRole('toolbar', { name: 'Tools' });
  return view;
}

async function goToFrame12() {
  // The seed of object 1 is on frame 12; picking it in the list jumps there.
  await userEvent.click(screen.getByRole('button', { name: /#1 car/ }));
}

describe('the annotate step', () => {
  it('lists the job\'s objects and shows the boxes that belong to the frame in view', async () => {
    await open(server());
    expect(screen.getByRole('button', { name: /#1 car/ })).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'car box' })).toBeNull(); // frame 0: nothing seeded here
    await goToFrame12();
    expect(await screen.findByRole('img', { name: 'car box' })).toBeInTheDocument();
    expect(screen.getByText('Frame 12')).toBeInTheDocument();
  });

  it('waits politely when the video details are not known yet', async () => {
    await open(server(workspace({ video: { fileName: 'clip.mp4' } })));
    expect(screen.getByText(/video details are not ready/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Draw' })).toBeDisabled();
  });

  it('draws a new object where the pointer went, in video pixels, on the frame in view', async () => {
    await open(server());
    await userEvent.click(screen.getByRole('button', { name: 'Draw' }));
    drag(sizeStage(), [100, 50], [300, 200]); // half-size display: doubled in the video
    const list = screen.getByRole('list', { name: 'Objects' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(within(list).getByRole('button', { name: /#2 car/ })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Unsaved changes');
    expect(screen.getByRole('img', { name: 'car box' })).toHaveAttribute('width', '400'); // (300-100) * 2
  });

  it('ignores a click that is too small to be a box', async () => {
    await open(server());
    await userEvent.click(screen.getByRole('button', { name: 'Draw' }));
    drag(sizeStage(), [100, 50], [101, 51]);
    expect(within(screen.getByRole('list', { name: 'Objects' })).getAllByRole('listitem')).toHaveLength(1);
  });

  it('draws over an existing box instead of moving it (drawing wins)', async () => {
    await open(server());
    await goToFrame12();
    await userEvent.click(screen.getByRole('button', { name: 'Draw' }));
    const svg = sizeStage();
    // The existing box covers video pixels (10,20)-(110,90) = screen (5,10)-(55,45); start inside it.
    drag(svg, [10, 15], [200, 150]);
    const items = within(screen.getByRole('list', { name: 'Objects' })).getAllByRole('listitem');
    expect(items).toHaveLength(2);
  });

  it('saves with the version it was based on, then shows everything saved', async () => {
    const s = server();
    await open(s);
    await userEvent.click(screen.getByRole('button', { name: 'Draw' }));
    drag(sizeStage(), [100, 50], [300, 200]);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('All changes saved'));
    expect(s.puts).toHaveLength(1);
    expect(s.puts[0]!.ifMatch).toBe(annotated.annotationsEtag);
    expect(s.puts[0]!.body.objects).toHaveLength(2);
    expect(s.puts[0]!.body.objects[1]).toMatchObject({ objectId: 2, classId: 0, className: 'car', startFrame: 0 });
    expect(s.puts[0]!.body.classes).toEqual([{ id: '0', name: 'car', color: '#ef4444' }]);
  });

  it('a second save uses the version the first one returned', async () => {
    const s = server();
    await open(s);
    await userEvent.click(screen.getByRole('button', { name: 'Draw' }));
    drag(sizeStage(), [100, 50], [300, 200]);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('All changes saved'));
    await userEvent.click(screen.getByRole('button', { name: 'Draw' }));
    drag(sizeStage(), [10, 10], [90, 90]);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(s.puts).toHaveLength(2));
    expect(s.puts[1]!.ifMatch).toBe('W/"saved-1"');
  });
});

describe('keyboard', () => {
  it('undo and redo work from the editor, and not from elsewhere on the page', async () => {
    await open(server());
    await userEvent.click(screen.getByRole('button', { name: 'Draw' }));
    drag(sizeStage(), [100, 50], [300, 200]);
    const list = () => within(screen.getByRole('list', { name: 'Objects' })).getAllByRole('listitem');
    expect(list()).toHaveLength(2);

    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true }); // not in the editor: ignored
    expect(list()).toHaveLength(2);

    const region = screen.getByLabelText('Annotation editor');
    fireEvent.keyDown(region, { key: 'z', ctrlKey: true });
    expect(list()).toHaveLength(1);
    fireEvent.keyDown(region, { key: 'z', ctrlKey: true, shiftKey: true });
    expect(list()).toHaveLength(2);
    fireEvent.keyDown(region, { key: 'z', ctrlKey: true });
    fireEvent.keyDown(region, { key: 'y', ctrlKey: true });
    expect(list()).toHaveLength(2);
  });

  it('Delete removes the selected box; typing in a text field never does', async () => {
    await open(server());
    await goToFrame12();
    const region = screen.getByLabelText('Annotation editor');
    const labelInput = screen.getByLabelText('New label name');
    labelInput.focus();
    fireEvent.keyDown(labelInput, { key: 'Delete' });
    fireEvent.keyDown(labelInput, { key: 'Backspace' });
    expect(screen.getByRole('button', { name: /#1 car/ })).toBeInTheDocument();

    fireEvent.keyDown(region, { key: 'Delete' });
    await waitFor(() => expect(screen.queryByRole('button', { name: /#1 car/ })).toBeNull());
    expect(screen.getByText(/No objects yet/)).toBeInTheDocument();
  });

  it('V and B switch tools', async () => {
    await open(server());
    const region = screen.getByLabelText('Annotation editor');
    fireEvent.keyDown(region, { key: 'b' });
    expect(screen.getByRole('button', { name: 'Draw' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.keyDown(region, { key: 'v' });
    expect(screen.getByRole('button', { name: 'Select' })).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('moving boxes', () => {
  it('a drag moves the selected box and is one undo step', async () => {
    await open(server());
    await goToFrame12();
    const svg = sizeStage();
    // Box (10,20)-(110,90) -> screen (5,10)-(55,45). Press inside, drag 20 screen px right (= 40 video px).
    const box = screen.getByRole('img', { name: 'car box' });
    fireEvent.pointerDown(box, { clientX: 20, clientY: 20, pointerId: 1 });
    fireEvent.pointerMove(svg, { clientX: 30, clientY: 20, pointerId: 1 });
    fireEvent.pointerMove(svg, { clientX: 40, clientY: 20, pointerId: 1 });
    fireEvent.pointerUp(svg, { clientX: 40, clientY: 20, pointerId: 1 });
    expect(screen.getByRole('img', { name: 'car box' })).toHaveAttribute('x', '50'); // 10 + 40
    expect(screen.getByRole('status')).toHaveTextContent('Unsaved changes');

    fireEvent.keyDown(screen.getByLabelText('Annotation editor'), { key: 'z', ctrlKey: true });
    expect(screen.getByRole('img', { name: 'car box' })).toHaveAttribute('x', '10');
    expect(screen.getByRole('status')).toHaveTextContent('All changes saved');
  });

  it('a resize handle changes only the edge it controls', async () => {
    await open(server());
    await goToFrame12();
    const svg = sizeStage();
    const box = screen.getByRole('img', { name: 'car box' });
    fireEvent.pointerDown(box, { clientX: 20, clientY: 20, pointerId: 1 }); // select it
    fireEvent.pointerUp(svg, { clientX: 20, clientY: 20, pointerId: 1 });
    const east = document.querySelector('[data-handle="e"]')!;
    fireEvent.pointerDown(east, { clientX: 55, clientY: 27, pointerId: 1 });
    fireEvent.pointerMove(svg, { clientX: 100, clientY: 27, pointerId: 1 });
    fireEvent.pointerUp(svg, { clientX: 100, clientY: 27, pointerId: 1 });
    const resized = screen.getByRole('img', { name: 'car box' });
    expect(resized).toHaveAttribute('x', '10');
    expect(resized).toHaveAttribute('width', '190'); // right edge to screen 100 = video 200
  });
});

describe('when the server has a newer version', () => {
  async function editAndSave(s: Server) {
    await open(s);
    await userEvent.click(screen.getByRole('button', { name: 'Draw' }));
    drag(sizeStage(), [100, 50], [300, 200]);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  }

  it('asks what to do, and "keep mine" saves again over the newer version', async () => {
    const s = server(workspace(), (n) => (n === 1 ? json(problemStale, 412) : undefined));
    await editAndSave(s);
    const dialog = await screen.findByRole('dialog', { name: 'Someone else changed this job' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Keep mine' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(s.puts).toHaveLength(2);
    expect(s.puts[1]!.ifMatch).toBe('W/"fresh"'); // the version fetched just now
    expect(screen.getByRole('status')).toHaveTextContent('All changes saved');
  });

  it('"load their version" drops my edits and shows the server\'s objects', async () => {
    const s = server(workspace(), () => json(problemStale, 412));
    await editAndSave(s);
    const dialog = await screen.findByRole('dialog', { name: 'Someone else changed this job' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Load their version' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(within(screen.getByRole('list', { name: 'Objects' })).getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByRole('status')).toHaveTextContent('All changes saved');
  });
});

describe('leaving with unsaved work', () => {
  it('asks first; "Stay" keeps the page and the edits', async () => {
    const s = server();
    const { router } = await open(s);
    await userEvent.click(screen.getByRole('button', { name: 'Draw' }));
    drag(sizeStage(), [100, 50], [300, 200]);
    void router.navigate({ to: '/jobs' });
    const dialog = await screen.findByRole('dialog', { name: 'Leave with unsaved changes?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Stay' }));
    expect(router.state.location.pathname).toBe('/jobs/1001/annotate');
    expect(within(screen.getByRole('list', { name: 'Objects' })).getAllByRole('listitem')).toHaveLength(2);
  });

  it('does not ask when everything is saved', async () => {
    const { router } = await open(server());
    await router.navigate({ to: '/jobs' });
    expect(router.state.location.pathname).toBe('/jobs');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('saving by itself', () => {
  afterEach(() => vi.useRealTimers());

  it('saves a moment after the last edit, once, not after every change', async () => {
    const s = server();
    await open(s);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); // after the page is up: waiting helpers need real timers
    fireEvent.click(screen.getByRole('button', { name: 'Draw' }));
    drag(sizeStage(), [100, 50], [300, 200]);
    fireEvent.click(screen.getByRole('button', { name: 'Draw' }));
    drag(sizeStage(), [10, 10], [90, 90]);
    expect(s.puts).toHaveLength(0);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    vi.useRealTimers();
    await waitFor(() => expect(s.puts).toHaveLength(1));
    expect(s.puts[0]!.body.objects).toHaveLength(3);
  });
});
