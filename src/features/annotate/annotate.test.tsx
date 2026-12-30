import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import annotated from '@/test/fixtures/job-workspace-annotated.json';
import problemStale from '@/test/fixtures/problem-stale.json';
import saved from '@/test/fixtures/annotations-saved.json';
import { UploadHttpError } from '@/features/uploads/blockUploader.ts';
import { json, mockApi, type MockApi } from '@/test/mockApi.ts';
import { runBeforeSignIn } from '@/features/auth/msalAuth.ts';
import { renderApp } from '@/test/renderApp.tsx';
import { readDraft, writeDraft } from './draftBackup.ts';

const VIDEO = { fileName: 'clip.mp4', width: 1280, height: 720, fps: 30, frameCount: 300 };

function workspace(over: Record<string, unknown> = {}) {
  return {
    ...annotated,
    workflow: { steps: { annotate: 'available', track: 'locked', fix: 'locked', review: 'locked', train: 'locked' }, unlockedUpTo: 'annotate' },
    video: VIDEO,
    media: { videoUrl: '/api/v1/jobs/1001/video', thumbnailUrl: '/api/v1/jobs/1001/thumbnail' },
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

/** The page's own status line (the stage keeps a separate one for keyboard announcements). */
function pageStatus() {
  return screen.getAllByRole('status').find((el) => el.classList.contains('visually-hidden'))!;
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
    expect(screen.queryByRole('button', { name: 'car box' })).toBeNull(); // frame 0: nothing seeded here
    await goToFrame12();
    expect(await screen.findByRole('button', { name: 'car box' })).toBeInTheDocument();
    expect(screen.getByText('Frame 12')).toBeInTheDocument();
  });

  it('waits politely when the video details are not known yet', async () => {
    await open(server(workspace({ video: { fileName: 'clip.mp4' } })));
    expect(screen.getByText(/video details are not ready/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Draw box' })).toBeDisabled();
  });

  it('draws a new object where the pointer went, in video pixels, on the frame in view', async () => {
    await open(server());
    await userEvent.click(screen.getByRole('button', { name: 'Draw box' }));
    drag(sizeStage(), [100, 50], [300, 200]); // half-size display: doubled in the video
    const list = screen.getByRole('list', { name: 'Objects' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(within(list).getByRole('button', { name: /#2 car/ })).toBeInTheDocument();
    expect(pageStatus()).toHaveTextContent('Unsaved changes');
    expect(screen.getByRole('button', { name: 'car box' })).toHaveAttribute('width', '400'); // (300-100) * 2
  });

  it('ignores a click that is too small to be a box', async () => {
    await open(server());
    await userEvent.click(screen.getByRole('button', { name: 'Draw box' }));
    drag(sizeStage(), [100, 50], [101, 51]);
    expect(within(screen.getByRole('list', { name: 'Objects' })).getAllByRole('listitem')).toHaveLength(1);
  });

  it('draws over an existing box instead of moving it (drawing wins)', async () => {
    await open(server());
    await goToFrame12();
    await userEvent.click(screen.getByRole('button', { name: 'Draw box' }));
    const svg = sizeStage();
    // The existing box covers video pixels (10,20)-(110,90) = screen (5,10)-(55,45); start inside it.
    drag(svg, [10, 15], [200, 150]);
    const items = within(screen.getByRole('list', { name: 'Objects' })).getAllByRole('listitem');
    expect(items).toHaveLength(2);
  });

  it('saves with the version it was based on, then shows everything saved', async () => {
    const s = server();
    await open(s);
    await userEvent.click(screen.getByRole('button', { name: 'Draw box' }));
    drag(sizeStage(), [100, 50], [300, 200]);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(pageStatus()).toHaveTextContent('All changes saved'));
    expect(s.puts).toHaveLength(1);
    expect(s.puts[0]!.ifMatch).toBe(annotated.annotationsEtag);
    expect(s.puts[0]!.body.objects).toHaveLength(2);
    expect(s.puts[0]!.body.objects[1]).toMatchObject({ objectId: 2, classId: 0, className: 'car', startFrame: 0 });
    expect(s.puts[0]!.body.classes).toEqual([{ id: '0', name: 'car', color: '#ef4444' }]);
  });

  it('a second save uses the version the first one returned', async () => {
    const s = server();
    await open(s);
    await userEvent.click(screen.getByRole('button', { name: 'Draw box' }));
    drag(sizeStage(), [100, 50], [300, 200]);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(pageStatus()).toHaveTextContent('All changes saved'));
    await userEvent.click(screen.getByRole('button', { name: 'Draw box' }));
    drag(sizeStage(), [10, 10], [90, 90]);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(s.puts).toHaveLength(2));
    expect(s.puts[1]!.ifMatch).toBe('W/"saved-1"');
  });
});

describe('keyboard', () => {
  it('undo and redo work from the editor, and not from elsewhere on the page', async () => {
    await open(server());
    await userEvent.click(screen.getByRole('button', { name: 'Draw box' }));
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
    await userEvent.click(screen.getByRole('button', { name: 'Add label' }));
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
    expect(screen.getByRole('button', { name: 'Draw box' })).toHaveAttribute('aria-pressed', 'true');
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
    const box = screen.getByRole('button', { name: 'car box' });
    fireEvent.pointerDown(box, { clientX: 20, clientY: 20, pointerId: 1 });
    fireEvent.pointerMove(svg, { clientX: 30, clientY: 20, pointerId: 1 });
    fireEvent.pointerMove(svg, { clientX: 40, clientY: 20, pointerId: 1 });
    fireEvent.pointerUp(svg, { clientX: 40, clientY: 20, pointerId: 1 });
    expect(screen.getByRole('button', { name: 'car box' })).toHaveAttribute('x', '50'); // 10 + 40
    expect(pageStatus()).toHaveTextContent('Unsaved changes');

    fireEvent.keyDown(screen.getByLabelText('Annotation editor'), { key: 'z', ctrlKey: true });
    expect(screen.getByRole('button', { name: 'car box' })).toHaveAttribute('x', '10');
    expect(pageStatus()).toHaveTextContent('All changes saved');
  });

  it('a resize handle changes only the edge it controls', async () => {
    await open(server());
    await goToFrame12();
    const svg = sizeStage();
    const box = screen.getByRole('button', { name: 'car box' });
    fireEvent.pointerDown(box, { clientX: 20, clientY: 20, pointerId: 1 }); // select it
    fireEvent.pointerUp(svg, { clientX: 20, clientY: 20, pointerId: 1 });
    const east = document.querySelector('[data-handle="e"]')!;
    fireEvent.pointerDown(east, { clientX: 55, clientY: 27, pointerId: 1 });
    fireEvent.pointerMove(svg, { clientX: 100, clientY: 27, pointerId: 1 });
    fireEvent.pointerUp(svg, { clientX: 100, clientY: 27, pointerId: 1 });
    const resized = screen.getByRole('button', { name: 'car box' });
    expect(resized).toHaveAttribute('x', '10');
    expect(resized).toHaveAttribute('width', '190'); // right edge to screen 100 = video 200
  });
});

describe('keyboard editing of boxes', () => {
  // The fixture's object 1 "car" is seeded on frame 12 with the box (10,20)-(110,90) in video pixels.

  it('moves a selected box by one video pixel per arrow key, ten with Shift, and clamps at the frame', async () => {
    await open(server());
    await goToFrame12();
    const box = screen.getByRole('button', { name: 'car box' });
    box.focus();
    await userEvent.keyboard('{Enter}'); // select it
    expect(box).toHaveAttribute('aria-pressed', 'true');
    await userEvent.keyboard('{ArrowRight}{ArrowDown}');
    expect(box).toHaveAttribute('x', '11');
    expect(box).toHaveAttribute('y', '21');
    await userEvent.keyboard('{Shift>}{ArrowRight}{/Shift}');
    expect(box).toHaveAttribute('x', '21'); // 11 + 10
    await userEvent.keyboard('{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}');
    expect(box).toHaveAttribute('x', '0'); // clamped at the left edge
    expect(screen.getByTestId('stage-announcement')).toHaveTextContent('Box 1 moved to x 0, y 21');
    expect(pageStatus()).toHaveTextContent('Unsaved changes');
  });

  it('each key press is one undo step', async () => {
    await open(server());
    await goToFrame12();
    const box = screen.getByRole('button', { name: 'car box' });
    box.focus();
    await userEvent.keyboard('{Enter}{ArrowRight}{ArrowRight}');
    expect(box).toHaveAttribute('x', '12');
    const region = screen.getByLabelText('Annotation editor');
    fireEvent.keyDown(region, { key: 'z', ctrlKey: true });
    expect(box).toHaveAttribute('x', '11');
    fireEvent.keyDown(region, { key: 'z', ctrlKey: true });
    expect(box).toHaveAttribute('x', '10');
  });

  it('Alt+arrow resizes from the bottom-right, never below the minimum size or outside the frame', async () => {
    await open(server());
    await goToFrame12();
    const box = screen.getByRole('button', { name: 'car box' });
    box.focus();
    await userEvent.keyboard('{Enter}{Alt>}{ArrowRight}{/Alt}{Alt>}{ArrowDown}{/Alt}');
    expect(box).toHaveAttribute('width', '101'); // 100 + 1
    expect(box).toHaveAttribute('height', '71'); // 70 + 1
    await userEvent.keyboard('{Alt>}{ArrowLeft}{/Alt}');
    expect(box).toHaveAttribute('width', '100');
    await userEvent.keyboard('{Alt>}{ArrowLeft}{/Alt}'.repeat(98));
    expect(box).toHaveAttribute('width', '2'); // the minimum size
    expect(screen.getByTestId('stage-announcement')).toHaveTextContent('Box 1 resized to 2 by 71');
  }, 20_000);

  it('moves between boxes with [ and ] and keeps one tab stop', async () => {
    const ws = workspace({
      objects: [
        ...annotated.objects,
        { object_id: 2, class_id: 0, class_name: 'car', start_frame: 12, initial_bbox: { x1: 500, y1: 100, x2: 600, y2: 200 }, reanchors: null },
      ],
    });
    await open(server(ws));
    await goToFrame12();
    const boxes = screen.getAllByRole('button', { name: 'car box' });
    expect(boxes.map((b) => b.getAttribute('tabindex'))).toEqual(['0', '-1']);
    const stage = sizeStage();
    stage.focus();
    await userEvent.keyboard(']');
    expect(boxes[1]).toHaveFocus();
    expect(boxes.map((b) => b.getAttribute('tabindex'))).toEqual(['-1', '0']);
    await userEvent.keyboard('[[');
    expect(boxes[0]).toHaveFocus(); // wraps around
    expect(boxes.map((b) => b.getAttribute('tabindex'))).toEqual(['0', '-1']);
  });

  it('Enter in the draw tool creates a box in the middle of the frame and selects it', async () => {
    await open(server());
    await goToFrame12();
    await userEvent.click(screen.getByRole('button', { name: 'Draw box' }));
    sizeStage().focus();
    await userEvent.keyboard('{Enter}');
    const list = screen.getByRole('list', { name: 'Objects' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    const box = screen.getByRole('button', { name: 'car box', pressed: true });
    expect(box).toHaveAttribute('x', '544'); // centred: (1280 - 192) / 2
    expect(box).toHaveAttribute('y', '306'); // centred: (720 - 108) / 2
    expect(box).toHaveAttribute('width', '192'); // 15 % of 1280
    expect(box).toHaveAttribute('height', '108'); // 15 % of 720
    expect(box).toHaveAttribute('aria-pressed', 'true');
    expect(within(list).getByRole('button', { name: /#2 car/ })).toBeInTheDocument();
  });

  it('keeps the pointer drag working exactly as before', async () => {
    await open(server());
    await goToFrame12();
    const svg = sizeStage();
    // Box (10,20)-(110,90) -> screen (5,10)-(55,45). Press inside, drag 20 screen px right (= 40 video px).
    const box = screen.getByRole('button', { name: 'car box' });
    fireEvent.pointerDown(box, { clientX: 20, clientY: 20, pointerId: 1 });
    fireEvent.pointerMove(svg, { clientX: 30, clientY: 20, pointerId: 1 });
    fireEvent.pointerMove(svg, { clientX: 40, clientY: 20, pointerId: 1 });
    fireEvent.pointerUp(svg, { clientX: 40, clientY: 20, pointerId: 1 });
    expect(screen.getByRole('button', { name: 'car box' })).toHaveAttribute('x', '50'); // 10 + 40
    expect(pageStatus()).toHaveTextContent('Unsaved changes');
  });
});

describe('when the server has a newer version', () => {
  async function editAndSave(s: Server) {
    await open(s);
    await userEvent.click(screen.getByRole('button', { name: 'Draw box' }));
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
    expect(pageStatus()).toHaveTextContent('All changes saved');
  });

  it('"load their version" drops my edits and shows the server\'s objects', async () => {
    const s = server(workspace(), () => json(problemStale, 412));
    await editAndSave(s);
    const dialog = await screen.findByRole('dialog', { name: 'Someone else changed this job' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Load their version' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(within(screen.getByRole('list', { name: 'Objects' })).getAllByRole('listitem')).toHaveLength(1);
    expect(pageStatus()).toHaveTextContent('All changes saved');
  });
});

describe('leaving with unsaved work', () => {
  it('asks first; "Stay" keeps the page and the edits', async () => {
    const s = server();
    const { router } = await open(s);
    await userEvent.click(screen.getByRole('button', { name: 'Draw box' }));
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
    fireEvent.click(screen.getByRole('button', { name: 'Draw box' }));
    drag(sizeStage(), [100, 50], [300, 200]);
    fireEvent.click(screen.getByRole('button', { name: 'Draw box' }));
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

describe('the save state in the toolbar', () => {
  it('says Saved when clean, Saving… while dirty, and never the old banner', async () => {
    const s = server();
    await open(s);
    const state = () => screen.getByText('Saved', { selector: '.annotate-save-state' });
    expect(state()).toBeInTheDocument();
    expect(screen.queryByText(/Unsaved changes\. Click Save to keep them\./)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Draw box' }));
    drag(sizeStage(), [100, 50], [300, 200]);
    expect(screen.getByText('Saving…', { selector: '.annotate-save-state' })).toBeInTheDocument();
    // The screen-reader line still says what it always said; the banner is gone.
    expect(pageStatus()).toHaveTextContent('Unsaved changes');
    expect(screen.queryByText(/Unsaved changes\. Click Save to keep them\./)).toBeNull();
  });

  it('shows the save state once on the page: the job bar adds none', async () => {
    const s = server();
    await open(s);
    const saveTexts = () => screen.queryAllByText(/^(Saved|Saving…|Unsaved changes)$/).filter((el) => !el.closest('.visually-hidden'));
    expect(saveTexts()).toHaveLength(1);
    expect(saveTexts()[0]).toHaveClass('annotate-save-state');
    expect(pageStatus()).toHaveTextContent('All changes saved');
    await userEvent.click(screen.getByRole('button', { name: 'Draw box' }));
    drag(sizeStage(), [100, 50], [300, 200]);
    expect(saveTexts()).toHaveLength(1);
    expect(pageStatus()).toHaveTextContent('Unsaved changes');
  });

  it('goes back to Saved once the changes are saved', async () => {
    const s = server();
    await open(s);
    await userEvent.click(screen.getByRole('button', { name: 'Draw box' }));
    drag(sizeStage(), [100, 50], [300, 200]);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(pageStatus()).toHaveTextContent('All changes saved'));
    expect(screen.getByText('Saved', { selector: '.annotate-save-state' })).toBeInTheDocument();
  });
});

describe('the video link', () => {
  /** The page mints a playback ticket before the player can load anything. */
  function ticketApi(mock: MockApi, tickets: string[] = ['t1', 't2', 't3']) {
    let n = 0;
    mock.on('POST', '/api/v1/jobs/:id/video-ticket', () => ({ ticket: tickets[Math.min(n++, tickets.length - 1)]!, expiresIn: 30 }));
  }

  it('mints a ticket before the player loads, and refreshes it when the player fails', async () => {
    const s = server();
    ticketApi(s.mock);
    await open(s);
    const video = screen.getByLabelText('Video') as HTMLVideoElement;
    await waitFor(() => expect(video.getAttribute('src')).toBe('http://api.test/api/v1/jobs/1001/video?ticket=t1'));
    video.currentTime = 4;
    fireEvent(video, new Event('error'));
    await waitFor(() => expect(video.getAttribute('src')).toBe('http://api.test/api/v1/jobs/1001/video?ticket=t2'));
  });

  it('does not restart the video when the workspace is read again', async () => {
    const s = server();
    ticketApi(s.mock);
    const { queryClient } = await open(s);
    const video = screen.getByLabelText('Video') as HTMLVideoElement;
    await waitFor(() => expect(video.getAttribute('src')).toBe('http://api.test/api/v1/jobs/1001/video?ticket=t1'));
    await act(async () => {
      await queryClient.invalidateQueries();
    });
    // The same job keeps its ticketed link; a workspace refetch never restarts playback.
    expect(video.getAttribute('src')).toBe('http://api.test/api/v1/jobs/1001/video?ticket=t1');
  });
});

const draftObject = { objectId: 99, classId: 0, anchors: [{ frame: 3, box: { x1: 5, y1: 5, x2: 50, y2: 50 } }] };

describe('the draft kept for the sign-in screen', () => {
  afterEach(() => window.localStorage.clear());

  it('keeps unsaved boxes in this browser when the save fails before sign-in, and offers them back', async () => {
    const s = server(workspace(), () => json({ code: 'auth.expired', detail: 'Sign in again.' }, 401));
    await open(s);
    await userEvent.click(screen.getByRole('button', { name: 'Draw box' }));
    drag(sizeStage(), [100, 50], [300, 200]);
    await act(async () => {
      await runBeforeSignIn();
    });
    const draft = readDraft('1001');
    expect(draft).not.toBeNull();
    expect(Object.keys(draft!.objects).length).toBeGreaterThan(Object.keys(annotated.objects).length);
  });

  it('does not keep a copy when the save went through', async () => {
    const s = server();
    await open(s);
    await userEvent.click(screen.getByRole('button', { name: 'Draw box' }));
    drag(sizeStage(), [100, 50], [300, 200]);
    await act(async () => {
      await runBeforeSignIn();
    });
    expect(readDraft('1001')).toBeNull();
  });

  it('puts the kept boxes back on request, as unsaved changes', async () => {
    writeDraft('1001', { 99: draftObject }, []);
    await open(server());
    const dialog = await screen.findByRole('dialog', { name: 'Restore your unsaved boxes?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Restore' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(readDraft('1001')).toBeNull();
    expect(screen.getByRole('button', { name: /#99/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  it('can be thrown away', async () => {
    writeDraft('1001', { 99: draftObject }, []);
    await open(server());
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Discard them' }));
    expect(readDraft('1001')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('a job whose video never arrived', () => {
  const ticket = { uploadId: 'u1', expiresAt: '', blockSizeBytes: 4, maxConcurrency: 2, sizeBytes: 8, resumed: true };

  it('offers to continue the upload, sending only what is missing, then opens the video', async () => {
    let hasVideo = false;
    const s = server();
    s.mock.on('GET', '/api/v1/jobs/:id', () => workspace(hasVideo ? {} : { video: null, media: null }));
    s.mock.on('POST', '/api/v1/jobs/:id/video-uploads', () => json(ticket, 201));
    s.mock.on('POST', '/api/v1/jobs/:id/video-uploads/:upload/complete', () => ({ uploadId: 'u1', status: 'probing' }));
    s.mock.on('GET', '/api/v1/jobs/:id/video-uploads/:upload', () => {
      hasVideo = true;
      // Block 0 had already arrived before the page was closed.
      return { uploadId: 'u1', status: 'ready', storedBlocks: [0] };
    });
    const sent: number[] = [];
    await renderApp('/jobs/1001/annotate', s.mock, {
      uploads: {
        putBlock: async (_uploadId: string, index: number, _body: Blob, onBytes: (n: number) => void) => {
          onBytes(4);
          sent.push(index);
        },
      },
    });
    expect(await screen.findByText('This job has no video yet')).toBeInTheDocument();
    expect(screen.queryByLabelText('Video')).toBeNull();
    await userEvent.upload(screen.getByTestId('continue-picker'), new File(['12345678'], 'clip.mp4', { type: 'video/mp4' }));
    expect(await screen.findByLabelText('Video')).toBeInTheDocument();
    expect(sent.length).toBeGreaterThan(0);
    expect(sent).not.toContain(0); // the block the API already holds is not sent again
  });

  it('says why when the upload cannot be finished', async () => {
    const s = server();
    s.mock.on('GET', '/api/v1/jobs/:id', () => workspace({ video: null, media: null }));
    s.mock.on('POST', '/api/v1/jobs/:id/video-uploads', () => json({ code: 'upload.too_large', detail: 'The video is too large.' }, 413));
    await renderApp('/jobs/1001/annotate', s.mock);
    await screen.findByText('This job has no video yet');
    await userEvent.upload(screen.getByTestId('continue-picker'), new File(['1234'], 'clip.mp4', { type: 'video/mp4' }));
    expect(await screen.findByText(/This file is 4 bytes\. The most we accept is 20 GB\. Split or trim the recording, then upload the parts as separate jobs\./)).toBeInTheDocument();
    // A refused file cannot be sent again: the panel asks for a different one.
    expect(screen.getByRole('heading', { name: 'The upload stopped' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Choose a different file' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('says the upload failed because of a server error, quoting the trace id', async () => {
    const s = server();
    s.mock.on('GET', '/api/v1/jobs/:id', () => workspace({ video: null, media: null }));
    s.mock.on('POST', '/api/v1/jobs/:id/video-uploads', () =>
      json({ code: 'server.error', detail: 'Something broke on the server.', traceId: 'trace-abc' }, 500));
    await renderApp('/jobs/1001/annotate', s.mock);
    await screen.findByText('This job has no video yet');
    await userEvent.upload(screen.getByTestId('continue-picker'), new File(['1234'], 'clip.mp4', { type: 'video/mp4' }));
    expect(await screen.findByText('The upload failed because of a server error. Try again. (ref trace-abc)')).toBeInTheDocument();
  });

  it('says it could not reach the server when the upload gets no answer', async () => {
    const s = server();
    s.mock.on('GET', '/api/v1/jobs/:id', () => workspace({ video: null, media: null }));
    s.mock.on('POST', '/api/v1/jobs/:id/video-uploads', () => {
      throw new TypeError('Failed to fetch');
    });
    await renderApp('/jobs/1001/annotate', s.mock);
    await screen.findByText('This job has no video yet');
    await userEvent.upload(screen.getByTestId('continue-picker'), new File(['1234'], 'clip.mp4', { type: 'video/mp4' }));
    expect(await screen.findByText('Could not reach the server. Check your connection and try again.')).toBeInTheDocument();
  });

  it('shows the server\'s reason when a block is refused for good', async () => {
    const s = server();
    s.mock.on('GET', '/api/v1/jobs/:id', () => workspace({ video: null, media: null }));
    s.mock.on('POST', '/api/v1/jobs/:id/video-uploads', () => json(ticket, 201));
    await renderApp('/jobs/1001/annotate', s.mock, {
      uploads: {
        putBlock: async () => {
          throw new UploadHttpError(413, 'That block is too large.');
        },
      },
    });
    await screen.findByText('This job has no video yet');
    await userEvent.upload(screen.getByTestId('continue-picker'), new File(['1234'], 'clip.mp4', { type: 'video/mp4' }));
    // On the panel, and once more as the toast for a person who has moved on.
    expect((await screen.findAllByText('That block is too large.')).length).toBeGreaterThan(0);
    expect(within(screen.getByLabelText('Continue the upload')).getByRole('alert')).toHaveTextContent('That block is too large.');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});

describe('the page as the first client laid it out', () => {
  it('has the mode, save and zoom groups, the labels list and the objects panel', async () => {
    await open(server());
    const toolbar = screen.getByRole('toolbar', { name: 'Tools' });
    for (const name of ['Draw box', 'Select', 'Pan', 'Undo', 'Redo', 'Save', 'Zoom out', 'Zoom in', 'Reset zoom']) {
      expect(within(toolbar).getByRole('button', { name })).toBeInTheDocument();
    }
    expect(screen.getByText('Labels')).toBeInTheDocument();
    expect(screen.getByRole('listbox', { name: 'Label for new boxes' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continue to Tracking' })).toBeEnabled();
    expect(screen.getByText('Objects (1)')).toBeInTheDocument();
  });

  it('zooms with the buttons and the wheel, and resets', async () => {
    await open(server());
    const level = () => document.querySelector('.annotate-zoom-level')!.textContent;
    expect(level()).toBe('100%');
    await userEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(level()).toBe('115%');
    fireEvent.wheel(document.querySelector('.canvas-host')!, { deltaY: -100 });
    expect(level()).toBe('132%');
    await userEvent.click(screen.getByRole('button', { name: 'Reset zoom' }));
    expect(level()).toBe('100%');
  });

  it('shows the playback controls: timeline, time and the speeds', async () => {
    await open(server());
    expect(screen.getByLabelText('Video timeline')).toBeInTheDocument();
    expect(screen.getByText('0:00 / 0:00')).toBeInTheDocument();
    const speed = screen.getByRole('combobox', { name: 'Playback speed' });
    expect(speed).toHaveTextContent('1x');
    await userEvent.click(speed);
    await userEvent.click(await screen.findByRole('option', { name: '2x' }));
    expect(screen.getByRole('combobox', { name: 'Playback speed' })).toHaveTextContent('2x');
  });

  it('lists the labels, picks one for new boxes, and adds a label', async () => {
    await open(server());
    const list = screen.getByRole('listbox', { name: 'Label for new boxes' });
    expect(within(list).getAllByRole('option').length).toBeGreaterThan(0);
    await userEvent.click(within(list).getAllByRole('option')[0]!);
    expect(within(list).getAllByRole('option')[0]!).toHaveAttribute('aria-selected', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Add label' }));
    await userEvent.type(screen.getByLabelText('New label name'), 'Dog');
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.queryByLabelText('New label name')).toBeNull();
    expect(screen.getAllByText('Dog').length).toBeGreaterThan(0);
  });

  it('picks a label with its number key', async () => {
    const multi = workspace({ classes: [
      { id: '0', name: 'car', color: '#ef4444' },
      { id: '1', name: 'dog', color: '#22c55e' },
    ] });
    await open(server(multi));
    const region = screen.getByLabelText('Annotation editor');
    fireEvent.keyDown(region, { key: '2' });
    const options = within(screen.getByRole('listbox', { name: 'Label for new boxes' })).getAllByRole('option');
    expect(options[1]!).toHaveAttribute('aria-selected', 'true');
  });

  it('moves between labels with the arrows and selects on Enter', async () => {
    const multi = workspace({ classes: [
      { id: '0', name: 'car', color: '#ef4444' },
      { id: '1', name: 'dog', color: '#22c55e' },
      { id: '2', name: 'cat', color: '#3b82f6' },
    ] });
    await open(server(multi));
    const options = within(screen.getByRole('listbox', { name: 'Label for new boxes' })).getAllByRole('option');
    expect(options).toHaveLength(3);
    options[0]!.focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(options[1]!).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(options[1]!).toHaveAttribute('aria-selected', 'true');
  });

  it('clears all objects in one step, and Continue waits for saved work', async () => {
    await open(server());
    await userEvent.click(screen.getByRole('button', { name: 'More actions for the objects' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Clear all objects' }));
    expect(screen.getByText('Objects')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continue to Tracking' })).toBeDisabled(); // nothing to track, and unsaved
  });

  it('continues to tracking', async () => {
    const unlocked = workspace({ workflow: { steps: { annotate: 'done', track: 'available', fix: 'locked', review: 'locked', train: 'locked' }, unlockedUpTo: 'track' } });
    const { router } = await open(server(unlocked));
    await userEvent.click(screen.getByRole('button', { name: 'Continue to Tracking' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/1001/track'));
  });
});

describe('a job with no labels', () => {
  it('says why Draw box is disabled and what to do instead', async () => {
    await open(server(workspace({ classes: [], objects: [] })));
    expect(screen.getByText('No objects yet. Add a label first (Add label, in the Labels panel), then draw on the canvas.')).toBeInTheDocument();
    expect(screen.queryByText(/Choose a label/)).toBeNull();
    expect(screen.getByText('No labels yet. Use Add label to create the first one.')).toBeInTheDocument();
    expect(screen.queryByRole('listbox')).toBeNull();
    const draw = screen.getByRole('button', { name: 'Draw box' });
    expect(draw).toBeDisabled();
    expect(draw).toHaveAccessibleDescription(/add label/i);
  });

  it('keeps the old empty text and no hint description once a label exists', async () => {
    await open(server(workspace({ objects: [] })));
    expect(screen.getByText(/No objects yet\. Choose a label and draw/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Draw box' })).not.toHaveAttribute('aria-describedby');
  });
});
