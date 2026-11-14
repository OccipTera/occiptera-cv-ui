import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { jobKeys, workspaceOptions } from '@/features/jobs/queries.ts';
import { useEditor } from '@/features/annotate/EditorProvider.tsx';
import { reviewKeys } from '@/features/review/queries.ts';
import { Button } from '@/shared/ui/Button.tsx';
import { Modal } from '@/shared/ui/Modal.tsx';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog.tsx';
import { ProgressBar } from '@/shared/ui/ProgressBar.tsx';
import { pollUntil } from '@/shared/lib/poll.ts';
import { toast } from '@/shared/ui/toast.ts';
import { FrameEditor } from './FrameEditor.tsx';
import { FrameStrip } from './FrameStrip.tsx';
import {
  ACTION_LABELS,
  frameNumber,
  issuesOptions,
  nextSelection,
  objectsNamedIn,
  qualityKeys,
  type IssueAction,
  type IssueStatus,
} from './issues.ts';
import styles from './FixPage.module.css';

const FILTERS: Array<[IssueStatus | 'all', string]> = [
  ['pending', 'To check'],
  ['all', 'All'],
  ['accepted', 'Accepted'],
  ['reannotated', 'Re-anchored'],
  ['ignored', 'Ignored'],
  ['not_visible', 'Not visible'],
];

const CHECK_DONE = new Set(['COMPLETED', 'FAILED', 'CANCELLED']);
export const checkPolling = { ms: 1500 };

/**
 * The Fix step: run the quality check, see which frames it flagged, accept or ignore them in bulk,
 * and re-anchor objects whose boxes are wrong. Everything shown comes from the server, so a
 * refresh keeps the list, the filter and a check that is still running.
 */
