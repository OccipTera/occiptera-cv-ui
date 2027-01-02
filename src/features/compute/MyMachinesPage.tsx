import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { CircleAlert, Cpu, Download, Laptop, Monitor, Pencil, Plus, Server, ShieldCheck, Trash2, TriangleAlert, Unplug } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { useApi, useServices } from '@/app/services.tsx';
import { activityCenterOptions, type ActivityEntry } from '@/features/activity/queries.ts';
import { activityLabel } from '@/features/jobs/activity.ts';
import { relativeTime } from '@/shared/lib/format.ts';
import { Button } from '@/shared/ui/Button.tsx';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog.tsx';
import { IconButton } from '@/shared/ui/IconButton.tsx';
import { Modal } from '@/shared/ui/Modal.tsx';
import { PageHeader } from '@/shared/ui/PageHeader.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { TextInput } from '@/shared/ui/Field.tsx';
import { Tooltip } from '@/shared/ui/Tooltip.tsx';
import { toast } from '@/shared/ui/toast.ts';
import { AddMachineModal } from './AddMachineModal.tsx';
import { machinesOptions, useRemoveMachine, useUpdateMachine, workloadsOptions } from './queries.ts';
import { osLine, type Machine, type Workload } from './types.ts';
import './MyMachinesPage.css';

/**
 * Linked Resources: the computers paired to the account, one card each with its GPUs, its state and the work it may run, and the
 * add / rename / remove actions. The list re-reads itself every 15 s while the page is open (machines are not on the SSE stream).
 * Its address stays `/settings/machines`; the side panel has its own entry for it.
 */
export function MyMachinesPage() {
  const api = useApi();
  const machines = useQuery(machinesOptions(api));
  const workloads = useQuery(workloadsOptions(api));
  const activity = useQuery(activityCenterOptions(api));
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState<Machine | null>(null);
  const [removing, setRemoving] = useState<Machine | null>(null);

  const items = machines.data?.items ?? [];
  const running = activity.data?.items ?? [];
  const kinds = workloads.data ?? [];
  const failed = machines.isError && !machines.data;
  const empty = machines.isSuccess && items.length === 0;

  return (
    <div className="machines-page">
      <PageHeader
        title="Linked Resources"
        primary={
          <Button variant="primary" icon={<Plus />} onClick={() => setAdding(true)}>
            Add a machine
          </Button>
        }
      />

      {failed ? (
        <div className="machines-error" role="alert">
          <CircleAlert aria-hidden="true" />
          <span>Your machines could not be loaded.</span>
          <Button size="sm" busy={machines.isFetching} onClick={() => void machines.refetch()}>
            Try again
          </Button>
        </div>
      ) : machines.isPending ? (
        <Skeleton shape="grid" count={2} height={170} label="Loading your machines" />
      ) : empty ? (
        <MachinesEmpty onAdd={() => setAdding(true)} />
      ) : (
        <div className="machines-layout">
          <div className="machines-list">
            {items.map((machine) => (
              <MachineCard
                key={machine.machineId}
                machine={machine}
                kinds={kinds}
                run={runFor(machine, running)}
                onRename={() => setRenaming(machine)}
                onRemove={() => setRemoving(machine)}
              />
            ))}
          </div>
          <MachinesAbout />
        </div>
      )}

      {adding ? <AddMachineModal onClose={() => setAdding(false)} /> : null}
      {renaming ? <RenameMachineDialog machine={renaming} onClose={() => setRenaming(null)} /> : null}
      {removing ? <RemoveMachineDialog machine={removing} activity={running} kinds={kinds} onClose={() => setRemoving(null)} /> : null}
    </div>
  );
}

/** The activity entry of the run a machine is running, found by the run's id; none when the API names no run or the list has no match. */
function runFor(machine: Machine, running: readonly ActivityEntry[]): ActivityEntry | null {
  const runId = machine.currentRun?.runId;
  if (!runId) return null;
  return running.find((entry) => entry.runId === runId) ?? null;
}

/** "Training yolo26n, 68%": the work, the job it is on and its percent, each only when it is known. */
function runText(machine: Machine, entry: ActivityEntry | null, kinds: readonly Workload[]): string {
  const run = machine.currentRun;
  if (!run) return '';
  if (!entry) return kindName(run.kind, kinds);
  const state = entry.state.toUpperCase();
  if (state === 'QUEUED' || state === 'RETRYING') return `${activityLabel(entry.kind)}${entry.jobName ? ` ${entry.jobName}` : ''}: waiting`;
  const percent = state === 'RUNNING' ? `, ${Math.round(Math.max(0, Math.min(100, entry.percent)))}%` : '';
  return `${activityLabel(entry.kind)}${entry.jobName ? ` ${entry.jobName}` : ''}${percent}`;
}

