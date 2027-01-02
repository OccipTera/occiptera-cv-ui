import { create } from 'zustand';
import { z } from 'zod';

/**
 * Terminal lines per job. Each job has its own
 * buffer, so the terminal in view shows only that job, and coming back to a job shows what it had
 * plus what it missed. Only the most recent jobs are kept, and each buffer is capped.
 */

export const LEVELS = ['debug', 'info', 'warning', 'error'] as const;
export type Level = (typeof LEVELS)[number];

export const ENTRY_LIMIT = 5000;
export const JOBS_KEPT = 10;

const eventSchema = z.object({
  id: z.string(),
  ts: z.string().catch(''),
  jobId: z.string().catch(''),
  attemptId: z.string().catch(''),
  scope: z.string().catch('job'),
  type: z.string().catch('log'),
  level: z.string().catch('info'),
  event: z.string().catch(''),
  message: z.string().catch(''),
  data: z.record(z.string(), z.unknown()).catch({}),
});

export type LogEvent = z.infer<typeof eventSchema>;

export function parseEvent(raw: unknown): LogEvent | null {
  const parsed = eventSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** Redis stream ids are `<ms>-<seq>`; compare numerically, not as text. */
export function compareEventIds(a: string, b: string): number {
  const [aMs = 0, aSeq = 0] = a.split('-').map(Number);
  const [bMs = 0, bSeq = 0] = b.split('-').map(Number);
  return aMs - bMs || aSeq - bSeq;
}

/**
 * Put `incoming` events into `entries`: ordered by id, each id once, oldest dropped past `limit`.
 * Returns the same array when nothing changed, so an idle buffer does not re-render.
 */
export function mergeEvents(entries: LogEvent[], incoming: LogEvent[], limit: number = ENTRY_LIMIT): LogEvent[] {
  if (incoming.length === 0) return entries;
  const known = new Set(entries.map((e) => e.id));
  const fresh = incoming.filter((e) => !known.has(e.id));
  if (fresh.length === 0) return entries;
  const all = [...entries, ...fresh];
  const last = entries[entries.length - 1];
  const inOrder = !last || fresh.every((e, i) => compareEventIds(e.id, i === 0 ? last.id : fresh[i - 1]!.id) > 0);
  if (!inOrder) all.sort((a, b) => compareEventIds(a.id, b.id));
  return all.length > limit ? all.slice(all.length - limit) : all;
}

export type Connection = 'idle' | 'connecting' | 'live' | 'offline' | 'unavailable';

interface JobLog {
  entries: LogEvent[];
  /** Newest event seen: where a reconnect resumes from. */
  lastEventId: string | null;
  /** Oldest event in the buffer: where "load older" continues from. */
  oldestId: string | null;
  hasOlder: boolean;
  /** History has been fetched at least once. */
  loaded: boolean;
  connection: Connection;
  /** The job is gone: its logs history answered 404, so no lines can ever arrive. */
  gone: boolean;
}

const EMPTY: JobLog = { entries: [], lastEventId: null, oldestId: null, hasOlder: false, loaded: false, connection: 'idle', gone: false };

interface LogState {
  jobs: Record<string, JobLog>;
  /** Job ids, least recently used first. */
  recent: string[];
  touch: (jobId: string) => void;
  add: (jobId: string, events: LogEvent[]) => void;
  setHistory: (jobId: string, events: LogEvent[], hasOlder: boolean, direction: 'newest' | 'older') => void;
  setConnection: (jobId: string, connection: Connection) => void;
  markGone: (jobId: string) => void;
  clear: () => void;
}

function update(state: LogState, jobId: string, change: (log: JobLog) => JobLog): Partial<LogState> {
  const current = state.jobs[jobId] ?? EMPTY;
  const next = change(current);
  return next === current ? {} : { jobs: { ...state.jobs, [jobId]: next } };
}

export const useLogStore = create<LogState>((set) => ({
  jobs: {},
  recent: [],

  touch: (jobId) =>
    set((state) => {
      const recent = [...state.recent.filter((id) => id !== jobId), jobId];
      const jobs = { ...state.jobs, [jobId]: state.jobs[jobId] ?? EMPTY };
      // Forget the jobs used longest ago; a returning visitor refetches their history.
      while (recent.length > JOBS_KEPT) delete jobs[recent.shift()!];
      return { recent, jobs };
    }),

  add: (jobId, events) =>
    set((state) =>
      update(state, jobId, (log) => {
        const entries = mergeEvents(log.entries, events);
        if (entries === log.entries) return log;
        const newest = entries[entries.length - 1]!.id;
        return {
          ...log,
          entries,
          lastEventId: !log.lastEventId || compareEventIds(newest, log.lastEventId) > 0 ? newest : log.lastEventId,
          oldestId: entries[0]!.id,
        };
      }),
    ),

  setHistory: (jobId, events, hasOlder, direction) =>
    set((state) =>
      update(state, jobId, (log) => {
        const entries = mergeEvents(log.entries, events);
        const newest = entries[entries.length - 1]?.id ?? null;
        return {
          ...log,
          entries,
          loaded: true,
          lastEventId: newest && (!log.lastEventId || compareEventIds(newest, log.lastEventId) > 0) ? newest : log.lastEventId,
          oldestId: entries[0]?.id ?? null,
          hasOlder: direction === 'older' || !log.loaded ? hasOlder : log.hasOlder,
        };
      }),
    ),

  setConnection: (jobId, connection) => set((state) => update(state, jobId, (log) => (log.connection === connection ? log : { ...log, connection }))),
  markGone: (jobId) => set((state) => update(state, jobId, (log) => (log.gone ? log : { ...log, gone: true }))),

  clear: () => set({ jobs: {}, recent: [] }),
}));
