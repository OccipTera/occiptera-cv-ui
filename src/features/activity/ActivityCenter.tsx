import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from '@tanstack/react-router';
import { Bell } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { jobLabel } from '@/shared/lib/format.ts';
import { activityLabel } from '@/features/jobs/activity.ts';
import { refreshRuns } from '@/features/runs/jobRuns.ts';
import { relativeTime } from '@/shared/lib/format.ts';
import { StatusBadge } from '@/shared/ui/StatusBadge.tsx';
import { Button } from '@/shared/ui/Button.tsx';
import { RunProgress } from '@/shared/ui/RunProgress.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { groupActivity, openTarget, STOPPABLE } from './model.ts';
import { activityCenterKey, activityCenterOptions, useMarkActivitySeen, type ActivityEntry } from './queries.ts';
import { useActivityEffects } from './useActivityEffects.ts';

const OUTCOME = {
  COMPLETED: { label: 'Done', status: 'ready' },
  FAILED: { label: 'Failed', status: 'failed' },
  CANCELLED: { label: 'Stopped', status: 'stopped' },
} as const;

/** A link to the page that owns this work. */
function OpenLink({ entry, children }: { entry: ActivityEntry; children: string }) {
  const jobId = entry.jobId;
  const target = openTarget(entry);
  switch (target.to) {
    case 'review':
      return entry.kind === 'publish' ? <Link to="/jobs/$jobId/review" params={{ jobId }} search={{ publish: true }}>{children}</Link> : <Link to="/jobs/$jobId/review" params={{ jobId }} search={{ filter: 'flagged' }}>{children}</Link>;
    case 'model':
      return <Link to="/models/$runId" params={{ runId: target.runId }}>{children}</Link>;
    case 'option':
      return (
        <Link to="/datasets/$datasetId/$versionId/$optionId" params={{ datasetId: target.datasetId, versionId: target.versionId, optionId: target.optionId }}>
          {children}
        </Link>
      );
    case 'dataset':
      return <Link to="/datasets/$datasetId" params={{ datasetId: target.datasetId }} search={{ version: target.versionId }}>{children}</Link>;
    case 'datasets':
      return <Link to="/datasets">{children}</Link>;
    default:
      return <Link to="/jobs/$jobId/track" params={{ jobId }}>{children}</Link>;
  }
}

function Row({ entry, onStop, stopping }: { entry: ActivityEntry; onStop: (entry: ActivityEntry) => void; stopping: boolean }) {
  const outcome = OUTCOME[entry.state.toUpperCase() as keyof typeof OUTCOME];
  return (
    <li className="activity-row">
      <div className="activity-row-main">
        <strong>
          {entry.kind === 'publish' ? `Publish ${[entry.datasetName, entry.versionName].filter(Boolean).join(' ')} · ${entry.jobName ?? jobLabel(entry.jobId)}` : `${entry.jobName ?? jobLabel(entry.jobId)} · ${activityLabel(entry.kind)}`}
        </strong>
        {outcome ? <StatusBadge status={outcome.status} label={outcome.label} /> : null}
      </div>
      {entry.ended ? (
        <span className="muted">
          {entry.error ? `${entry.error} · ` : ''}
          {relativeTime(entry.finishedAt)}
        </span>
      ) : entry.kind === 'publish' ? (
        <StatusBadge status={entry.state === 'QUEUED' ? 'queued' : 'running'} label={entry.state === 'QUEUED' ? 'Queued' : 'Publishing'} />
      ) : (
        <RunProgress run={entry} variant="compact" />
      )}
      <div className="activity-row-actions">
        <OpenLink entry={entry}>Open</OpenLink>
        {entry.state.toUpperCase() === 'FAILED' ? <Link to="/jobs/$jobId/track" params={{ jobId: entry.jobId }}>Show log</Link> : null}
        {!entry.ended && entry.cancellable && STOPPABLE.has(entry.kind) ? (
          <Button size="xs" busy={stopping} onClick={() => onStop(entry)}>
            Stop
          </Button>
        ) : null}
      </div>
    </li>
  );
}