/** The name of a kind of work, from the server's list (else the kind itself, tidied). */
function kindName(kind: string, kinds: readonly Workload[]): string {
  const known = kinds.find((workload) => workload.kind === kind)?.name;
  if (known) return known;
  const base = kind.replace(/\.(run|export|evaluate|predict)$/, '');
  return `${base.charAt(0).toUpperCase()}${base.slice(1)}`;
}

/** No machine yet: the pitch on the left with Add a machine and How it works, the three steps on the right. */
function MachinesEmpty({ onAdd }: { onAdd: () => void }) {
  const { config } = useServices();
  const steps: Array<[string, string]> = [
    ['Download the connector', 'Windows 10 or 11, or Linux. About 60 MB.'],
    ['Pair it with a one-time code', 'It connects out to OccipLab. Nothing connects in to your computer.'],
    ['Choose Linked Resources when you run', 'Progress and results appear here as usual.'],
  ];
  return (
    <section className="machines-empty" aria-label="Link your first machine">
      <div className="machines-empty-pitch">
        <span className="machines-icon machines-icon--lg" aria-hidden="true">
          <Cpu />
        </span>
        <h2 className="machines-empty-title">Track and train on your own NVIDIA GPU, free</h2>
        <p className="muted machines-empty-copy">
          Install one small program on a computer with an NVIDIA graphics card. You can then choose it in place of the cloud, with no GPU time to pay for and no queue.
        </p>
        <div className="machines-empty-actions">
          <Button variant="primary" icon={<Plus />} onClick={onAdd}>
            Add a machine
          </Button>
          {config.connectorDocsUrl ? (
            <a className="btn btn-secondary" href={config.connectorDocsUrl}>
              How it works
            </a>
          ) : null}
        </div>
      </div>
      <ol className="machines-steps">
        {steps.map(([title, sub], index) => (
          <li key={title} className="machines-step">
            <span className="machines-step-num" aria-hidden="true">
              {index + 1}
            </span>
            <span>
              <b className="machines-step-title">{title}</b>
              <span className="muted">{sub}</span>
            </span>
          </li>
        ))}
        <li className="muted machines-steps-needs">Needs an NVIDIA GPU with 6 GB or more, 8 GB for training.</li>
      </ol>
    </section>
  );
}

/** What a machine needs, what happens to the data, and what removing does. Below the machines under 1100 px. */
function MachinesAbout() {
  const rows: Array<{ icon: ReactNode; title: string; text: string }> = [
    {
      icon: <Cpu />,
      title: 'What a machine needs',
      text: 'Windows 10 or 11, or Linux. An NVIDIA GPU with 6 GB or more, 8 GB for training, and an up-to-date driver. No Docker, no Python.',
    },
    {
      icon: <ShieldCheck />,
      title: 'Your data',
      text: 'Videos and results pass through your cloud storage. A machine gets only the files one run needs, through links that expire within 30 minutes.',
    },
    {
      icon: <Unplug />,
      title: 'Removing a machine',
      text: 'Its connector stops at once. A run on it ends, and you can start it again in the cloud.',
    },
  ];
  return (
    <aside className="machines-about" aria-label="About linked machines">
      {rows.map((row) => (
        <div key={row.title} className="machines-about-row">
          <span className="muted machines-about-icon" aria-hidden="true">
            {row.icon}
          </span>
          <div>
            <h2 className="machines-about-title">{row.title}</h2>
            <p className="muted">{row.text}</p>
          </div>
        </div>
      ))}
    </aside>
  );
}

/** A device icon from what the machine reports: a laptop GPU, a Linux box, else a desktop. Display only. */
function deviceIcon(machine: Machine): ReactNode {
  if (machine.gpus.some((gpu) => /laptop/i.test(gpu.name))) return <Laptop />;
  if (machine.os.toLowerCase() === 'linux') return <Server />;
  return <Monitor />;
}

type Tone = 'ok' | 'busy' | 'warn' | 'off';

/** The machine's state in words and tone: online, busy, paused, offline, never seen, or update needed. */
export function machineStatus(machine: Machine): { label: string; tone: Tone } {
  const status = machine.status.toLowerCase();
  if (!machine.online) return machine.lastSeenAt ? { label: 'Offline', tone: 'off' } : { label: 'Never seen', tone: 'off' };
  if (status === 'update_required') return { label: 'Update needed', tone: 'warn' };
  if (status === 'paused') return { label: 'Paused', tone: 'warn' };
  if (status === 'busy') return { label: 'Busy', tone: 'busy' };
  return { label: 'Online', tone: 'ok' };
}

const gb = (mb: number): number => Math.round(mb / 1024);

