import { ChevronDown, Copy, Download, Maximize2, Square, SquareTerminal } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { runLines, STATUS } from '@/features/terminal/Terminal.tsx';
import { useLogStore, type Level, type LogEvent } from '@/features/terminal/logStore.ts';
import { useJobLogs } from '@/features/terminal/useJobLogs.ts';
import { Button } from '@/shared/ui/Button.tsx';
import { IconButton } from '@/shared/ui/IconButton.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import './output.css';

/** Where the dock's size lives: this browser, so the run page remembers it. */
const SIZE_KEY = 'occiplab.run.outputSize';
const NEAR_BOTTOM = 40;
const COPIED_MS = 2000;

/** The dock's sizes: a bar, the mock's half (42%) and full (100%); 'failed' is only a failed run's opening height. */
export type Size = 'line' | 'half' | 'full';
type Opening = Size | 'failed';

/** The remembered size, read once per mount; a storage that refuses (private mode) simply does not remember. */
export function readSize(): Size | null {
  try {
    const value = window.localStorage.getItem(SIZE_KEY);
    return value === 'line' || value === 'half' || value === 'full' ? value : null;
  } catch {
    return null;
  }
}

export function writeSize(size: Size): void {
  try {
    window.localStorage.setItem(SIZE_KEY, size);
  } catch {
    // Nothing to do: the choice just is not remembered.
  }
}

/** The level word a line wears as text, never colour alone: DEBUG, INFO, WARN, ERROR. */
const LEVEL_WORD: Record<string, string> = { debug: 'DEBUG', info: 'INFO', warning: 'WARN', error: 'ERROR' };

const LEVEL_OPTIONS: Array<{ value: Level; label: string }> = [
  { value: 'debug', label: 'Debug and up' },
  { value: 'info', label: 'Info and up' },
  { value: 'warning', label: 'Warnings and errors' },
  { value: 'error', label: 'Errors only' },
];

/** A line's clock as HH:MM:SS, in the reader's own time zone. */
export function clock(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return [date.getHours(), date.getMinutes(), date.getSeconds()].map((part) => String(part).padStart(2, '0')).join(':');
}

/** The lines Copy and Download send: `HH:MM:SS LEVEL message`, one per line. */
export function outputText(lines: readonly LogEvent[]): string {
  return lines.map((line) => `${clock(line.ts)} ${LEVEL_WORD[line.level] ?? line.level.toUpperCase()} ${line.message}`).join('\n');
}

export interface OutputProps {
  /** The job the run belongs to; empty when the run names none, which is the deleted-job state. */
  jobId: string;
  run: { runId: string; failed: boolean; running: boolean };
  /** The size the dock opens at when nothing is remembered; the run page opens half, a job page opens as a line. */
  defaultSize?: Size;
}

/**
 * The run page's Output dock: this run's lines only, dark in both themes, in three sizes. It follows new
 * lines until the reader scrolls up. A deleted job (no job id, or its logs history answers 404) shows one
 * sentence and no buttons.
 */
export function Output({ jobId, run, defaultSize }: OutputProps) {
  const gone = useLogStore((state) => (jobId ? (state.jobs[jobId]?.gone ?? false) : false));
  if (!jobId || gone) {
    return (
      <section className="run-output run-output-gone" aria-label="Output" data-size="line">
        <p className="run-output-gone-line">The Output went with the deleted job</p>
      </section>
    );
  }
  return <OutputDock jobId={jobId} run={run} defaultSize={defaultSize} />;
}

