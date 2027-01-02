import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '@/app/queryClient.ts';
import { ServicesProvider, type Services } from '@/app/services.tsx';
import { noAuth } from '@/shared/api/auth.ts';
import { createApi } from '@/shared/api/client.ts';
import logsFixture from '@/test/fixtures/job-logs.json';
import framesFixture from '@/test/fixtures/job-events-stream.json';
import annotated from '@/test/fixtures/job-workspace-annotated.json';
import { json, mockApi, type MockApi } from '@/test/mockApi.ts';
import { renderApp } from '@/test/renderApp.tsx';
import { runLines, Terminal, visibleLines } from './Terminal.tsx';
import { compareEventIds, ENTRY_LIMIT, JOBS_KEPT, mergeEvents, parseEvent, useLogStore, type LogEvent } from './logStore.ts';
import { fetchHistory, followJobLogs } from './useJobLogs.ts';

const ev = (id: string, over: Partial<LogEvent> = {}): LogEvent => ({
  id, ts: '2026-11-14T10:00:00+00:00', jobId: '1', attemptId: '', scope: 'tracking', type: 'log', level: 'info', event: 'x', message: `m${id}`, data: {}, ...over,
});

beforeEach(() => useLogStore.getState().clear());

describe('keeping lines in order', () => {
  it('compares stream ids as numbers, not text', () => {
    expect(compareEventIds('9-0', '10-0')).toBeLessThan(0);
    expect(compareEventIds('5-2', '5-10')).toBeLessThan(0);
    expect(compareEventIds('7-1', '7-1')).toBe(0);
  });

  it('adds new lines in order, drops repeats, and returns the same list when nothing is new', () => {
    const base = [ev('1-0'), ev('2-0')];
    expect(mergeEvents(base, [ev('2-0')])).toBe(base);
    expect(mergeEvents(base, []).length).toBe(2);
    expect(mergeEvents(base, [ev('4-0'), ev('3-0'), ev('2-0')]).map((e) => e.id)).toEqual(['1-0', '2-0', '3-0', '4-0']);
  });

  it('keeps only the newest lines past the cap', () => {
    const many = Array.from({ length: ENTRY_LIMIT + 50 }, (_, i) => ev(`${i + 1}-0`));
    const merged = mergeEvents([], many);
    expect(merged).toHaveLength(ENTRY_LIMIT);
    expect(merged[0]!.id).toBe('51-0');
  });

  it('remembers only the most recent jobs', () => {
    const { touch, add } = useLogStore.getState();
    for (let i = 0; i < JOBS_KEPT + 3; i += 1) {
      touch(`job-${i}`);
      add(`job-${i}`, [ev('1-0')]);
    }
    const jobs = Object.keys(useLogStore.getState().jobs);
    expect(jobs).toHaveLength(JOBS_KEPT);
    expect(jobs).not.toContain('job-0');
    expect(jobs).toContain(`job-${JOBS_KEPT + 2}`);
  });

  it('reads an event from the server and ignores junk', () => {
    expect(parseEvent(logsFixture.items[0])).toMatchObject({ id: '1700000000000-0', message: 'Tracking started.', scope: 'tracking' });
    expect(parseEvent({ nope: true })).toBeNull();
  });
});

