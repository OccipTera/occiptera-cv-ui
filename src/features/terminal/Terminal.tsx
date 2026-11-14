import { useVirtualizer } from '@tanstack/react-virtual';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { Button } from '@/shared/ui/Button.tsx';
import { LEVELS, useLogStore, type Level, type LogEvent } from './logStore.ts';
import { loadOlder } from './useJobLogs.ts';
import styles from './Terminal.module.css';

const ROW_HEIGHT = 22;
const NEAR_BOTTOM = 40;
const FALLBACK_RECT = { width: 800, height: 260 };

const LEVEL_RANK: Record<string, number> = { debug: 0, info: 1, warning: 2, error: 3 };

/** The lines the terminal shows: progress ticks belong to progress bars, not to the log. */
export function visibleLines(entries: readonly LogEvent[], minLevel: Level, search: string, scope: string | null = null): LogEvent[] {
  const floor = LEVEL_RANK[minLevel] ?? 1;
  const needle = search.trim().toLowerCase();
  return entries.filter(
    (e) =>
      e.type !== 'progress' &&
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
export function Terminal({ jobId }: { jobId: string }) {
  const api = useApi();
  const log = useLogStore((s) => s.jobs[jobId]);
  const [minLevel, setMinLevel] = useState<Level>('info');
  const [search, setSearch] = useState('');
  const [scope, setScope] = useState('');
  const [older, setOlder] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const [follow, setFollow] = useState(true);

  // Only the kinds of output this job has produced are offered (tracking, quality, training, ...).
  const scopes = useMemo(() => [...new Set((log?.entries ?? []).filter((e) => e.type !== 'progress').map((e) => e.scope))].sort(), [log?.entries]);
  const activeScope = scopes.includes(scope) ? scope : '';
  const lines = useMemo(
    () => visibleLines(log?.entries ?? [], minLevel, search, activeScope || null),
    [log?.entries, minLevel, search, activeScope],
  );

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

  return (
    <section className={styles.terminal} aria-label="Backend output">
      <div className={styles.tools}>
        <label>
          Level{' '}
          <select value={minLevel} onChange={(event) => setMinLevel(event.target.value as Level)}>
            {LEVELS.map((level) => (
              <option key={level} value={level}>
                {level}
              </option>
            ))}
          </select>
        </label>
        {scopes.length > 1 ? (
          <label>
            Show{' '}
            <select value={activeScope} onChange={(event) => setScope(event.target.value)}>
              <option value="">all output</option>
              {scopes.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <input type="search" aria-label="Search the output" placeholder="Search" value={search} onChange={(event) => setSearch(event.target.value)} />
        {log?.hasOlder ? (
          <Button busy={older} onClick={() => void more()}>
            Load older
          </Button>
        ) : null}
        {!follow ? <Button onClick={() => setFollow(true)}>Jump to latest</Button> : null}
      </div>

      <div ref={scroller} className={styles.scroll} onScroll={onScroll} role="log" aria-live="off" tabIndex={0}>
        {lines.length === 0 ? (
          <p className={styles.empty}>{log?.loaded ? 'Nothing to show yet.' : 'Loading…'}</p>
        ) : (
          <div style={{ height: virtual.getTotalSize(), position: 'relative' }}>
            {virtual.getVirtualItems().map((row) => {
              const line = lines[row.index]!;
              return (
                <div
                  key={line.id}
                  className={`${styles.line} ${styles[line.level] ?? ''}`}
                  style={{ position: 'absolute', top: 0, left: 0, right: 0, height: ROW_HEIGHT, transform: `translateY(${row.start}px)` }}
                  title={line.message}
                >
                  <span className={styles.time}>{clock(line.ts)}</span>
                  <span className={styles.scope}>{line.scope}</span>
                  <span className={styles.message}>{line.message}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
