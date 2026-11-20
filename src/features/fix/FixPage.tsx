import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useNavigate, useParams } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { workspaceOptions } from '@/features/jobs/queries.ts';
import { isUnlocked, parseWorkflow } from '@/features/workspace/workflow.ts';
import { Button } from '@/shared/ui/Button.tsx';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog.tsx';
import { toast } from '@/shared/ui/toast.ts';
import { FrameEditor } from './FrameEditor.tsx';
import { FrameStrip } from './FrameStrip.tsx';
import { ACTION_LABELS, frameNumber, issuesOptions, nextSelection, type IssueStatus } from './issues.ts';
import { useQualityCheck } from './useQualityCheck.ts';

const FILTERS: Array<[IssueStatus | 'all', string]> = [
  ['pending', 'To check'],
  ['all', 'All'],
  ['accepted', 'Accepted'],
  ['reannotated', 'Re-anchored'],
  ['ignored', 'Ignored'],
  ['not_visible', 'Not visible'],
];

/**
 * The flagged-frames half of Track & fix, as in the first client: a strip of the frames the quality check
 * flagged, the frame in view with its boxes to correct, and the cards beside it (what was found, how to fix
 * it, or skip it). Several frames can be picked to skip them together. Everything shown comes from the
 * server, so a refresh keeps the list, the filter and a check that is still running.
 */