describe('what the terminal shows', () => {
  const lines = [
    ev('1-0', { message: 'debug thing', level: 'debug' }),
    ev('2-0', { message: 'hello world' }),
    ev('3-0', { message: 'Progress 5%', type: 'progress' }),
    ev('4-0', { message: 'careful', level: 'warning' }),
    ev('5-0', { message: 'boom', level: 'error', scope: 'training' }),
  ];

  it('hides progress ticks (they are bars) and anything below the chosen level', () => {
    expect(visibleLines(lines, 'info', '').map((l) => l.message)).toEqual(['hello world', 'careful', 'boom']);
    expect(visibleLines(lines, 'debug', '').map((l) => l.message)).toContain('debug thing');
    expect(visibleLines(lines, 'error', '').map((l) => l.message)).toEqual(['boom']);
  });

  it('does not draw an event that has no text (a run-ended marker) as an empty line', () => {
    const withMarkers = [...lines, ev('6-0', { message: '', type: 'status', scope: 'quality' }), ev('7-0', { message: '   ', scope: 'tracking' })];
    expect(visibleLines(withMarkers, 'info', '').map((l) => l.message)).toEqual(['hello world', 'careful', 'boom']);
  });

  it('with a run id keeps that run\'s lines and the job-level ones; without it keeps every line', () => {
    const mixed = [
      ev('1-0', { message: 'of A', attemptId: 'A' }),
      ev('2-0', { message: 'of B', attemptId: 'B' }),
      ev('3-0', { message: 'of the job', attemptId: '' }),
    ];
    expect(visibleLines(mixed, 'info', '', 'A').map((l) => l.message)).toEqual(['of A', 'of the job']);
    expect(visibleLines(mixed, 'info', '', 'B').map((l) => l.message)).toEqual(['of B', 'of the job']);
    expect(visibleLines(mixed, 'info', '').map((l) => l.message)).toEqual(['of A', 'of B', 'of the job']);
  });

  it('searches the message only: where a line came from is not part of it', () => {
    expect(visibleLines(lines, 'debug', 'WORLD').map((l) => l.message)).toEqual(['hello world']);
    expect(visibleLines(lines, 'info', 'training')).toEqual([]);
  });

  it('runLines keeps only the named run\'s lines, not the job-level ones a run\'s dock must not show', () => {
    const mixed = [
      ev('1-0', { message: 'of A', attemptId: 'A' }),
      ev('2-0', { message: 'of B', attemptId: 'B' }),
      ev('3-0', { message: 'of the job', attemptId: '' }),
      ev('4-0', { message: 'quiet', level: 'debug', attemptId: 'A' }),
    ];
    expect(runLines(mixed, 'info', '', 'A').map((l) => l.message)).toEqual(['of A']);
    expect(runLines(mixed, 'debug', '', 'A').map((l) => l.message)).toEqual(['of A', 'quiet']);
    expect(runLines(mixed, 'debug', 'of a', 'A').map((l) => l.message)).toEqual(['of A']);
  });
});

function mountTerminal(jobId: string, mock: MockApi = mockApi(), runId?: string) {
  const api = createApi({ baseUrl: 'http://api.test', fetch: mock.fetch as typeof fetch });
  const services: Services = { api, config: { apiBaseUrl: 'http://api.test' }, auth: noAuth, session: null };
  return render(
    <ServicesProvider services={services}>
      <QueryClientProvider client={createQueryClient()}>
        <Terminal jobId={jobId} runId={runId} />
      </QueryClientProvider>
    </ServicesProvider>,
  );
}