function Group({ title, entries, onStop, stopping }: { title: string; entries: ActivityEntry[]; onStop: (entry: ActivityEntry) => void; stopping: string | null }) {
  if (entries.length === 0) return null;
  return (
    <section aria-label={title}>
      <h3 className="activity-group-title">{title}</h3>
      <ul className="activity-list">
        {entries.map((entry) => (
          <Row key={`${entry.kind}:${entry.runId}`} entry={entry} onStop={onStop} stopping={stopping === entry.runId} />
        ))}
      </ul>
    </section>
  );
}

/**
 * The Activity center: always in the top bar. It shows what is running, what ended while the person was away and
 * what ended earlier this week, from the server, so closing the browser loses nothing. A dot says there is something new.
 */
export function ActivityCenter() {
  const api = useApi();
  const queryClient = useQueryClient();
  const { jobId } = useParams({ strict: false }) as { jobId?: string };
  const [open, setOpen] = useState(false);
  // The "seen" time as it was when the panel opened: looking at the panel marks everything seen, but what is in it stays grouped as it was.
  const [seenWhenOpened, setSeenWhenOpened] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const data = useQuery(activityCenterOptions(api)).data;
  const seen = useMarkActivitySeen();
  const markSeen = seen.mutate;

  useActivityEffects(jobId ?? null);

  const groups = data ? groupActivity(open ? { ...data, activitySeenAt: seenWhenOpened } : data) : null;
  const unseen = data ? groupActivity(data).away.length > 0 : false;

  // Opening the panel is looking at it: the dot clears and the server remembers, on every device.
  useEffect(() => {
    if (open && unseen) markSeen();
  }, [open, unseen, markSeen]);

  useEffect(() => {
    if (!open) return undefined;
    const close = (event: MouseEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  const stop = useMutation({
    mutationFn: async (entry: ActivityEntry) => {
      if (entry.kind === 'tracking') {
        await api.POST('/api/v1/jobs/{job_id}/tracking-runs/{run_id}/cancel', { params: { path: { job_id: entry.jobId, run_id: entry.runId } } });
      } else {
        await api.POST('/api/v1/training-runs/{run_id}/cancel', { params: { path: { run_id: entry.runId } } });
      }
    },
    onSuccess: (_result, entry) => {
      void queryClient.invalidateQueries({ queryKey: activityCenterKey });
      refreshRuns(queryClient, entry.jobId);
    },
  });

  const running = groups?.running.length ?? 0;
  return (
    <div className="activity-center" ref={root}>
      <button
        type="button"
        className="topbar-pill activity-trigger"
        aria-label="Activity"
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => {
          if (!open) setSeenWhenOpened(data?.activitySeenAt ?? null);
          setOpen((value) => !value);
        }}
      >
        <Bell aria-hidden="true" />
        <span>Activity</span>
        {running ? <span className="activity-count" aria-hidden="true">{running}</span> : unseen ? <span className="activity-unseen" aria-hidden="true" /> : null}
        {running ? <span className="visually-hidden">{running} running</span> : null}
        {unseen ? <span className="visually-hidden"> (new results)</span> : null}
      </button>
      {open ? (
        <div className="activity-panel" role="region" aria-label="Activity">
          {!groups ? (
            <Skeleton shape="lines" count={3} label="Loading activity" />
          ) : groups.running.length + groups.away.length + groups.earlier.length === 0 ? (
            <p className="empty-hint">Nothing is running, and nothing finished this week.</p>
          ) : (
            <>
              <Group title="Running" entries={groups.running} onStop={(entry) => stop.mutate(entry)} stopping={stop.isPending ? (stop.variables?.runId ?? null) : null} />
              <Group title="While you were away" entries={groups.away} onStop={(entry) => stop.mutate(entry)} stopping={null} />
              <Group title="Earlier" entries={groups.earlier} onStop={(entry) => stop.mutate(entry)} stopping={null} />
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
