import { useState } from 'react';
import { Cloud, CircleStop } from 'lucide-react';
import { isApiError } from '@/shared/api/problem.ts';
import { Button } from '@/shared/ui/Button.tsx';
import { toast } from '@/shared/ui/toast.ts';
import { useRetargetToCloud } from './queries.ts';
import { placementSchema, waitingSchema, type Placement, type Waiting } from './types.ts';
import './RunPlacementStatus.css';

/** The part of a run this component reads: the generic run object of `features/runs/jobRuns.ts` fits. */
interface RunPlacement {
  runId: string;
  state: string;
  placement?: Placement | null;
  waiting?: Waiting | null;
  queuePosition?: number | null;
}

interface Props {
  jobId: string;
  run: RunPlacement;
  /** The work, in words ("Tracking"), for the toasts. */
  title?: string;
  /** Stop the run (the page's own cancel mutation). */
  onCancel?: (runId: string) => void;
  cancelling?: boolean;
}

type Note = { kind: 'ok' | 'info' | 'alert'; message: string } | null;

const ordinal = (n: number) => (n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`);

/**
 * The run states of a run that may sit on a machine: what it is waiting for, and the
 * "Run in the cloud instead" and "Cancel" buttons while it waits. Cloud runs (no placement)
 * show nothing here.
 */
export function RunPlacementStatus({ jobId, run, title = 'The run', onCancel, cancelling = false }: Props) {
  const retarget = useRetargetToCloud();
  const [note, setNote] = useState<Note>(null);

  const placement = run.placement ? placementSchema.safeParse(run.placement) : null;
  const waiting = run.waiting ? waitingSchema.safeParse(run.waiting) : null;
  const onMachine = placement?.success === true && placement.data.type === 'machine';
  const name = onMachine ? (placement.data.machineName ?? 'your machine') : 'your machine';

  if (!onMachine) return null;

  const state = run.state.toUpperCase();
  const isWaiting = (state === 'QUEUED' || state === 'RETRYING') && waiting?.success === true;

  // The one line about where the run is, from the server's waiting reason.
  let headline: string;
  let detail: string | null = null;
  const reason = isWaiting ? waiting.data.reason : null;
  if (state === 'CANCELLED') {
    headline = `Stopped on ${name}`;
  } else if (state === 'FAILED') {
    headline = `Failed on ${name}`;
  } else if (isWaiting && (reason === 'offline' || reason === 'machine_offline')) {
    headline = `Waiting for ${name}`;
    detail = waiting.data.since
      ? `Offline since ${new Date(waiting.data.since).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}. It starts as soon as ${name} is back online.`
      : `It starts as soon as ${name} is back online.`;
  } else if (isWaiting && (reason === 'busy' || reason === 'machine_busy')) {
    headline = `Waiting for ${name}`;
    detail = 'Busy with another run.';
  } else if (isWaiting && reason === 'device_unavailable') {
    headline = `Waiting for ${placement.data.deviceName ?? 'the GPU'} on ${name}`;
    detail = 'That GPU is busy or turned off. The run starts when it is free.';
  } else if (isWaiting && reason === 'not_enough_vram') {
    headline = `Waiting for free GPU memory on ${name}`;
    detail = 'Close other GPU programs, or run it in the cloud.';
  } else if (isWaiting) {
    headline = `Starting on ${name}…`;
    if (run.queuePosition && run.queuePosition > 1) detail = `${ordinal(run.queuePosition)} in line on ${name}.`;
  } else {
    headline = `on ${name}`;
  }

  const move = () => {
    retarget.mutate(
      { jobId, runId: run.runId },
      {
        onSuccess: () => setNote({ kind: 'ok', message: `${title} moves to the cloud.` }),
        onError: (error) => {
          if (isApiError(error) && error.is('compute.retarget_conflict')) {
            // The machine just picked it up: say so; the page's own refresh shows the run moving.
            setNote({ kind: 'info', message: `${name} has just started it. It keeps running there.` });
          } else if (isApiError(error) && error.is('dispatch.run_limit')) {
            setNote({ kind: 'alert', message: error.message || 'The cloud run limit applies; the run keeps waiting for the machine.' });
          } else {
            toast.error(isApiError(error) ? error.message : 'The run could not be moved to the cloud.', `retarget-${run.runId}`);
          }
        },
      },
    );
  };

  return (
    <div className="run-placement">
      <div className="run-placement-line" role="status">
        <span className="run-placement-headline">{headline}</span>
        {detail ? <span className="run-placement-detail">{detail}</span> : null}
      </div>
      {isWaiting ? (
        <div className="run-placement-actions">
          <Button size="sm" icon={<Cloud />} busy={retarget.isPending} onClick={move}>
            Run in the cloud instead
          </Button>
          {onCancel ? (
            <Button size="sm" icon={<CircleStop />} busy={cancelling} onClick={() => onCancel(run.runId)}>
              Cancel
            </Button>
          ) : null}
        </div>
      ) : null}
      {note ? (
        <p className={`run-placement-note run-placement-note--${note.kind}`} role={note.kind === 'alert' ? 'alert' : 'status'}>
          {note.message}
        </p>
      ) : null}
    </div>
  );
}