describe('the terminal', () => {
  it('shows only the lines of its own job', () => {
    useLogStore.getState().touch('A');
    useLogStore.getState().touch('B');
    useLogStore.getState().add('A', [ev('1-0', { message: 'line of A' })]);
    useLogStore.getState().add('B', [ev('1-0', { message: 'line of B' })]);
    mountTerminal('A');
    expect(screen.getByText('line of A')).toBeInTheDocument();
    expect(screen.queryByText('line of B')).toBeNull();
  });

  it('given a run id, shows that run\'s lines and the job-level ones, not another run\'s', () => {
    useLogStore.getState().touch('A');
    useLogStore.getState().add('A', [
      ev('1-0', { message: 'line of run one', attemptId: 'run-1' }),
      ev('2-0', { message: 'line of run two', attemptId: 'run-2' }),
      ev('3-0', { message: 'line of the job', attemptId: '' }),
    ]);
    mountTerminal('A', mockApi(), 'run-1');
    expect(screen.getByText('line of run one')).toBeInTheDocument();
    expect(screen.getByText('line of the job')).toBeInTheDocument();
    expect(screen.queryByText('line of run two')).toBeNull();
  });

  it('filters by level and by search text', async () => {
    useLogStore.getState().touch('A');
    useLogStore.getState().add('A', [ev('1-0', { message: 'quiet', level: 'debug' }), ev('2-0', { message: 'loud', level: 'error' }), ev('3-0', { message: 'plain' })]);
    mountTerminal('A');
    expect(screen.queryByText('quiet')).toBeNull();
    await userEvent.selectOptions(screen.getByLabelText('Level'), 'debug');
    expect(screen.getByText('quiet')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Level'), 'error');
    expect(screen.queryByText('plain')).toBeNull();
    expect(screen.getByText('loud')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Level'), 'info');
    await userEvent.type(screen.getByLabelText('Search the output'), 'pla');
    expect(screen.getByText('plain')).toBeInTheDocument();
    expect(screen.queryByText('loud')).toBeNull();
  });

  it('labels no line with where it came from and offers no choice of output kind', () => {
    useLogStore.getState().touch('A');
    useLogStore.getState().add('A', [ev('1-0', { message: 'from tracking' }), ev('2-0', { message: 'from the check', scope: 'quality' })]);
    mountTerminal('A');
    expect(screen.getByText('from tracking')).toBeInTheDocument();
    expect(screen.getByText('from the check')).toBeInTheDocument();
    expect(screen.queryByLabelText('Show')).toBeNull();
    expect(screen.queryByText('[tracking]')).toBeNull();
    expect(screen.queryByText('[quality]')).toBeNull();
  });

  it('renders thousands of lines as a screenful of elements', () => {
    const many = Array.from({ length: 4000 }, (_, i) => ev(`${i + 1}-0`));
    useLogStore.getState().touch('A');
    useLogStore.getState().add('A', many);
    mountTerminal('A');
    const rendered = document.querySelectorAll('[title^="m"]').length;
    expect(rendered).toBeGreaterThan(0);
    expect(rendered).toBeLessThan(80);
  });

  it('loads older lines on request', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/jobs/:id/logs', (request) =>
      new URL(request.url).searchParams.get('before')
        ? { items: [ev('1-0', { message: 'the beginning' })], hasOlder: false, source: 'live' }
        : { items: [], hasOlder: false },
    );
    useLogStore.getState().touch('A');
    useLogStore.getState().setHistory('A', [ev('5-0', { message: 'recent' })], true, 'newest');
    mountTerminal('A', mock);
    await userEvent.click(screen.getByRole('button', { name: 'Load older' }));
    expect(await screen.findByText('the beginning')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Load older' })).toBeNull();
    expect(mock.callsTo('/api/v1/jobs/A/logs')[0]!.url.searchParams.get('before')).toBe('5-0');
  });

  it('falls back to the job id in the toolbar when no name is known', () => {
    mountTerminal('A');
    expect(screen.getByText('Job #A')).toBeInTheDocument();
  });

  it('says what it is waiting for', () => {
    vi.useFakeTimers();
    try {
      mountTerminal('empty');
      // The placeholder is a skeleton that appears only after its short delay, not a loose "Loading…" line.
      expect(screen.queryByText('Loading…')).toBeNull();
      expect(document.querySelector('.skeleton')).toBeNull();
      act(() => {
        vi.advanceTimersByTime(300);
      });
      expect(screen.getByRole('status', { name: 'Loading output' })).toBeInTheDocument();
      expect(document.querySelector('.skeleton')).not.toBeNull();
      act(() => useLogStore.getState().setHistory('empty', [], false, 'newest'));
      expect(screen.getByText('Nothing to show yet.')).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});

// -- following a job ------------------------------------------------------------------------

function sseResponse(frames: string[], ok = true): Response {
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const frame of frames) controller.enqueue(new TextEncoder().encode(frame));
        controller.close();
      },
    }),
    { status: ok ? 200 : 503, headers: { 'content-type': 'text/event-stream' } },
  );
}