function OutputDock({ jobId, run, defaultSize }: OutputProps) {
  useJobLogs(jobId);
  const log = useLogStore((state) => state.jobs[jobId]);
  const connection = log?.connection ?? 'idle';
  // A remembered choice wins; with nothing remembered a failed run opens a little taller than half.
  const [size, setSize] = useState<Opening>(() => readSize() ?? defaultSize ?? (run.failed ? 'failed' : 'half'));
  const [minLevel, setMinLevel] = useState<Level>('info');
  const [search, setSearch] = useState('');
  const [follow, setFollow] = useState(true);
  const [copied, setCopied] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const lines = useMemo(() => runLines(log?.entries ?? [], minLevel, search, run.runId), [log?.entries, minLevel, search, run.runId]);
  const open = size !== 'line';

  // Follow the newest line while the reader is at the bottom, as the job page's terminal does.
  useEffect(() => {
    const element = scroller.current;
    if (follow && element && lines.length > 0) element.scrollTop = element.scrollHeight;
  }, [follow, lines.length]);

  function onScroll() {
    const element = scroller.current;
    if (!element) return;
    setFollow(element.scrollHeight - element.scrollTop - element.clientHeight < NEAR_BOTTOM);
  }

  function choose(next: Size) {
    setSize(next);
    writeSize(next);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(outputText(lines));
    } catch {
      // The clipboard refused; the lines stay on the screen.
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), COPIED_MS);
  }

  function download() {
    const url = URL.createObjectURL(new Blob([outputText(lines)], { type: 'text/plain' }));
    try {
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `run-${run.runId}.log`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    } finally {
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }

  const last = lines[lines.length - 1];

  return (
    <section className="run-output" aria-label="Output" data-size={size}>
      <div className="run-output-bar">
        <button type="button" className="run-output-toggle" aria-expanded={open} aria-label={open ? 'Close Output' : 'Open Output'} onClick={() => choose(open ? 'line' : 'half')}>
          <SquareTerminal aria-hidden="true" />
          <span className="run-output-word">Output</span>
          {!open ? <span className="run-output-last">{last ? `${clock(last.ts)}  ${last.message}` : ''}</span> : null}
          <span className="run-output-conn">
            {run.running ? <span className="run-output-dot" aria-hidden="true" /> : null}
            {STATUS[connection]}
          </span>
        </button>
        {open ? (
          <>
            <select className="run-output-filter" aria-label="Lowest level shown" value={minLevel} onChange={(event) => setMinLevel(event.target.value as Level)}>
              {LEVEL_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <input type="search" className="run-output-filter" aria-label="Search the output" placeholder="Search output" value={search} onChange={(event) => setSearch(event.target.value)} />
            <IconButton label="Copy the output" size="sm" onClick={() => void copy()}>
              <Copy />
            </IconButton>
            <IconButton label="Download as .log" size="sm" onClick={download}>
              <Download />
            </IconButton>
          </>
        ) : null}
        <span className="run-output-sep" aria-hidden="true" />
        {size !== 'half' ? (
          <IconButton label="Half height" size="sm" onClick={() => choose('half')}>
            <Square />
          </IconButton>
        ) : null}
        {size !== 'full' ? (
          <IconButton label="Full height" size="sm" onClick={() => choose('full')}>
            <Maximize2 />
          </IconButton>
        ) : null}
        {open ? (
          <IconButton label="One line" size="sm" onClick={() => choose('line')}>
            <ChevronDown />
          </IconButton>
        ) : null}
        {!follow ? (
          <Button size="sm" onClick={() => setFollow(true)}>
            Jump to latest
          </Button>
        ) : null}
      </div>
      {open ? (
        <div ref={scroller} className="run-output-log" role="log" aria-label="Output lines" aria-live="off" tabIndex={0} onScroll={onScroll}>
          {lines.length === 0 ? (
            (log?.entries.length ?? 0) === 0 ? (
              log?.loaded ? (
                <p className="run-output-empty">Nothing to show yet.</p>
              ) : (
                <Skeleton shape="lines" count={4} label="Loading output" />
              )
            ) : (
              <p className="run-output-empty">No line matches.</p>
            )
          ) : (
            lines.map((line) => (
              <div key={line.id} className={`run-output-line run-output-${line.level === 'warning' ? 'warn' : line.level}`}>
                <span className="run-output-time">{clock(line.ts)}</span>
                <span className="run-output-level">{LEVEL_WORD[line.level] ?? line.level.toUpperCase()}</span>
                <span className="run-output-message" title={line.message}>
                  {line.message}
                </span>
              </div>
            ))
          )}
        </div>
      ) : null}
      {copied ? (
        <span role="status" className="run-output-copied">
          Copied
        </span>
      ) : null}
    </section>
  );
}
