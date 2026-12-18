import { useVirtualizer } from '@tanstack/react-virtual';
import { ChevronDown, ChevronUp, SquareTerminal } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { Button } from '@/shared/ui/Button.tsx';
import { IconButton } from '@/shared/ui/IconButton.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { LEVELS, useLogStore, type Level, type LogEvent } from './logStore.ts';
import { loadOlder } from './useJobLogs.ts';
import { useMachineLine } from './useMachineLine.ts';
import type { Connection } from './logStore.ts';
import './machineLine.css';

const ROW_HEIGHT = 22;
const NEAR_BOTTOM = 40;
const FALLBACK_RECT = { width: 800, height: 260 };

const STATUS: Record<Connection, string> = {
  idle: 'Not connected',
  connecting: 'Connecting…',
  live: 'Live',
  offline: 'Reconnecting…',
  unavailable: 'Live updates are off on this server',
};

const LEVEL_RANK: Record<string, number> = { debug: 0, info: 1, warning: 2, error: 3 };

/** The lines the terminal shows: progress ticks belong to progress bars, and an event with no text (a run-ended marker) is not a line. */
export function visibleLines(entries: readonly LogEvent[], minLevel: Level, search: string, scope: string | null = null): LogEvent[] {
  const floor = LEVEL_RANK[minLevel] ?? 1;
  const needle = search.trim().toLowerCase();
  return entries.filter(
    (e) =>
      e.type !== 'progress' &&
      e.message.trim() !== '' &&
      (!scope || e.scope === scope) &&
      (LEVEL_RANK[e.level] ?? 1) >= floor &&
      (!needle || e.message.toLowerCase().includes(needle) || e.scope.toLowerCase().includes(needle)),
  );
}

function clock(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleTimeString([], { hour12: false });
}

/**
 * One job's output. Only that job's lines are shown; the list is virtualised, so thousands of
 * lines cost a screenful of elements. It follows new lines while you are at the bottom and
 * leaves your place alone once you scroll up.
 */
