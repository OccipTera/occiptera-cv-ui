import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '@/app/queryClient.ts';
import { ServicesProvider } from '@/app/services.tsx';
import { noAuth } from '@/shared/api/auth.ts';
import { createApi } from '@/shared/api/client.ts';
import { mockApi } from '@/test/mockApi.ts';
import { FrameStrip } from './FrameStrip.tsx';
import type { Issue } from './issues.ts';

const issue = (frameId: string, over: Partial<Issue> = {}): Issue => ({
  frameId,
  fileName: `${frameId}.jpg`,
  errors: ['obj1: empty mask'],
  warnings: [],
  status: 'pending',
  ...over,
});

const pictureOf = (n: number) => `/api/v1/jobs/1001/dataset/files/content?path=previews/${String(n).padStart(6, '0')}.jpg&v=etag${n}`;

function mount(
  issues: Issue[],
  onPick: (frameId: string, mode: 'single' | 'toggle' | 'range') => void = vi.fn(),
  extra: { hasMore?: boolean; loadingMore?: boolean; onEnd?: () => void } = {},
) {
  const mock = mockApi();
  mock.on('GET', '/api/v1/jobs/:id/dataset/files/content', () => new Response(new Blob(['x'], { type: 'image/jpeg' }), { status: 200 }));
  mock.on('GET', '/api/v1/jobs/:id/review/frames/:n', (_request, params) => ({
    frame: Number(params.n),
    imageUrl: pictureOf(Number(params.n)),
    boxes: [],
    overrides: {},
  }));
  const api = createApi({ baseUrl: 'http://api.test', fetch: mock.fetch as typeof fetch });
  const queryClient = createQueryClient();
  queryClient.setDefaultOptions({ queries: { retry: false, staleTime: 0 } });
  const view = render(
    <ServicesProvider services={{ api, config: { apiBaseUrl: 'http://api.test' }, auth: noAuth, session: null, streamFetch: ((input, init) => mock.fetch(new Request(input as Request | string, init))) as typeof fetch }}>
      <QueryClientProvider client={queryClient}>
        <FrameStrip jobId="1001" issues={issues} selected={['000000', '000002']} active="000002" onPick={onPick} {...extra} />
      </QueryClientProvider>
    </ServicesProvider>,
  );
  return { ...view, onPick, mock };
}

