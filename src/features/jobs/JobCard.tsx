import { useNavigate } from '@tanstack/react-router';
import { Clapperboard, Monitor } from 'lucide-react';
import { memo, useState, type KeyboardEvent } from 'react';
import { placementSchema } from '@/features/compute/types.ts';
import { useUpload } from '@/features/uploads/UploadManagerProvider.tsx';
import type { UploadEntry } from '@/features/uploads/uploadManager.ts';
import { jobDisplayName, relativeTime } from '@/shared/lib/format.ts';
import { AuthedImage } from '@/shared/ui/AuthedImage.tsx';
import { Button } from '@/shared/ui/Button.tsx';
import { StatusBadge } from '@/shared/ui/StatusBadge.tsx';
import { statusOf } from '@/shared/ui/status.ts';
import { JobMenu } from './JobMenu.tsx';
import { activityText, parseActivities } from './activity.ts';
import { homeStepPlan, type HomeStepEntry, type HomeStepState } from './homeSteps.ts';
import { ACTIVE_STATUSES, parseLive, shownPercent, TERMINAL_STATUSES, type JobCard as Card } from './model.ts';
import './JobCard.css';

/** The word beside a step's name that says where it stands, so the state is never carried by colour alone. */
const STEP_WORDS: Record<HomeStepState, string> = { done: 'done', next: 'next', todo: 'not yet' };

/** The manager's entry for a job as the status input: sending bytes carries the percent, the check has no end; done and error carry none. */
function uploadInput(upload: UploadEntry | undefined): { phase: 'uploading' | 'verifying'; percent: number } | undefined {
  if (!upload) return undefined;
  if (upload.phase === 'verifying') return { phase: 'verifying', percent: 100 };
  if (upload.phase === 'starting' || upload.phase === 'uploading') {
    return { phase: 'uploading', percent: upload.total > 0 ? Math.round((upload.sent / upload.total) * 100) : 0 };
  }
  return undefined;
}

/** The one status a card shows: running work first (with its percent), then how far the job got. */
export function cardStatus(card: Card, upload?: UploadEntry) {
  const live = parseLive(card.live);
  const finishedLive = live?.status && TERMINAL_STATUSES.has(live.status.toUpperCase()) ? live.status.toUpperCase() : null;
  const running = !card.draft && ACTIVE_STATUSES.has(card.status.toUpperCase());
  return {
    live,
    running,
    status: statusOf({
      status: finishedLive ?? card.status,
      draft: card.draft,
      percent: live?.percent ?? 0,
      stage: live?.stage,
      uploadIncomplete: !card.videoFile && !card.draft,
      upload: uploadInput(upload),
    }),
  };
}

/**
 * One job in a list: the video's first frame, its name, one status, the id and when it was last worked on, and a ⋯ menu. The whole
 * card opens the job. It renders only from its card data, so when a live update patches the list, this card (and only this card) redraws.
 */
/** The machine a run of the job is on, from the live update's placement (cloud runs send none). */
function machineOf(card: Card): string | null {
  const raw = card.live?.placement;
  if (raw == null || typeof raw !== 'object') return null;
  const parsed = placementSchema.safeParse(raw);
  return parsed.success && parsed.data.type === 'machine' ? (parsed.data.machineName ?? null) : null;
}

export const JobCard = memo(function JobCard({ card, home = false }: { card: Card; home?: boolean }) {
  const navigate = useNavigate();
  const upload = useUpload(card.jobId);
  const name = jobDisplayName(card);
  const { live, running, status } = cardStatus(card, upload);
  const [thumbFailed, setThumbFailed] = useState(false);
  const machine = machineOf(card);
  // Work running on the job besides what the status already shows (tracking is the status badge while the job tracks).
  const background = parseActivities(card.activity).filter((entry) => !(running && entry.kind === 'tracking'));
  // Home's cards show the three steps and the button for the next one; the Jobs page keeps its one status.
  const plan = home ? homeStepPlan(card.step) : null;

  const open = () => void navigate({ to: '/jobs/$jobId', params: { jobId: card.jobId } });
  const onKey = (event: KeyboardEvent) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      open();
    }
  };
  const openStep = (to: HomeStepEntry) => void navigate({ to, params: { jobId: card.jobId } });

  return (
    <article className={home ? 'jc jc-home' : 'jc'} aria-label={name} tabIndex={0} onClick={open} onKeyDown={onKey}>
      {card.thumbnailUrl && !thumbFailed ? (
        <AuthedImage className="jc-thumb" src={card.thumbnailUrl} alt={`${name} preview`} onFail={() => setThumbFailed(true)} />
      ) : (
        <div className="jc-thumb jc-thumb--empty" aria-hidden="true">
          <Clapperboard />
        </div>
      )}
      <div className="jc-body">
        <div className="jc-row">
          <span className="jc-name" title={name}>
            {name}
          </span>
          {machine ? (
            <span
              className="jc-machine-chip"
              title={`Running on ${machine}`}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 5,
                padding: '1px 9px', borderRadius: 999,
                background: 'var(--accent-soft)', color: 'var(--accent-text)',
                fontSize: 'var(--text-xs)', fontWeight: 600, flex: 'none',
              }}
            >
              <Monitor style={{ width: 12, height: 12 }} aria-hidden="true" />
              {machine}
            </span>
          ) : null}
          <JobMenu jobId={card.jobId} name={name} hasVideo={Boolean(card.videoFile)} />
        </div>
        {home ? (
          <>
            <span className="jc-meta">
              #{card.jobId} · {card.objectsCount} object{card.objectsCount === 1 ? '' : 's'}
              {card.lastAccessedAt || card.createdAt ? ` · ${relativeTime(card.lastAccessedAt ?? card.createdAt)}` : ''}
            </span>
            {plan ? (
              <span className="home-steps">
                {plan.steps.map((step) => (
                  <span className="home-step" data-state={step.state} key={step.name}>
                    <span className="home-step-track" aria-hidden="true">
                      <i style={{ width: `${stepFill(step.state, live, running)}%` }} />
                    </span>
                    <span className="home-step-label">
                      {step.label} <span className="home-step-state">{STEP_WORDS[step.state]}</span>
                    </span>
                  </span>
                ))}
              </span>
            ) : (
              <StatusBadge status={status.key} label={status.label} />
            )}
            {plan?.next ? (
              <Button className="home-step-button" onClick={(event) => { event.stopPropagation(); openStep(plan.next!.to); }}>
                {plan.next.label}
              </Button>
            ) : null}
          </>
        ) : (
          <>
            <StatusBadge status={status.key} label={status.label} />
            {background.length > 0 ? (
              <ul className="jc-activity" aria-label="Running in the background">
                {background.map((entry) => (
                  <li key={entry.kind}>{activityText(entry)}</li>
                ))}
              </ul>
            ) : null}
            <span className="jc-meta">
              #{card.jobId} · {card.objectsCount} object{card.objectsCount === 1 ? '' : 's'}
              {card.lastAccessedAt || card.createdAt ? ` · ${relativeTime(card.lastAccessedAt ?? card.createdAt)}` : ''}
            </span>
          </>
        )}
      </div>
    </article>
  );
});

/** How full the step's bar is: done steps full, the next one at the live percent while the job runs, the rest empty. */
function stepFill(state: HomeStepState, live: ReturnType<typeof parseLive>, running: boolean): number {
  if (state === 'done') return 100;
  if (state !== 'next' || !live) return 0;
  return shownPercent(live.percent, !running);
}