function follower(options: { stream: (n: number, headers: Headers) => Response; history?: unknown }) {
  const mock = mockApi();
  const historyCalls: URLSearchParams[] = [];
  mock.on('GET', '/api/v1/jobs/:id/logs', (request) => {
    historyCalls.push(new URL(request.url).searchParams);
    return options.history ?? logsFixture;
  });
  const api = createApi({ baseUrl: 'http://api.test', fetch: mock.fetch as typeof fetch });
  const controller = new AbortController();
  const requests: Array<{ url: string; lastEventId: string | null; auth: string | null }> = [];
  let n = 0;
  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    n += 1;
    const headers = new Headers(init?.headers);
    requests.push({ url: String(input), lastEventId: headers.get('last-event-id'), auth: headers.get('authorization') });
    const response = options.stream(n, headers);
    if (n > 1) setTimeout(() => controller.abort(), 0);
    return response;
  }) as typeof fetch;
  const run = (extra: Partial<Parameters<typeof followJobLogs>[0]> = {}) =>
    followJobLogs({
      api, baseUrl: 'http://api.test', getToken: async () => 'tok', jobId: '1005', signal: controller.signal,
      fetch: fetchFn, schedule: (flush) => flush(), reconnectMs: 5, ...extra,
    });
  return { run, requests, historyCalls, controller };
}

describe('following a job', () => {
  it('loads the history, then the live stream resumed from the newest line, with the token in a header', async () => {
    const f = follower({ stream: () => sseResponse([]) });
    await f.run();
    const log = useLogStore.getState().jobs['1005']!;
    expect(log.entries.map((e) => e.message)).toEqual(['Tracking started.', 'Tracking: 10% (30 of 300 frames).']);
    expect(f.historyCalls[0]!.get('minLevel')).toBe('debug');
    expect(f.requests[0]).toMatchObject({ url: 'http://api.test/api/v1/jobs/1005/events', lastEventId: '1700000000001-0', auth: 'Bearer tok' });
  });

  it('adds live lines as they come, in one update per batch', async () => {
    const f = follower({ stream: (n) => sseResponse(n === 1 ? (framesFixture as string[]).slice(0, 2) : []), history: { items: [], hasOlder: false } });
    let updates = 0;
    const stop = useLogStore.subscribe(() => (updates += 1));
    const batches: Array<() => void> = [];
    await f.run({ schedule: (flush) => batches.push(flush) });
    batches.forEach((flush) => flush());
    stop();
    expect(useLogStore.getState().jobs['1005']!.entries).toHaveLength(2);
    expect(useLogStore.getState().jobs['1005']!.entries.map((e) => e.type)).toEqual(['log', 'progress']);
    expect(updates).toBeGreaterThan(0);
  });

  it('reconnects after the stream ends and asks for what it missed (Last-Event-ID)', async () => {
    const first = [(framesFixture as string[])[0]!];
    const second = [(framesFixture as string[])[1]!];
    const f = follower({ stream: (n) => sseResponse(n === 1 ? first : second), history: { items: [], hasOlder: false } });
    await f.run();
    expect(f.requests).toHaveLength(2);
    expect(f.requests[1]!.lastEventId).toBe('1700000000000-0');
    expect(useLogStore.getState().jobs['1005']!.entries.map((e) => e.id)).toEqual(['1700000000000-0', '1700000000001-0']);
  });

  it('shows a line only once however often the server repeats it', async () => {
    const same = [(framesFixture as string[])[0]!, (framesFixture as string[])[0]!];
    const f = follower({ stream: () => sseResponse(same), history: { items: [], hasOlder: false } });
    await f.run();
    expect(useLogStore.getState().jobs['1005']!.entries).toHaveLength(1);
  });

  it('fetches the missing range when the server reports a gap', async () => {
    const f = follower({
      stream: (n) => sseResponse(n === 1 ? ['event: gap\ndata: {"fromId":"1-0","toId":"9-0"}\n\n'] : []),
    });
    await f.run();
    await waitFor(() => expect(f.historyCalls.some((q) => q.get('after') === '1700000000001-0')).toBe(true));
  });

  it('notes when live updates are switched off and does not keep retrying', async () => {
    const f = follower({ stream: () => new Response('{}', { status: 503 }) });
    await f.run();
    expect(f.requests).toHaveLength(1);
    expect(useLogStore.getState().jobs['1005']!.connection).toBe('unavailable');
  });

  it('keeps going when the history cannot be loaded', async () => {
    const f = follower({ stream: (n) => sseResponse(n === 1 ? [(framesFixture as string[])[0]!] : []) });
    // The history request fails (the mock answers 503); the live stream still fills the buffer.
    const failing = mockApi();
    failing.on('GET', '/api/v1/jobs/:id/logs', () => json({ code: 'http.503' }, 503));
    const api = createApi({ baseUrl: 'http://api.test', fetch: failing.fetch as typeof fetch });
    const warn = console.warn;
    console.warn = () => undefined;
    try {
      await f.run({ api });
    } finally {
      console.warn = warn;
    }
    expect(useLogStore.getState().jobs['1005']!.entries.map((e) => e.id)).toEqual(['1700000000000-0']);
    await expect(fetchHistory(api, '1005')).rejects.toMatchObject({ status: 503 });
  });

  it('does not open the stream when it is closed while the history is loading', async () => {
    const f = follower({ stream: () => sseResponse([]) });
    const running = f.run();
    f.controller.abort();
    await running;
    expect(f.requests).toHaveLength(0);
  });

  it('returning to a job resumes from what its buffer holds, not from scratch', async () => {
    const first = follower({ stream: () => sseResponse([(framesFixture as string[])[0]!]), history: { items: [], hasOlder: false } });
    await first.run();
    const again = follower({ stream: () => sseResponse([]), history: { items: [], hasOlder: false } });
    await again.run();
    expect(again.requests[0]!.lastEventId).toBe('1700000000000-0');
    expect(again.historyCalls).toHaveLength(0); // already loaded: no second history fetch
  });
});