export function Terminal({
  jobId,
  jobName,
  collapsed = false,
  onToggle,
  connection = 'idle',
}: {
  jobId: string;
  /** The job's name when it is known; the toolbar then names the job instead of its id. */
  jobName?: string | null;
  collapsed?: boolean;
  onToggle?: () => void;
  connection?: Connection;
}) {
  const api = useApi();
  // The one line that names the machine while a run of the job runs on one (cloud runs show none).
  const machineLine = useMachineLine(jobId);
  const log = useLogStore((s) => s.jobs[jobId]);
  const [minLevel, setMinLevel] = useState<Level>('info');
  const [search, setSearch] = useState('');
  const [scope, setScope] = useState('');
  const [clearedAt, setClearedAt] = useState<string | null>(null);
  const [older, setOlder] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const [follow, setFollow] = useState(true);

  // Only the kinds of output this job has produced are offered (tracking, quality, training, ...).
  const scopes = useMemo(() => [...new Set((log?.entries ?? []).filter((e) => e.type !== 'progress').map((e) => e.scope))].sort(), [log?.entries]);
  const activeScope = scopes.includes(scope) ? scope : '';
  // "Clear" hides what is there now; lines that arrive afterwards still show.
  const shown = useMemo(() => {
    const entries = log?.entries ?? [];
    const cut = clearedAt ? entries.findIndex((e) => e.id === clearedAt) : -1;
    return cut >= 0 ? entries.slice(cut + 1) : entries;
  }, [log?.entries, clearedAt]);
  const lines = useMemo(() => visibleLines(shown, minLevel, search, activeScope || null), [shown, minLevel, search, activeScope]);

  const virtual = useVirtualizer({
    count: lines.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
    // Until the panel has a real size (first paint, or no layout engine), assume a normal-sized one.
    initialRect: FALLBACK_RECT,
    observeElementRect: (instance, report) => {
      const element = instance.scrollElement;
      if (!element) return;
      const measure = () => {
        const box = element.getBoundingClientRect();
        report({ width: box.width || FALLBACK_RECT.width, height: box.height || FALLBACK_RECT.height });
      };
      measure();
      if (typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(measure);
      observer.observe(element);
      return () => observer.disconnect();
    },
  });

  useEffect(() => {
    if (follow && lines.length > 0) virtual.scrollToIndex(lines.length - 1, { align: 'end' });
  }, [follow, lines.length, virtual]);

  function onScroll() {
    const el = scroller.current;
    if (!el) return;
    setFollow(el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM);
  }

  async function more() {
    setOlder(true);
    try {
      await loadOlder(api, jobId);
    } finally {
      setOlder(false);
    }
  }

  const last = log?.entries[log.entries.length - 1];
  if (collapsed) {
    const latest = lines[lines.length - 1];
    const dot = connection === 'live' ? 'online' : connection === 'offline' ? 'offline' : '';
    return (
      <section className="terminal" aria-label="Backend output">
        <button type="button" className="terminal-bar" aria-expanded={false} aria-label="Expand backend output" onClick={onToggle}>
          <SquareTerminal aria-hidden="true" />
          <span className="terminal-bar-label">Output</span>
          <span className="terminal-bar-line">{latest ? `${clock(latest.ts)} ${latest.level.toLowerCase().padEnd(5)} ${latest.message}` : STATUS[connection]}</span>
          <span className="connection">
            <span className={`connection-dot ${dot}`} aria-hidden="true" />
            {STATUS[connection]}
          </span>
          <ChevronUp aria-hidden="true" />
        </button>
      </section>
    );
  }
  return (
    <section className="terminal" aria-label="Backend output">
      <div className="terminal-toolbar">
        <span className="terminal-title">Backend Output</span>
        <span className="terminal-job muted">{jobName?.trim() ? `Job: ${jobName}` : `Job #${jobId}`}</span>
        <span className="muted" style={{ fontSize: 12 }}>
          {STATUS[connection]}
        </span>
        <label className="muted" style={{ marginLeft: 'auto' }}>
          Level{' '}
          <select className="terminal-filter" style={{ marginLeft: 0 }} value={minLevel} onChange={(event) => setMinLevel(event.target.value as Level)}>
            {LEVELS.map((level) => (
              <option key={level} value={level}>
                {level}
              </option>
            ))}
          </select>
        </label>
        {scopes.length > 1 ? (
          <label className="muted">
            Show{' '}
            <select className="terminal-filter" style={{ marginLeft: 0 }} value={activeScope} onChange={(event) => setScope(event.target.value)}>
              <option value="">all output</option>
              {scopes.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <input
          type="search"
          className="terminal-filter"
          style={{ marginLeft: 0 }}
          aria-label="Search the output"
          placeholder="Search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        {log?.hasOlder ? (
          <Button size="sm" busy={older} onClick={() => void more()}>
            Load older
          </Button>
        ) : null}
        {!follow ? (
          <Button size="sm" onClick={() => setFollow(true)}>
            Jump to latest
          </Button>
        ) : null}
        <Button variant="ghost" size="sm" onClick={() => setClearedAt(last?.id ?? null)}>
          Clear
        </Button>
        <IconButton label="Collapse backend output" shortcut="`" size="sm" aria-expanded onClick={onToggle}>
          <ChevronDown />
        </IconButton>
      </div>

      <div ref={scroller} className="terminal-log" onScroll={onScroll} role="log" aria-live="off" tabIndex={0}>
        {machineLine ? (
          <div className="log-line log-machine" role="status">
            <span className="log-time" aria-hidden="true"> </span>
            <span className="log-message">{machineLine}</span>
          </div>
        ) : null}
        {lines.length === 0 ? (
          log?.loaded ? (
            <p className="muted" style={{ margin: 0 }}>
              Nothing to show yet.
            </p>
          ) : (
            <Skeleton shape="lines" count={4} label="Loading output" />
          )
        ) : (
          <div style={{ height: virtual.getTotalSize(), position: 'relative' }}>
            {virtual.getVirtualItems().map((row) => {
              const line = lines[row.index]!;
              return (
                <div
                  key={line.id}
                  className={`log-line log-${line.level === 'warning' ? 'warn' : line.level}`}
                  style={{ position: 'absolute', top: 0, left: 0, right: 0, height: ROW_HEIGHT, transform: `translateY(${row.start}px)`, whiteSpace: 'nowrap', overflow: 'hidden' }}
                  title={line.message}
                >
                  <span className="log-time">{clock(line.ts)}</span>
                  <span className="log-badge">{line.level.toUpperCase()}</span>
                  <span className="log-source">[{line.scope}]</span>
                  <span className="log-message">{line.message}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