export function FixPage() {
  const { jobId } = useParams({ strict: false }) as { jobId: string };
  const api = useApi();
  const queryClient = useQueryClient();
  const workspace = useQuery(workspaceOptions(api, jobId)).data;
  const video = (workspace?.video ?? {}) as { width?: number | null; height?: number | null };

  const [filter, setFilter] = useState<IssueStatus | 'all'>('pending');
  const [selected, setSelected] = useState<string[]>([]);
  const anchor = useRef<string | null>(null);
  const [checkProgress, setCheckProgress] = useState(0);
  const leaving = useRef(new AbortController());
  useEffect(() => {
    const controller = leaving.current;
    return () => controller.abort();
  }, []);

  const issues = useInfiniteQuery(issuesOptions(api, jobId, filter));
  const list = issues.data?.pages.flatMap((page) => page.items) ?? [];
  const summary = issues.data?.pages[0]?.summary ?? null;
  const order = list.map((i) => i.frameId);
  // Frames that left the list (a filter change, an action) are no longer selected.
  const chosen = selected.filter((id) => order.includes(id));
  const focus = chosen.length === 1 ? list.find((i) => i.frameId === chosen[0]) : undefined;

  // Start the check and follow it until it ends; the button stays busy and the bar moves meanwhile.
  const runCheck = useMutation({
    mutationFn: async () => {
      const { data: started } = await api.POST('/api/v1/jobs/{job_id}/quality-checks', { params: { path: { job_id: jobId } } });
      setCheckProgress(0);
      return pollUntil(
        async () =>
          (await api.GET('/api/v1/jobs/{job_id}/quality-checks/{check_id}', { params: { path: { job_id: jobId, check_id: started!.runId } } })).data!,
        (run) => CHECK_DONE.has(run.state.toUpperCase()),
        { intervalMs: checkPolling.ms, signal: leaving.current.signal, onUpdate: (run) => setCheckProgress(run.progress ?? 0) },
      );
    },
    onSuccess: (run) => {
      void queryClient.invalidateQueries({ queryKey: qualityKeys.all(jobId) });
      void queryClient.invalidateQueries({ queryKey: jobKeys.workspace(jobId) });
      if (run.state.toUpperCase() === 'COMPLETED') toast.success('Quality check finished.', `check-${run.runId}`);
      else toast.error('The quality check did not finish. Try again.', `check-failed-${run.runId}`);
    },
  });
  const checking = runCheck.isPending;

  const [confirmReset, setConfirmReset] = useState(false);
  // "Not visible" is about one object, so the person says which. null: the question is not open.
  const [asking, setAsking] = useState<{ objectId: number } | null>(null);
  const objects = useEditor((s) => s.objects);
  const classes = useEditor((s) => s.classes);
  const act = useMutation({
    mutationFn: async (input: { action: IssueAction; frameIds: string[]; objectId?: number }) =>
      (await api.PATCH('/api/v1/jobs/{job_id}/quality-issues', { params: { path: { job_id: jobId } }, body: input })).data!,
    onSuccess: (result) => {
      const skipped = result.skipped?.length ?? 0;
      toast.success(
        `${ACTION_LABELS[result.action as IssueAction] ?? result.action}: ${result.applied.length} frame${result.applied.length === 1 ? '' : 's'}${skipped ? `, ${skipped} skipped` : ''}.`,
        `act-${result.action}-${result.applied.join(',')}`,
      );
      void queryClient.invalidateQueries({ queryKey: qualityKeys.all(jobId) });
      void queryClient.invalidateQueries({ queryKey: jobKeys.workspace(jobId) });
      void queryClient.invalidateQueries({ queryKey: reviewKeys.excluded(jobId) });
      setConfirmReset(false);
      setAsking(null);
    },
  });

  function pick(frameId: string, mode: 'single' | 'toggle' | 'range') {
    setSelected(nextSelection(chosen, frameId, order, anchor.current, mode));
    if (mode !== 'range') anchor.current = frameId;
  }

  const noCheckYet = !issues.isPending && !summary && list.length === 0 && filter === 'pending';
  const frames = chosen.length;

  return (
    <section className={styles.page}>
      <h2>Fix</h2>

      <div className={styles.bar}>
        <Button variant="primary" busy={checking} onClick={() => runCheck.mutate()}>
          {summary ? 'Run the check again' : 'Run the quality check'}
        </Button>
        {summary ? (
          <Button onClick={() => setConfirmReset(true)} disabled={checking}>
            Reset the check
          </Button>
        ) : null}
        {summary ? (
          <span className={styles.summary}>
            {summary.flaggedFrames} of {summary.totalFrames} frames flagged
          </span>
        ) : null}
        <label className={styles.filter}>
          Show{' '}
          <select value={filter} onChange={(event) => setFilter(event.target.value as IssueStatus | 'all')}>
            {FILTERS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {checking ? <ProgressBar percent={checkProgress} label="Checking the frames…" /> : null}

      {issues.isPending ? <p className={styles.note}>Loading…</p> : null}
      {noCheckYet ? <p className={styles.note}>The quality check has not been run for this job.</p> : null}
      {!noCheckYet && !issues.isPending && list.length === 0 ? (
        <p className={styles.note}>{filter === 'pending' ? 'No frames need a look.' : 'No frames in this list.'}</p>
      ) : null}

      {list.length > 0 ? (
        <>
          <FrameStrip jobId={jobId} issues={list} selected={chosen} onPick={pick} />
          {issues.hasNextPage ? (
            <Button busy={issues.isFetchingNextPage} onClick={() => void issues.fetchNextPage()}>
              Load more frames
            </Button>
          ) : null}

          <div className={styles.actions} role="group" aria-label="Actions for the selected frames">
            <Button onClick={() => setSelected(list.filter((i) => i.status === 'pending').map((i) => i.frameId))}>Select all to check</Button>
            {(['accept', 'ignore', 'mark-not-visible', 'restore'] as const).map((action) => (
              <Button
                key={action}
                busy={act.isPending && act.variables?.action === action}
                disabled={frames === 0 || act.isPending}
                onClick={() => {
                  if (action !== 'mark-not-visible') return act.mutate({ action, frameIds: chosen });
                  const named = objectsNamedIn(list.filter((i) => chosen.includes(i.frameId))).find((id) => id in objects);
                  setAsking({ objectId: named ?? Number(Object.keys(objects)[0] ?? 0) });
                }}
              >
                {ACTION_LABELS[action]}
              </Button>
            ))}
            <span role="status" className={styles.status}>
              {act.isPending
                ? `${ACTION_LABELS[act.variables.action]} ${act.variables.frameIds.length} frame${act.variables.frameIds.length === 1 ? '' : 's'}…`
                : frames > 0
                  ? `${frames} selected`
                  : ''}
            </span>
          </div>
        </>
      ) : null}

      {focus && video.width && video.height ? (
        <FrameEditor key={focus.frameId} jobId={jobId} issue={focus} frame={frameNumber(focus.frameId)} width={video.width} height={video.height} />
      ) : null}
      {asking ? (
        <Modal
          title="Which object is not visible?"
          onClose={() => setAsking(null)}
          footer={
            <>
              <Button onClick={() => setAsking(null)} disabled={act.isPending}>
                Cancel
              </Button>
              <Button
                variant="primary"
                busy={act.isPending}
                onClick={() => act.mutate({ action: 'mark-not-visible', frameIds: chosen, objectId: asking.objectId })}
              >
                Mark not visible
              </Button>
            </>
          }
        >
          <label>
            Object{' '}
            <select value={asking.objectId} onChange={(event) => setAsking({ objectId: Number(event.target.value) })}>
              {Object.values(objects).map((object) => (
                <option key={object.objectId} value={object.objectId}>
                  #{object.objectId} {classes.find((c) => Number(c.id) === object.classId)?.name ?? ''}
                </option>
              ))}
            </select>
          </label>
          <p>
            It will be left out of the {chosen.length} selected frame{chosen.length === 1 ? '' : 's'}.
          </p>
        </Modal>
      ) : null}

      {confirmReset ? (
        <ConfirmDialog
          title="Reset the quality check?"
          confirmLabel="Reset the check"
          danger
          busy={act.isPending}
          onConfirm={() => act.mutate({ action: 'reset', frameIds: [] })}
          onCancel={() => setConfirmReset(false)}
        >
          <p>Every frame goes back to &ldquo;To check&rdquo;, and frames you left out are put back in. Your box corrections are kept.</p>
        </ConfirmDialog>
      ) : null}
    </section>
  );
}