/** The download for a machine's system: Linux gets the Linux one only, any other system the Windows one. Nothing when none is set. */
export function updateUrl(machine: Machine, config: { connectorDownloadUrl?: string | undefined; connectorLinuxDownloadUrl?: string | undefined }): string | undefined {
  return machine.os.toLowerCase() === 'linux' ? config.connectorLinuxDownloadUrl : config.connectorDownloadUrl;
}

/** One machine: who it is and its state, the update line when it is too old, its GPUs side by side, and the work it may run. */
function MachineCard({
  machine,
  kinds,
  run,
  onRename,
  onRemove,
}: {
  machine: Machine;
  kinds: readonly Workload[];
  run: ActivityEntry | null;
  onRename: () => void;
  onRemove: () => void;
}) {
  const { config } = useServices();
  const titleId = useId();
  const status = machineStatus(machine);
  const updateNeeded = machine.status.toLowerCase() === 'update_required';
  const download = updateNeeded ? updateUrl(machine, config) : undefined;
  const sub = [
    `${osLine(machine)}, connector ${machine.connectorVersion}`,
    machine.online ? null : machine.lastSeenAt ? `last seen ${relativeTime(machine.lastSeenAt).replace(/^Just now$/, 'just now')}` : 'never seen',
  ]
    .filter(Boolean)
    .join(', ');

  // The run is shown under its GPU when the API names both ids; else once, for the machine.
  const runGpu = machine.currentRun?.deviceId ? machine.gpus.findIndex((gpu) => gpu.deviceId === machine.currentRun?.deviceId) : -1;
  const text = runText(machine, run, kinds);
  const runLine = text && machine.currentRun ? (
    <Link className="machines-run" to="/jobs/$jobId" params={{ jobId: machine.currentRun.jobId }}>
      <span className="machines-live" aria-hidden="true" />
      {text}
    </Link>
  ) : null;

  return (
    <section className="machines-card" aria-labelledby={titleId}>
      <div className="machines-card-head">
        <span className="machines-icon" aria-hidden="true">
          {deviceIcon(machine)}
        </span>
        <div className="machines-card-id">
          <h2 className="machines-card-name" id={titleId}>
            {machine.name}
          </h2>
          <span className="muted machines-card-sub">{sub}</span>
        </div>
        <span className={`machines-state machines-state--${status.tone}`}>
          <span className="machines-dot" aria-hidden="true" />
          {status.label}
        </span>
        <IconButton label={`Rename ${machine.name}`} onClick={onRename}>
          <Pencil />
        </IconButton>
        <IconButton label={`Remove ${machine.name}`} danger onClick={onRemove}>
          <Trash2 />
        </IconButton>
      </div>

      {updateNeeded ? (
        <div className="machines-update">
          <TriangleAlert aria-hidden="true" />
          <span>This connector is too old to take new runs. Update it on the machine.</span>
          {download ? (
            <a className="btn btn-secondary btn-sm" href={download} aria-label={`Download the update for ${machine.name}`}>
              <Download aria-hidden="true" />
              Download the update
            </a>
          ) : null}
        </div>
      ) : null}

      {runLine && runGpu === -1 ? <div className="machines-run-row">{runLine}</div> : null}

      <div className="machines-gpus">
        {machine.gpus.length === 0 ? (
          <div className="machines-gpu">
            <span className="muted">No GPU reported</span>
          </div>
        ) : (
          machine.gpus.map((gpu, index) => {
            const total = gpu.vramMb;
            const known = machine.online && !gpu.disabled && gpu.freeVramMb != null && total > 0;
            const used = known ? Math.max(0, Math.min(100, Math.round(((total - (gpu.freeVramMb ?? 0)) / total) * 100))) : 0;
            let line: ReactNode = null;
            if (gpu.disabled) line = <span className="machines-gpu-off">Off on this machine</span>;
            else if (!machine.online) line = 'Not connected';
            else if (index === runGpu) line = runLine;
            else if (status.label === 'Paused') line = 'Paused';
            else if (!machine.currentRun) line = 'Idle';
            else if (runGpu !== -1) line = 'Idle';
            return (
              <div key={gpu.deviceId ?? index} className="machines-gpu">
                <span className="machines-gpu-top">
                  <span className="machines-gpu-name">{gpu.name}</span>
                  <span className="muted machines-gpu-mem">{known ? `${gb(gpu.freeVramMb ?? 0)} GB free of ${gb(total)}` : `${gb(total)} GB`}</span>
                </span>
                <span className="machines-meter" aria-hidden="true">
                  <span style={{ width: `${used}%` }} />
                </span>
                {line ? <span className="muted machines-gpu-line">{line}</span> : null}
              </div>
            );
          })
        )}
      </div>

      <WorkBoxes machine={machine} kinds={kinds} />
    </section>
  );
}

