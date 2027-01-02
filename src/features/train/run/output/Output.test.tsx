import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '@/app/queryClient.ts';
import { ServicesProvider, type Services } from '@/app/services.tsx';
import { noAuth } from '@/shared/api/auth.ts';
import { createApi } from '@/shared/api/client.ts';
import { json, mockApi, type MockApi } from '@/test/mockApi.ts';
import { useLogStore, type LogEvent } from '@/features/terminal/logStore.ts';
import { clock, outputText, Output, readSize, writeSize } from './Output.tsx';

const ev = (id: string, over: Partial<LogEvent> = {}): LogEvent => ({
  id,
  ts: '2026-11-14T10:00:00+00:00',
  jobId: 'A',
  attemptId: 'run-1',
  scope: 'training',
  type: 'log',
  level: 'info',
  event: 'x',
  message: `m${id}`,
  data: {},
  ...over,
});

function mountOutput(jobId: string, run: { runId: string; failed?: boolean; running?: boolean } = { runId: 'run-1' }, mock: MockApi = mockApi()) {
  const api = createApi({ baseUrl: 'http://api.test', fetch: mock.fetch as typeof fetch });
  const services: Services = {
    api,
    config: { apiBaseUrl: 'http://api.test' },
    auth: noAuth,
    session: null,
    streamFetch: ((input, init) => mock.fetch(new Request(input as Request | string, init))) as typeof fetch,
  };
  return render(
    <ServicesProvider services={services}>
      <QueryClientProvider client={createQueryClient()}>
        <Output jobId={jobId} run={{ runId: run.runId, failed: run.failed ?? false, running: run.running ?? false }} />
      </QueryClientProvider>
    </ServicesProvider>,
  );
}

const dock = () => document.querySelector('.run-output') as HTMLElement;

beforeEach(() => {
  useLogStore.getState().clear();
  window.localStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

describe('the helpers', () => {
  it('formats the copied and downloaded lines as HH:MM:SS LEVEL message', () => {
    const lines = [ev('1-0', { level: 'info', message: 'hello' }), ev('2-0', { level: 'warning', message: 'careful' }), ev('3-0', { level: 'error', message: 'boom' })];
    for (const line of outputText(lines).split('\n')) expect(line).toMatch(/^\d{2}:\d{2}:\d{2} (INFO|WARN|ERROR) /);
    expect(outputText(lines).split('\n')[1]).toMatch(/ WARN careful$/);
    expect(clock('2026-11-14T10:00:07+00:00')).toMatch(/^\d{2}:\d{2}:\d{2}$/);
    expect(clock('not a date')).toBe('');
  });

  it('remembers the size in this browser and refuses a junk value', () => {
    expect(readSize()).toBeNull();
    writeSize('full');
    expect(readSize()).toBe('full');
    window.localStorage.setItem('occiplab.run.outputSize', 'sideways');
    expect(readSize()).toBeNull();
  });
});

describe('the run lines', () => {
  it('shows only this run\'s lines: another attempt and the job-level ones are absent', () => {
    useLogStore.getState().touch('A');
    useLogStore.getState().add('A', [
      ev('1-0', { message: 'line of run one', attemptId: 'run-1' }),
      ev('2-0', { message: 'line of run two', attemptId: 'run-2' }),
      ev('3-0', { message: 'line of the job', attemptId: '' }),
    ]);
    mountOutput('A');
    expect(screen.getByText('line of run one')).toBeInTheDocument();
    expect(screen.queryByText('line of run two')).toBeNull();
    expect(screen.queryByText('line of the job')).toBeNull();
  });

  it('says Nothing to show yet. while the job has no lines', async () => {
    mountOutput('A');
    expect(await screen.findByText('Nothing to show yet.')).toBeInTheDocument();
  });
});

describe('following the lines', () => {
  it('follows new lines until the reader scrolls up, and Jump to latest returns', async () => {
    useLogStore.getState().touch('A');
    useLogStore.getState().add('A', [ev('1-0', { message: 'first' })]);
    mountOutput('A');
    await screen.findByText('first');
    const log = document.querySelector('.run-output-log') as HTMLElement;
    // jsdom has no layout: give the scroller the metrics a reader who has scrolled up has.
    Object.defineProperty(log, 'scrollHeight', { value: 1000, configurable: true });
    Object.defineProperty(log, 'clientHeight', { value: 100, configurable: true });
    Object.defineProperty(log, 'scrollTop', { value: 0, writable: true, configurable: true });
    fireEvent.scroll(log);
    expect(screen.getByRole('button', { name: 'Jump to latest' })).toBeInTheDocument();
    act(() => useLogStore.getState().add('A', [ev('2-0', { message: 'second' })]));
    expect(screen.getByText('second')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Jump to latest' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Jump to latest' }));
    expect(screen.queryByRole('button', { name: 'Jump to latest' })).toBeNull();
  });
});

