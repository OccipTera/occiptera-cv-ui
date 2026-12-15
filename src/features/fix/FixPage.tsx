import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from '@tanstack/react-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useApi } from '@/app/services.tsx';
import { workspaceOptions } from '@/features/jobs/queries.ts';
import { reviewFixFrameOptions, reviewKeys } from '@/features/review/queries.ts';
import { usePictureCache } from '@/features/review/pictureCache.ts';
import { useJobRuns } from '@/features/runs/jobRuns.ts';
import { isUnlocked, parseWorkflow } from '@/features/workspace/workflow.ts';
import { ArrowDown, ArrowUp, Ellipsis, RotateCcw, ScanSearch } from 'lucide-react';
import { IconButton } from '@/shared/ui/IconButton.tsx';
import { Menu } from '@/shared/ui/Menu.tsx';
import { useNextAction } from '@/features/workspace/nextAction.tsx';
import { Button } from '@/shared/ui/Button.tsx';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog.tsx';
import { RunProgress } from '@/shared/ui/RunProgress.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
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
export function FixPage({ embedded = false, lead, onNothingFlagged }: { embedded?: boolean; lead?: ReactNode; onNothingFlagged?: () => void } = {}) {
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
  // True while "Select all to check" is walking the pages in, so the button is held disabled.
  const [loadingAll, setLoadingAll] = useState(false);
  const filterRef = useRef(filter);
  const mounted = useRef(true);
  useEffect(() => {
    filterRef.current = filter;
  }, [filter]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const quality = useQualityCheck(jobId);
  const { latestOf } = useJobRuns(jobId);
  // The check's own run, with the stage name the shared progress bar knows (the worker reports "checking").
  const checkRun = latestOf('quality');
  const qualityRun = checkRun ? { ...checkRun, stage: checkRun.stage === 'staging' ? 'staging' : 'quality' } : { state: 'STARTING', stage: 'queued', percent: 0 };

  const issues = useInfiniteQuery(issuesOptions(api, jobId, filter));
  const list = issues.data?.pages.flatMap((page) => page.items) ?? [];
  const summary = issues.data?.pages[0]?.summary ?? null;
  const order = list.map((i) => i.frameId);
  const queryClient = useQueryClient();
  const cache = usePictureCache();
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

  async function step(delta: number) {
    const next = order[position + delta];
    if (next) {
      pick(next, 'single');
      return;
    }
    // Next at the last loaded frame while the server holds more pages: load the next page, then pick its first frame.
    // A failed fetch does not throw (hasNextPage stays true): leave the selection as it is.
    if (delta === 1 && issues.hasNextPage) {
      const result = await issues.fetchNextPage();
      if (result.isError) return;
      const ids = result.data?.pages.flatMap((page) => page.items).map((i) => i.frameId) ?? [];
      const firstOfNewPage = ids[order.length];
      if (firstOfNewPage) pick(firstOfNewPage, 'single');
    }
  }

  // "Select all to check" must reach every page, not just the loaded ones: walk the pages in, then pick every pending frame.
  // A failed page fetch ends the walk (it does not throw, and hasNextPage stays true): the frames that did load are selected.
  async function selectAllPending() {
    const startFilter = filter;
    setLoadingAll(true);
    try {
      let hasNext = issues.hasNextPage;
      let items = list;
      while (hasNext) {
        const result = await issues.fetchNextPage();
        if (!mounted.current || filterRef.current !== startFilter) return; // the page or the filter moved on: drop this walk
        if (result.data) items = result.data.pages.flatMap((page) => page.items);
        if (result.isError) {
          toast.error('Some flagged frames could not be loaded. The frames loaded so far are selected.', 'select-all-failed');
          break;
        }
        hasNext = result.hasNextPage;
      }
      setSelected(items.filter((i) => i.status === 'pending').map((i) => i.frameId));
    } finally {
      if (mounted.current) setLoadingAll(false); // the button is busy for any walk, so it is freed even when the filter moved on
    }
  }

  // Warm the frames around the one in view: the next 2 and the previous 1 flagged frames, their data
  // first, then their pictures, the current one first so it is the last to be evicted.
  useEffect(() => {
    if (!focus || position < 0) return;
    const neighbours = [order[position + 1], order[position + 2], order[position - 1]].filter((id): id is string => Boolean(id));
    if (neighbours.length === 0) return;
    let live = true;
    void Promise.all(neighbours.map((frameId) => queryClient.prefetchQuery(reviewFixFrameOptions(api, jobId, frameNumber(frameId)))))
      .catch(() => undefined)
      .then(() => {
        if (!live) return;
        const paths: string[] = [];
        const current = queryClient.getQueryData<{ imageUrl?: string | null }>(reviewKeys.fixFrame(jobId, frameNumber(focus.frameId)));
        if (current?.imageUrl) paths.push(current.imageUrl);
        for (const frameId of neighbours) {
          const neighbour = queryClient.getQueryData<{ imageUrl?: string | null }>(reviewKeys.fixFrame(jobId, frameNumber(frameId)));
          if (neighbour?.imageUrl) paths.push(neighbour.imageUrl);
        }
        if (paths.length > 0) cache.prefetch(paths);
      });
    return () => {
      live = false;
    };
  }, [focus, position, order, api, jobId, queryClient, cache]);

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
    if (nothingToFix && embedded) onNothingFlagged?.(); // Review then shows All frames, with the Flagged switch off
    if (nothingToFix && !embedded) void navigate({ to: '/jobs/$jobId/track', params: { jobId }, replace: true });
  }, [nothingToFix, embedded, navigate, jobId, onNothingFlagged]);
  useNextAction(embedded ? null : { label: 'Continue to Review', onClick: () => void navigate({ to: '/jobs/$jobId/review', params: { jobId } }), disabled: !isUnlocked(workflow, 'review'), reason: 'Decide the flagged frames first.' });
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
            <IconButton label="Previous flagged frame" shortcut="[" disabled={position <= 0} onClick={() => void step(-1)}>
              <ArrowUp />
            </IconButton>
            <span className="muted">{focus ? `Frame ${position + 1} of ${Math.max(issues.data?.pages[0]?.total ?? 0, list.length)}` : ''}</span>
            <IconButton label="Next flagged frame" shortcut="]" disabled={position < 0 || (position >= list.length - 1 && !issues.hasNextPage)} onClick={() => void step(1)}>
              <ArrowDown />
            </IconButton>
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
            <Button size="sm" icon={<ScanSearch />} busy={quality.checking} onClick={() => quality.run.mutate()}>
              Run the check again
            </Button>
            <Menu
              trigger={
                <IconButton label="More actions for the check" bordered size="sm" disabled={quality.checking}>
                  <Ellipsis />
                </IconButton>
              }
              items={[{ label: 'Reset the check', icon: <RotateCcw />, danger: true, onSelect: () => setConfirmReset(true) }]}
            />
            <span role="status" className="muted">
              {acting && quality.act.variables
                ? `${ACTION_LABELS[quality.act.variables.action]} ${quality.act.variables.frameIds.length} frame${quality.act.variables.frameIds.length === 1 ? '' : 's'}…`
                : picked.length > 1
                  ? `${picked.length} selected`
                  : ''}
            </span>
          </div>

          {quality.checking ? (
            <div className="trackfix-state">
              <RunProgress run={qualityRun} title="Quality check" />
            </div>
          ) : null}

          <div className="trackfix-flagged-body">
            {issues.isPending ? <Skeleton shape="lines" count={3} label="Loading flagged frames" /> : null}
            {!issues.isPending && list.length === 0 ? (
              <div className="reannotate-clean">
                {filter === 'pending' && (summary?.flaggedFrames ?? 0) === 0 ? 'All frames passed the quality check — no re-annotation needed.' : filter === 'pending' ? 'No frames need a look.' : 'No frames in this list.'}
              </div>
            ) : null}

            {list.length > 0 ? (
              <>
                <div className="trackfix-strip-column">
                  {picked.length > 1 ? (
                    <div className="reannotate-selection-bar">
                      <span className="reannotate-selection-count">{picked.length} frames selected</span>
                      <Button variant="ghost" size="sm" onClick={() => setSelected([])}>
                        Clear selection
                      </Button>
                    </div>
                  ) : null}
                  <FrameStrip
                    jobId={jobId}
                    issues={list}
                    selected={chosen}
                    active={activeId}
                    onPick={pick}
                    hasMore={Boolean(issues.hasNextPage)}
                    loadingMore={issues.isFetchingNextPage}
                    onEnd={() => void issues.fetchNextPage()}
                  />
                  <div className="trackfix-pick" role="group" aria-label="Pick frames">
                    <Button size="sm" disabled={pendingCount === 0 && !issues.hasNextPage} busy={loadingAll} onClick={() => void selectAllPending()}>
                      Select all to check
                    </Button>
                  </div>
                </div>
                {focus && video.width && video.height ? (
                  <FrameEditor
                    jobId={jobId}
                    issue={focus}
                    frame={frameNumber(focus.frameId)}
                    width={video.width}
                    height={video.height}
                    selectedCount={chosen.length}
                    acting={acting}
                    onSkip={skip}
                    {...(lead ? { lead } : {})}
                    stats={summary ? { flagged: summary.flaggedFrames, total: summary.totalFrames } : null}
                  />
                ) : null}
              </>
            ) : null}
          </div>
        </div>
      </div>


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