/** May run: a box for each kind of work the server lists. A save that fails goes back and says so. */
function WorkBoxes({ machine, kinds }: { machine: Machine; kinds: readonly Workload[] }) {
  const update = useUpdateMachine();
  if (kinds.length === 0) return null;
  // While a save is out the boxes show what was asked for; when it fails they show the saved choice again.
  const allowed = update.isPending && update.variables?.patch.allowedKinds ? update.variables.patch.allowedKinds : (machine.allowedKinds ?? []);

  const toggle = (kind: string, checked: boolean) => {
    if (update.isPending) return;
    const current = machine.allowedKinds ?? [];
    const next = checked ? [...current, kind] : current.filter((k) => k !== kind);
    update.mutate({ machineId: machine.machineId, patch: { allowedKinds: next } });
  };

  return (
    <div className="machines-work" role="group" aria-label={`Work ${machine.name} may run`} aria-busy={update.isPending || undefined}>
      <span className="muted machines-work-label" aria-hidden="true">
        May run
      </span>
      {kinds.map((workload) => {
        const needsId = `${machine.machineId}-${workload.kind}-needs`;
        return (
          <Tooltip key={workload.kind} content={`Needs ${workload.needs}`} side="top">
            <label className="machines-work-box">
              <input
                type="checkbox"
                checked={allowed.includes(workload.kind)}
                aria-label={`${workload.name} on ${machine.name}`}
                aria-describedby={needsId}
                onChange={(event) => toggle(workload.kind, event.target.checked)}
              />
              {workload.name}
              <span id={needsId} className="visually-hidden">
                Needs {workload.needs}
              </span>
            </label>
          </Tooltip>
        );
      })}
      {update.isError ? (
        <p className="machines-work-error" role="alert">
          <CircleAlert aria-hidden="true" />
          Your choice could not be saved, so the boxes went back. Try again.
        </p>
      ) : null}
    </div>
  );
}

function RenameMachineDialog({ machine, onClose }: { machine: Machine; onClose: () => void }) {
  const update = useUpdateMachine();
  const [name, setName] = useState(machine.name);
  const trimmed = name.trim();
  const invalid = trimmed.length < 1 || trimmed.length > 60;

  const save = () => {
    if (invalid) return;
    update.mutate(
      { machineId: machine.machineId, patch: { name: trimmed } },
      {
        onSuccess: () => {
          toast.success('Machine renamed.', `rename-${machine.machineId}`);
          onClose();
        },
        onError: (error) => toast.error(error instanceof Error ? error.message : 'The name could not be saved.', `rename-failed-${machine.machineId}`),
      },
    );
  };

  return (
    <Modal
      title={`Rename ${machine.name}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={update.isPending}>
            Cancel
          </Button>
          <Button variant="primary" busy={update.isPending} disabled={invalid} onClick={save}>
            Rename
          </Button>
        </>
      }
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <TextInput aria-label="New name" invalid={invalid} aria-describedby={invalid ? `rename-${machine.machineId}-hint` : undefined} value={name} maxLength={60} onChange={(event) => setName(event.target.value)} />
      </form>
      {invalid ? <p id={`rename-${machine.machineId}-hint`} className="muted" role="alert">The name needs 1 to 60 characters.</p> : null}
    </Modal>
  );
}

/** It names the machine and, when one is going, the run that will end. */
function RemoveMachineDialog({ machine, activity, kinds, onClose }: { machine: Machine; activity: readonly ActivityEntry[]; kinds: readonly Workload[]; onClose: () => void }) {
  const remove = useRemoveMachine();
  const run = machine.currentRun;
  const entry = runFor(machine, activity);
  const what = run ? (entry ? `${activityLabel(entry.kind).toLowerCase()}${entry.jobName ? ` ${entry.jobName}` : ''}` : kindName(run.kind, kinds).toLowerCase()) : '';

  return (
    <ConfirmDialog
      title="Remove this machine?"
      confirmLabel="Remove machine"
      danger
      busy={remove.isPending}
      onConfirm={() =>
        remove.mutate(machine.machineId, {
          onSuccess: () => {
            toast.success(`${machine.name} removed.`, `remove-${machine.machineId}`);
            onClose();
          },
          onError: (error) => toast.error(error instanceof Error ? error.message : 'The machine could not be removed.', `remove-failed-${machine.machineId}`),
        })
      }
      onCancel={onClose}
    >
      {run ? (
        <p>
          <b>{machine.name}</b> is running {what}. That run ends when the machine next checks in, and you can start it again in the cloud.
        </p>
      ) : (
        <p>
          <b>{machine.name}</b> will stop taking work at once.
        </p>
      )}
      <p className="muted">To use the machine again, pair it with a new code.</p>
    </ConfirmDialog>
  );
}