export function FixPage({ embedded = false }: { embedded?: boolean } = {}) {
  const { jobId } = useParams({ strict: false }) as { jobId: string };
  const api = useApi();
  const navigate = useNavigate();
  const workspace = useQuery(workspaceOptions(api, jobId)).data;
  const video = (workspace?.video ?? {}) as { width?: number | null; height?: number | null };
  const workflow = parseWorkflow(workspace?.workflow);

  // Every flagged frame stays in the list, with its mark, until the check is run again: a frame is not taken away when it is marked.
  const [filter, setFilter] = useState<IssueStatus | 'all'>('all');
  const [selected, setSelected] = useState<string[]>([]);
  // The frame last clicked: it is the one in view, and where a Shift-click range starts.
  const [anchor, setAnchor] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const quality = useQualityCheck(jobId);

  const issues = useInfiniteQuery(issuesOptions(api, jobId, filter));
  const list = issues.data?.pages.flatMap((page) => page.items) ?? [];
  const summary = issues.data?.pages[0]?.summary ?? null;
  const order = list.map((i) => i.frameId);
  // Frames that left the list (a filter change, an action) are no longer selected; with none picked, the first one is in view.
  const picked = selected.filter((id) => order.includes(id));
  const chosen = picked.length > 0 ? picked : order[0] ? [order[0]] : [];
  const activeId = chosen.includes(anchor ?? '') ? anchor : (chosen[0] ?? null);
  const focus = list.find((i) => i.frameId === activeId);
  const position = focus ? order.indexOf(focus.frameId) : -1;

  function pick(frameId: string, mode: 'single' | 'toggle' | 'range') {
    // A Shift-click range starts from the frame in view when nothing was clicked yet.
    setSelected(nextSelection(picked, frameId, order, anchor ?? activeId, mode));
    if (mode !== 'range') setAnchor(frameId);
  }

  function step(delta: number) {
    const next = order[position + delta];
    if (next) pick(next, 'single');
  }

  function skip(action: 'accept' | 'ignore' | 'mark-not-visible' | 'restore', objectId: number | null) {
    const label = ACTION_LABELS[action === 'accept' ? 'accept' : action === 'ignore' ? 'ignore' : action === 'restore' ? 'restore' : 'mark-not-visible'];
    quality.act.mutate(
      { action, frameIds: chosen, ...(objectId !== null && (action === 'mark-not-visible' || action === 'restore') ? { objectId } : {}) },
      {
        onSuccess: (result) => {
          const skipped = result.skipped?.length ?? 0;
          toast.success(
            `${label}: ${result.applied.length} frame${result.applied.length === 1 ? '' : 's'}${skipped ? `, ${skipped} skipped` : ''}.`,
            `act-${result.action}-${result.applied.join(',')}`,
          );
        },
      },
    );
  }

  // Nothing to fix (no check yet, or every flagged frame dealt with). Inside Review that is said in place, with the way on;
  // as a page of its own it goes back to Track, where the check is run and its result shown.
  const nothingToFix = !issues.isPending && !quality.checking && list.length === 0 && (filter === 'all' || !summary);
  useEffect(() => {
    if (nothingToFix && !embedded) void navigate({ to: '/jobs/$jobId/track', params: { jobId }, replace: true });
  }, [nothingToFix, embedded, navigate, jobId]);
  const reviewOpen = isUnlocked(workflow, 'review');
  const acting = quality.act.isPending;
  const pendingCount = list.filter((i) => i.status === 'pending').length;

  if (embedded && nothingToFix) {
    return (
      <p className="empty-hint" role="status">
        No frame is waiting for a decision. Switch to All frames to look through the rest, or run the check again from Track.
      </p>
    );
  }

  return (
    <section className="view trackfix-view">
      <div className="trackfix-content">
        <div className="trackfix-flagged-mode">
          <div className="view-toolbar trackfix-flagged-toolbar" role="toolbar" aria-label="Flagged frames">
            <Button size="sm" disabled={position <= 0} onClick={() => step(-1)}>
              ← Previous
            </Button>
            <span className="muted">{focus ? `Frame ${position + 1} of ${list.length}` : ''}</span>
            <Button size="sm" disabled={position < 0 || position >= list.length - 1} onClick={() => step(1)}>
              Next →
            </Button>
            {summary ? (
              <span className="muted trackfix-flagged-progress">
                {summary.flaggedFrames} of {summary.totalFrames} frames flagged
              </span>
            ) : null}
            <label className="muted" style={{ marginLeft: 'auto' }}>
              Show{' '}
              <select value={filter} onChange={(event) => setFilter(event.target.value as IssueStatus | 'all')}>
                {FILTERS.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <Button size="sm" busy={quality.checking} onClick={() => quality.run.mutate()}>
              Run the check again
            </Button>
            <Button size="sm" onClick={() => setConfirmReset(true)} disabled={quality.checking}>
              Reset the check
            </Button>
            {acting ? (
              <span className="qc-spinner trackfix-action-spinner" aria-hidden="true" />
            ) : null}
            <span role="status" className="muted">
              {acting && quality.act.variables
                ? `${ACTION_LABELS[quality.act.variables.action]} ${quality.act.variables.frameIds.length} frame${quality.act.variables.frameIds.length === 1 ? '' : 's'}…`
                : picked.length > 1
                  ? `${picked.length} selected`
                  : ''}
            </span>
          </div>

          {quality.checking ? (
            <div className="trackfix-state trackfix-state-running">
              <div className="trackfix-running-head">
                <span className="qc-spinner trackfix-running-spinner" aria-hidden="true" />
                <span className="trackfix-state-title">Running the quality check…</span>
              </div>
              <div className="qc-progress" role="progressbar" aria-label="Quality check progress" aria-valuenow={Math.round(quality.progress)}>
                <div className="qc-progress-fill" />
              </div>
            </div>
          ) : null}

          <div className="trackfix-flagged-body">
            {issues.isPending ? <div className="empty-hint">Loading…</div> : null}
            {!issues.isPending && list.length === 0 ? (
              <div className="reannotate-clean">
                {filter === 'pending' && (summary?.flaggedFrames ?? 0) === 0 ? 'All frames passed the quality check — no re-annotation needed.' : filter === 'pending' ? 'No frames need a look.' : 'No frames in this list.'}
              </div>
            ) : null}

            {list.length > 0 ? (
              <>
                {picked.length > 1 ? (
                  <div className="reannotate-selection-bar">
                    <span className="reannotate-selection-count">{picked.length} frames selected</span>
                    <Button variant="ghost" size="sm" onClick={() => setSelected([])}>
                      Clear selection
                    </Button>
                  </div>
                ) : null}
                <FrameStrip jobId={jobId} issues={list} selected={chosen} active={activeId} onPick={pick} />
                {issues.hasNextPage ? (
                  <Button size="sm" busy={issues.isFetchingNextPage} onClick={() => void issues.fetchNextPage()}>
                    Load more frames
                  </Button>
                ) : null}
                <div className="reannotate-selection-bar" role="group" aria-label="Pick frames">
                  <Button size="sm" disabled={pendingCount === 0} onClick={() => setSelected(list.filter((i) => i.status === 'pending').map((i) => i.frameId))}>
                    Select all to check
                  </Button>
                </div>
                {focus && video.width && video.height ? (
                  <FrameEditor
                    key={focus.frameId}
                    jobId={jobId}
                    issue={focus}
                    frame={frameNumber(focus.frameId)}
                    width={video.width}
                    height={video.height}
                    selectedCount={chosen.length}
                    acting={acting}
                    onSkip={skip}
                  />
                ) : null}
              </>
            ) : null}
          </div>
        </div>
      </div>

      {embedded ? null : (
      <div className="step-nav">
          <Button className="next-button-back" onClick={() => void navigate({ to: '/jobs/$jobId/track', params: { jobId } })}>
            Back
          </Button>
          <Button variant="primary" className="next-button" title="Continue to Review" disabled={!reviewOpen} onClick={() => void navigate({ to: '/jobs/$jobId/review', params: { jobId } })}>
            Continue to Review
          </Button>
        </div>
      )}

      {confirmReset ? (
        <ConfirmDialog
          title="Reset the quality check?"
          confirmLabel="Reset the check"
          danger
          busy={acting}
          onConfirm={() => quality.act.mutate({ action: 'reset', frameIds: [] }, { onSuccess: () => setConfirmReset(false) })}
          onCancel={() => setConfirmReset(false)}
        >
          <p>Every frame goes back to &ldquo;To check&rdquo;, and frames you left out are put back in. Your box corrections are kept.</p>
        </ConfirmDialog>
      ) : null}
    </section>
  );
}