// The test setup leaves IntersectionObserver off; this stands one up that reports the watched node as visible.
// The strip's own observer is the one built with the strip as its root (the pictures use a rootMargin instead).
function watchSentinel() {
  const observed: Element[] = [];
  class FakeObserver {
    callback: (entries: Array<{ isIntersecting: boolean }>) => void;
    options?: { root?: Element | null };
    constructor(callback: (entries: Array<{ isIntersecting: boolean }>) => void, options?: { root?: Element | null }) {
      this.callback = callback;
      this.options = options;
    }
    observe(node: Element) {
      if (this.options?.root) observed.push(node);
      this.callback([{ isIntersecting: true }]);
    }
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal('IntersectionObserver', FakeObserver);
  return observed;
}

describe('the flagged-frames strip', () => {
  it('renders one thumbnail per issue, with its number, picture and finding count', async () => {
    mount([issue('000000'), issue('000020', { warnings: ['x'] })]);
    const strip = screen.getByRole('group', { name: 'Flagged frames' });
    const thumbs = screen.getAllByRole('button');
    expect(thumbs.map((t) => t.getAttribute('aria-label'))).toEqual(['Frame 0', 'Frame 20']);
    expect(thumbs[0]!.textContent).toContain('000000.jpg');
    expect(thumbs[1]!.textContent).toContain('000020.jpg');
    expect(thumbs[1]!.querySelector('.issue-thumb-count')!.textContent).toBe('2'); // one error plus one warning
    // The versioned link the server gave, the same one the editor reads.
    await waitFor(() => expect(strip.querySelectorAll('img')[0]).toHaveAttribute('data-source', pictureOf(0)));
    expect(strip.querySelectorAll('img')).toHaveLength(2);
  });

  it('marks the picked frames, and the one being edited differently', () => {
    mount([issue('000000'), issue('000002'), issue('000004')]);
    const picked = screen.getByRole('button', { name: 'Frame 0' }); // picked, not the one being edited
    const active = screen.getByRole('button', { name: 'Frame 2' });
    const free = screen.getByRole('button', { name: 'Frame 4' });
    expect(picked).toHaveAttribute('aria-pressed', 'true');
    expect(picked).toHaveClass('selected');
    expect(picked).not.toHaveClass('active');
    expect(active).toHaveAttribute('aria-pressed', 'true');
    expect(active).toHaveClass('active');
    expect(active).not.toHaveClass('selected');
    expect(free).toHaveAttribute('aria-pressed', 'false');
    expect(free).not.toHaveClass('selected');
  });

  it('reads each picture through the signed-in route, never from an open link', async () => {
    const { mock } = mount([issue('000000'), issue('000010'), issue('000020')]);
    await waitFor(() => expect(screen.getByRole('group', { name: 'Flagged frames' }).querySelectorAll('img')).toHaveLength(3));
    await waitFor(() => expect(mock.callsTo('/api/v1/jobs/1001/dataset/files/content')).toHaveLength(3));
    expect(mock.callsTo('/api/v1/jobs/1001/dataset-links')).toHaveLength(0);
  });

  it('a plain click picks the frame, Ctrl+click toggles it, Shift+click picks a range', () => {
    const { onPick } = mount([issue('000000'), issue('000010')]);
    fireEvent.click(screen.getByRole('button', { name: 'Frame 0' }));
    expect(onPick).toHaveBeenLastCalledWith('000000', 'single');
    fireEvent.click(screen.getByRole('button', { name: 'Frame 0' }), { ctrlKey: true });
    expect(onPick).toHaveBeenLastCalledWith('000000', 'toggle');
    fireEvent.click(screen.getByRole('button', { name: 'Frame 10' }), { shiftKey: true });
    expect(onPick).toHaveBeenLastCalledWith('000010', 'range');
  });

  it('the mouse wheel scrolls the strip sideways, and only when the wheel moves down', () => {
    mount([issue('000000'), issue('000010')]);
    const row = screen.getByRole('group', { name: 'Flagged frames' });
    fireEvent.wheel(row, { deltaY: 120 });
    expect(row.scrollLeft).toBe(120);
    fireEvent.wheel(row, { deltaX: 80, deltaY: 20 }); // a sideways gesture: the browser scrolls it
    expect(row.scrollLeft).toBe(120);
  });

  it('shows the empty state when nothing is flagged', () => {
    mount([]);
    expect(screen.getByText('No flagged frames.')).toBeInTheDocument();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('puts the status in the accessible name so a screen reader can tell the frames apart', () => {
    mount([
      issue('000000'),
      issue('000001', { status: 'ignored' }),
      issue('000002', { status: 'not_visible' }),
      issue('000003', { status: 'accepted' }),
      issue('000004', { status: 'reannotated' }),
    ]);
    expect(screen.getByRole('button', { name: 'Frame 0' })).toBeInTheDocument(); // pending: no status
    expect(screen.getByRole('button', { name: 'Frame 1, ignored' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Frame 2, not visible' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Frame 3, accepted' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Frame 4, re-annotated' })).toBeInTheDocument();
  });

  it('shows an icon for ignored and not-visible frames, and a check for the rest once reviewed', () => {
    mount([
      issue('000000', { status: 'ignored' }),
      issue('000010', { status: 'not_visible' }),
      issue('000020', { status: 'accepted' }),
    ]);
    expect(screen.getByRole('button', { name: /^Frame 0, ignored$/ }).querySelector('.issue-thumb-status-ignored')).not.toBeNull();
    expect(screen.getByRole('button', { name: /^Frame 10, not visible$/ }).querySelector('.issue-thumb-status-notvisible')).not.toBeNull();
    expect(screen.getByRole('button', { name: /^Frame 20, accepted$/ }).querySelector('.issue-thumb-check')!.textContent).toBe('✓');
  });

  it('asks for the next page once when the end of the strip comes into view', () => {
    const onEnd = vi.fn();
    const observed = watchSentinel();
    mount([issue('000000')], vi.fn(), { hasMore: true, onEnd });
    expect(observed).toHaveLength(1); // the sentinel is watched, with the strip as its root
    expect(observed[0]).toHaveClass('issue-strip-end');
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('does not ask again while the next page is on its way', () => {
    const onEnd = vi.fn();
    watchSentinel();
    mount([issue('000000')], vi.fn(), { hasMore: true, loadingMore: true, onEnd });
    expect(onEnd).not.toHaveBeenCalled();
  });

  it('says the frames are on their way while the next page loads', () => {
    mount([issue('000000')], vi.fn(), { hasMore: true, loadingMore: true });
    const loading = screen.getByRole('status');
    expect(loading).toHaveClass('issue-strip-loading');
    expect(loading.textContent).toBe('Loading more frames…');
  });

  it('watches nothing and renders no sentinel when there is no next page', () => {
    const instances = watchSentinel();
    const onEnd = vi.fn();
    mount([issue('000000')], vi.fn(), { hasMore: false, onEnd });
    expect(instances).toHaveLength(0);
    expect(screen.getByRole('group', { name: 'Flagged frames' }).querySelector('.issue-strip-end')).toBeNull();
    expect(onEnd).not.toHaveBeenCalled();
  });

  it('falls back to the scroll position when the browser has no IntersectionObserver', () => {
    vi.stubGlobal('IntersectionObserver', undefined); // the setup default: prove the fallback, not the observer
    const onEnd = vi.fn();
    mount([issue('000000')], vi.fn(), { hasMore: true, onEnd });
    const strip = screen.getByRole('group', { name: 'Flagged frames' });
    Object.defineProperties(strip, {
      scrollHeight: { value: 1000, configurable: true },
      clientHeight: { value: 100, configurable: true },
      scrollTop: { value: 100, configurable: true }, // 1000 - 100 - 100 = 800 left: not near the end
    });
    fireEvent.scroll(strip);
    expect(onEnd).not.toHaveBeenCalled();
    Object.defineProperty(strip, 'scrollTop', { value: 850, configurable: true }); // 1000 - 850 - 100 = 50 left: within 200
    fireEvent.scroll(strip);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });
});
