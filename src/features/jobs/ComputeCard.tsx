import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Cloud, Monitor } from 'lucide-react';
import type { Api } from '@/shared/api/client.ts';
import { activityCenterOptions, type ActivityEntry } from '@/features/activity/queries.ts';
import { machinesOptions } from '@/features/compute/queries.ts';
import { gpuEntries, type Machine } from '@/features/compute/types.ts';
import { activityLabel } from './activity.ts';
import { relativeTime } from '@/shared/lib/format.ts';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { QueryFailed } from './RunsCard.tsx';
import { runName } from './homeRuns.ts';

/** What a machine's current run is called: the running list's entry when its run id matches, else the queue kind's label. */
function currentRunLine(machine: Machine, running: ActivityEntry[]): string | null {
  const current = machine.currentRun;
  if (!current) return null;
  const match = running.find((entry) => entry.runId === current.runId);
  if (match) return `${activityLabel(match.kind)} ${runName(match)}`;
  return activityLabel(current.kind.split('.')[0] ?? current.kind);
}

/** One linked machine: its name and state, each GPU with its memory bar, and the work it is doing now. */
function MachineBlock({ machine, running }: { machine: Machine; running: ActivityEntry[] }) {
  const current = currentRunLine(machine, running);
  const gpus = gpuEntries(machine);
  return (
    <div className="home-compute-row">
      <Monitor aria-hidden="true" />
      <div className="home-compute-body">
        <div className="home-compute-head">
          <strong>{machine.name}</strong>
          {machine.online ? (
            <span className="home-compute-state ok">Online</span>
          ) : (
            <span className="home-compute-state bad">Offline{machine.lastSeenAt ? `, last seen ${relativeTime(machine.lastSeenAt)}` : ''}</span>
          )}
        </div>
        {gpus.length === 0 ? (
          <span className="home-compute-idle">No GPU reported</span>
        ) : (
          gpus.map((gpu, index) => {
            const raw = machine.gpus[index]!;
            const total = Math.round(raw.vramMb / 1024);
            const free = raw.freeVramMb != null ? Math.round(raw.freeVramMb / 1024) : null;
            const text = gpu.disabled ? 'turned off' : machine.online && free != null && total > 0 ? `${free} GB free of ${total}` : `${total} GB`;
            const usedPct = !gpu.disabled && machine.online && free != null && total > 0 ? Math.round(((total - free) / total) * 100) : null;
            return (
              <span className="home-gpu" key={gpu.fullName}>
                <span className="home-gpu-line">
                  <span className="home-ellipsis">{gpu.name}</span>
                  <span className="num">{text}</span>
                </span>
                {usedPct != null ? (
                  <span className="home-bar-track home-bar-track--bar" aria-hidden="true">
                    <i style={{ width: `${usedPct}%` }} />
                  </span>
                ) : null}
              </span>
            );
          })
        )}
        {current ? (
          <span className="home-live">
            <span className="home-live-dot" aria-hidden="true" />
            {current}
          </span>
        ) : null}
      </div>
    </div>
  );
}

/**
 * The Compute card of Home: the cloud GPU first, then every linked machine with its GPUs, free memory and
 * current work. Offline machines say when they were last seen.
 */
export function ComputeCard({ api }: { api: Api }) {
  const machines = useQuery(machinesOptions(api));
  const running = useQuery(activityCenterOptions(api)).data?.items ?? [];
  const items = machines.data?.items ?? [];
  // The cloud row's live work: the running entries whose placement is the cloud or absent.
  const cloudWork = running.filter((entry) => !entry.placement || entry.placement.type === 'cloud');
  return (
    <section className="box" aria-label="Compute">
      <div className="box-head">
        <h2 className="box-title">Compute</h2>
        <Link to="/settings/machines" className="box-link">
          Linked Resources
        </Link>
      </div>
      {machines.isPending ? (
        <Skeleton shape="lines" count={3} label="Loading the machines" />
      ) : machines.isError ? (
        <QueryFailed text="Machines could not be loaded." onRetry={() => void machines.refetch()} />
      ) : (
        <>
          <div className="home-compute-row">
            <Cloud aria-hidden="true" />
            <div className="home-compute-body">
              <div className="home-compute-head">
                <strong>Cloud GPU</strong>
                <span className="home-compute-state ok">Available</span>
              </div>
              {cloudWork.length === 0 ? (
                <span className="home-compute-idle">Idle</span>
              ) : (
                cloudWork.map((entry) => (
                  <span className="home-live" key={entry.runId}>
                    <span className="home-live-dot" aria-hidden="true" />
                    {activityLabel(entry.kind)} {runName(entry)}
                  </span>
                ))
              )}
            </div>
          </div>
          {items.length === 0 ? (
            <p className="box-empty">
              No machine linked. <Link to="/settings/machines" className="box-link">Link one in Linked Resources.</Link>
            </p>
          ) : (
            items.map((machine) => <MachineBlock key={machine.machineId} machine={machine} running={running} />)
          )}
        </>
      )}
    </section>
  );
}