describe('the dock in a job', () => {
  it('names the job in the toolbar when the job has a name', async () => {
    window.localStorage.removeItem('cvf.terminalCollapsed');
    const mock = mockApi();
    mock.on('GET', '/api/v1/jobs/:id', () => ({
      ...annotated,
      workflow: { steps: { annotate: 'available' }, unlockedUpTo: 'annotate' },
      video: { fileName: 'c.mp4', width: 1280, height: 720, fps: 30 },
    }));
    await renderApp('/jobs/1001/annotate', mock);
    await userEvent.click(await screen.findByRole('button', { name: 'Expand backend output' }));
    expect(await screen.findByText('Job: clip-1001')).toBeInTheDocument();
  });

  it('starts collapsed, can be expanded and collapsed, and remembers it', async () => {
    window.localStorage.removeItem('cvf.terminalCollapsed');
    const mock = mockApi();
    mock.on('GET', '/api/v1/jobs/:id', () => ({
      ...annotated,
      workflow: { steps: { annotate: 'available' }, unlockedUpTo: 'annotate' },
      video: { fileName: 'c.mp4', width: 1280, height: 720, fps: 30 },
    }));
    await renderApp('/jobs/1001/annotate', mock);
    expect(await screen.findByRole('region', { name: 'Backend output' })).toBeInTheDocument();
    const dock = screen.getByRole('region', { name: 'Backend output' }).parentElement!;
    expect(dock).toHaveClass('collapsed');
    expect(window.localStorage.getItem('cvf.terminalCollapsed')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Expand backend output' }));
    expect(dock).not.toHaveClass('collapsed');
    expect(window.localStorage.getItem('cvf.terminalCollapsed')).toBe('0');
    await userEvent.click(screen.getByRole('button', { name: 'Collapse backend output' }));
    expect(dock).toHaveClass('collapsed');
    expect(window.localStorage.getItem('cvf.terminalCollapsed')).toBe('1');
  });
});

describe('live events refresh the data they change', () => {
  it('a status event re-reads the run list and the job; progress is throttled', async () => {
    const { renderHook } = await import('@testing-library/react');
    const { QueryClient, QueryClientProvider: Provider } = await import('@tanstack/react-query');
    const { useRunRefresh } = await import('./useRunRefresh.ts');
    const client = new QueryClient();
    const seen: unknown[][] = [];
    client.invalidateQueries = (async (filters: { queryKey: unknown[] }) => {
      seen.push(filters.queryKey);
    }) as typeof client.invalidateQueries;
    const { result } = renderHook(() => useRunRefresh('1005'), {
      wrapper: ({ children }) => <Provider client={client}>{children}</Provider>,
    });

    result.current(ev('1-0', { type: 'log' }));
    expect(seen).toHaveLength(0); // plain log lines change nothing

    result.current(ev('2-0', { type: 'status' }));
    expect(seen.map((k) => k[0])).toEqual(['runs', 'jobs']);

    // Progress arrives many times a second; within a second of the last refresh it is skipped.
    seen.length = 0;
    result.current(ev('3-0', { type: 'progress' }));
    result.current(ev('4-0', { type: 'progress' }));
    expect(seen).toHaveLength(0);
  });
});

describe('clearing the output', () => {
  it('hides what is there, and shows what arrives afterwards', async () => {
    useLogStore.getState().touch('A');
    useLogStore.getState().add('A', [ev('1-0', { message: 'old line' })]);
    mountTerminal('A');
    expect(screen.getByText('old line')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.queryByText('old line')).toBeNull();
    act(() => useLogStore.getState().add('A', [ev('2-0', { message: 'new line' })]));
    expect(screen.getByText('new line')).toBeInTheDocument();
  });
});

describe('the dock on a training page', () => {
  async function openTrain(search: string, outputIds: string[] = ['A', 'B']) {
    window.localStorage.setItem('cvf.terminalCollapsed', '0');
    const mock = mockApi();
    mock.on('GET', '/api/v1/datasets/:id', () => ({ datasetId: 'ds_1', name: 'Street', sourceJobIds: ['1001'], jobDeleted: false }));
    mock.on('GET', '/api/v1/datasets/:id/versions/:vid/outputs', () => ({ items: outputIds.map((id) => ({ outputId: id, tool: 'train', kind: 'training', jobId: '1001', versionId: 'dsv_2', settings: {}, state: 'COMPLETED', percent: 100, createdAt: null, endedAt: null, error: null, result: {} })) }));
    mock.on('GET', '/api/v1/jobs/:id/logs', () => ({
      items: [
        ev('1-0', { jobId: '1001', message: 'line of run A', attemptId: outputIds[0] }),
        ev('2-0', { jobId: '1001', message: 'line of run B', attemptId: outputIds[1] }),
        ev('3-0', { jobId: '1001', message: 'line of the job', attemptId: '' }),
      ],
      hasMore: false,
    }));
    await renderApp(`/datasets/ds_1/dsv_2/train${search}`, mock);
    await screen.findByText('line of the job');
  }

  it('shows only the named run\'s lines (and the job-level ones) when the page names a run', async () => {
    await openTrain('?run=A');
    expect(screen.getByText('line of run A')).toBeInTheDocument();
    expect(screen.queryByText('line of run B')).toBeNull();
  });

  it('shows the whole log on the fresh page', async () => {
    await openTrain('');
    expect(screen.getByText('line of run A')).toBeInTheDocument();
    expect(screen.getByText('line of run B')).toBeInTheDocument();
  });

  it('shows the whole log when ?run= names a run this version does not have', async () => {
    await openTrain('?run=gone');
    expect(screen.getByText('line of run A')).toBeInTheDocument();
    expect(screen.getByText('line of run B')).toBeInTheDocument();
  });

  it('scopes to a run whose id is all digits, which the router parses as a number', async () => {
    await openTrain('?run=12345', ['12345', 'B']);
    expect(screen.getByText('line of run A')).toBeInTheDocument();
    expect(screen.queryByText('line of run B')).toBeNull();
  });
});