describe('the toolbar', () => {
  it('filters by level and by search text', async () => {
    useLogStore.getState().touch('A');
    useLogStore.getState().add('A', [
      ev('1-0', { message: 'quiet', level: 'debug' }),
      ev('2-0', { message: 'loud', level: 'error' }),
      ev('3-0', { message: 'plain' }),
    ]);
    mountOutput('A');
    expect(screen.queryByText('quiet')).toBeNull();
    await userEvent.selectOptions(screen.getByLabelText('Lowest level shown'), 'debug');
    expect(screen.getByText('quiet')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Lowest level shown'), 'error');
    expect(screen.queryByText('plain')).toBeNull();
    expect(screen.getByText('loud')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Lowest level shown'), 'info');
    await userEvent.type(screen.getByLabelText('Search the output'), 'pla');
    expect(screen.getByText('plain')).toBeInTheDocument();
    expect(screen.queryByText('loud')).toBeNull();
  });

  it('says No line matches. when the filters hide every line', async () => {
    useLogStore.getState().touch('A');
    useLogStore.getState().add('A', [ev('1-0', { message: 'loud', level: 'error' })]);
    mountOutput('A');
    await userEvent.type(screen.getByLabelText('Search the output'), 'nothing');
    expect(screen.getByText('No line matches.')).toBeInTheDocument();
  });

  it('copies this run\'s shown lines and says Copied', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    useLogStore.getState().touch('A');
    useLogStore.getState().add('A', [
      ev('1-0', { message: 'line of run one', attemptId: 'run-1' }),
      ev('2-0', { message: 'line of run two', attemptId: 'run-2' }),
    ]);
    mountOutput('A');
    await screen.findByText('line of run one');
    await userEvent.click(screen.getByRole('button', { name: 'Copy the output' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const text = writeText.mock.calls[0]![0] as string;
    expect(text.split('\n')).toHaveLength(1);
    expect(text).toMatch(/^\d{2}:\d{2}:\d{2} INFO line of run one$/);
    expect(screen.getByRole('status')).toHaveTextContent('Copied');
  });

  it('downloads this run\'s shown lines as run-<runId>.log', async () => {
    let blob: Blob | null = null;
    vi.spyOn(URL, 'createObjectURL').mockImplementation((value) => {
      blob = value as Blob;
      return 'blob:run';
    });
    useLogStore.getState().touch('A');
    useLogStore.getState().add('A', [
      ev('1-0', { message: 'line of run one', attemptId: 'run-1' }),
      ev('2-0', { message: 'line of run two', attemptId: 'run-2' }),
    ]);
    mountOutput('A');
    await screen.findByText('line of run one');
    await userEvent.click(screen.getByRole('button', { name: 'Download as .log' }));
    expect(blob).toBeInstanceOf(Blob);
    const text = await (blob as unknown as Blob).text();
    expect(text.split('\n')).toHaveLength(1);
    expect(text).toMatch(/^\d{2}:\d{2}:\d{2} INFO line of run one$/);
  });
});

describe('the sizes', () => {
  it('switches between the three sizes and remembers the choice', async () => {
    mountOutput('A');
    expect(dock()).toHaveAttribute('data-size', 'half');
    await userEvent.click(screen.getByRole('button', { name: 'Full height' }));
    expect(dock()).toHaveAttribute('data-size', 'full');
    expect(window.localStorage.getItem('occiplab.run.outputSize')).toBe('full');
    await userEvent.click(screen.getByRole('button', { name: 'One line' }));
    expect(dock()).toHaveAttribute('data-size', 'line');
    expect(window.localStorage.getItem('occiplab.run.outputSize')).toBe('line');
    expect(screen.getByRole('button', { name: 'Open Output' })).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(screen.getByRole('button', { name: 'Open Output' }));
    expect(dock()).toHaveAttribute('data-size', 'half');
    expect(screen.getByRole('button', { name: 'Close Output' })).toHaveAttribute('aria-expanded', 'true');
  });

  it('opens a failed run a little taller, and a remembered size beats that', async () => {
    const first = mountOutput('A', { runId: 'run-1', failed: true });
    expect(dock()).toHaveAttribute('data-size', 'failed');
    expect(window.localStorage.getItem('occiplab.run.outputSize')).toBeNull();
    first.unmount();
    const second = mountOutput('A', { runId: 'run-1', failed: true });
    expect(dock()).toHaveAttribute('data-size', 'failed');
    await userEvent.click(screen.getByRole('button', { name: 'Half height' }));
    expect(window.localStorage.getItem('occiplab.run.outputSize')).toBe('half');
    second.unmount();
    mountOutput('A', { runId: 'run-1', failed: true });
    expect(dock()).toHaveAttribute('data-size', 'half');
  });
});

describe('the deleted job', () => {
  it('shows one sentence and no buttons when the run names no job', () => {
    mountOutput('');
    expect(screen.getByText('The Output went with the deleted job')).toBeInTheDocument();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('shows the sentence and no buttons when the logs history answers 404', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/jobs/:id/logs', () => json({ code: 'http.404', detail: 'gone' }, 404));
    const warn = console.warn;
    console.warn = () => undefined;
    try {
      mountOutput('gone-job', { runId: 'run-1' }, mock);
      expect(await screen.findByText('The Output went with the deleted job')).toBeInTheDocument();
    } finally {
      console.warn = warn;
    }
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });
});
