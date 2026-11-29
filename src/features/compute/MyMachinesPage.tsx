import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Cpu, Laptop, Monitor, Plus, Server } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useApi, useServices } from '@/app/services.tsx';
import { relativeTime } from '@/shared/lib/format.ts';
import { Button } from '@/shared/ui/Button.tsx';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog.tsx';
import { Modal } from '@/shared/ui/Modal.tsx';
import { PageHeader } from '@/shared/ui/PageHeader.tsx';
import { TextInput } from '@/shared/ui/Field.tsx';
import { toast } from '@/shared/ui/toast.ts';
import { AddMachineModal } from './AddMachineModal.tsx';
import { machinesOptions, useRemoveMachine, useUpdateMachine, workloadsOptions } from './queries.ts';
import { osLine, type Machine } from './types.ts';
import './MyMachinesPage.css';

/**
 * Linked Resources (Settings): the computers paired to the account, what they can run, and the
 * add / rename / remove actions. The list re-reads itself every 15 s while the page is open
 * (machines are not on the SSE stream in the MVP).
 */
export function MyMachinesPage() {
  const api = useApi();
  const machines = useQuery(machinesOptions(api));
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState<Machine | null>(null);
  const [removing, setRemoving] = useState<Machine | null>(null);

  const items = machines.data?.items ?? [];
  const empty = items.length === 0 && !machines.isLoading && !machines.isError;

  return (
    <div className="machines-page">
      <nav className="tool-breadcrumb" aria-label="You are here">
        <Link to="/settings">Settings</Link>
        <span aria-hidden="true"> / </span>
        <span aria-current="page">Linked Resources</span>
      </nav>
      <PageHeader title="Linked Resources" count={items.length || undefined}>
        {/* With no machine the empty state carries the one Add button (as drawn); the header's is for the list. */}
        {items.length > 0 ? (
          <Button variant="primary" icon={<Plus />} onClick={() => setAdding(true)}>
            Add a machine
          </Button>
        ) : null}
      </PageHeader>
      {empty ? null : (
        <p className="muted machines-intro">
          Computers with an NVIDIA GPU that can run your tracking, re-anchoring and training. Results land in the app exactly as if the cloud had run them.
        </p>
      )}

      {machines.isError ? (
        <p role="alert">Your machines could not be loaded.</p>
      ) : empty ? (
        <MachinesEmpty onAdd={() => setAdding(true)} />
      ) : items.length > 0 ? (
        <>
          <section className="machines-list" aria-label="Paired machines">
            <div className="machines-head" aria-hidden="true">
              <span>Machine</span>
              <span>GPU</span>
              <span>Status</span>
              <span />
            </div>
            {items.map((machine) => (
              <MachineRow key={machine.machineId} machine={machine} onRename={() => setRenaming(machine)} onRemove={() => setRemoving(machine)} />
            ))}
          </section>
          <MachinesInfo />
        </>
      ) : null}

      {adding ? <AddMachineModal onClose={() => setAdding(false)} /> : null}
      {renaming ? <RenameMachineDialog machine={renaming} onClose={() => setRenaming(null)} /> : null}
      {removing ? <RemoveMachineDialog machine={removing} onClose={() => setRemoving(null)} /> : null}
    </div>
  );
}

/** No machine yet: the selling point and the Add button on the left, the three steps and the needs on the right. */
function MachinesEmpty({ onAdd }: { onAdd: () => void }) {
  const { config } = useServices();
  const steps: Array<[string, string]> = [
    ['Download the connector', 'Windows 10 or 11, or Linux'],
    ['Pair it with a one-time code', 'It connects out to us; nothing connects in to your computer'],
    ['Choose Linked Resources when you run', 'Progress and results appear here as usual'],
  ];
  return (
    <section className="machines-empty" aria-label="Link your first machine">
      <div className="machines-empty-pitch">
        <span className="machines-empty-icon" aria-hidden="true">
          <Cpu />
        </span>
        <h2 className="machines-empty-title">Run tracking and training on your own NVIDIA GPU, free</h2>
        <p className="muted machines-empty-copy">
          Install one small program on a computer with an NVIDIA graphics card. It shows up here, and on Track, Fix and Train you can choose to run on it
          instead of the cloud. No GPU time to pay for, no cloud queue.
        </p>
        <div className="machines-empty-actions">
          <Button variant="primary" icon={<Plus />} onClick={onAdd}>
            Add a machine
          </Button>
          {config.connectorDocsUrl ? <a href={config.connectorDocsUrl}>How it works</a> : null}
        </div>
      </div>
      <div className="machines-empty-steps">
        <ol className="machines-steps">
          {steps.map(([title, sub], index) => (
            <li key={title} className="machines-step">
              <span className="machines-step-num" aria-hidden="true">
                {index + 1}
              </span>
              <div>
                <div className="machines-step-title">{title}</div>
                <div className="muted machines-step-sub">{sub}</div>
              </div>
            </li>
          ))}
        </ol>
        <p className="muted machines-empty-needs">Needs an NVIDIA GPU with 6 GB or more (8 GB for training) and an up-to-date NVIDIA driver. Nothing else to install.</p>
      </div>
    </section>
  );
}

/** The three cards under the list. */
function MachinesInfo() {
  return (
    <div className="machines-info">
      <section className="machines-info-card">
        <h2>What a machine needs</h2>
        <p className="muted">
          Windows 10 or 11, or Linux. An NVIDIA GPU with 6 GB or more for tracking (8 GB for training) and an up-to-date NVIDIA driver. Nothing else to install: no Docker, no Python.
        </p>
      </section>
      <section className="machines-info-card">
        <h2>Your data</h2>
        <p className="muted">
          Videos and results still pass through your account&apos;s cloud storage. A machine gets only the files one run needs, through links that expire within 30 minutes, and keeps a copy of a
          job&apos;s inputs so repeat runs start fast.
        </p>
      </section>
      <section className="machines-info-card">
        <h2>Removing a machine</h2>
        <p className="muted">Its connector stops working at once. A run already going on it ends when it next checks in, and you can start it again in the cloud.</p>
      </section>
    </div>
  );
}

/** A device icon from what the machine reports: a laptop GPU, a Linux box, else a desktop. Display only. */
function deviceIcon(machine: Machine): { icon: ReactNode; tone: 'desktop' | 'laptop' | 'server' } {
  if (machine.gpus.some((gpu) => /laptop/i.test(gpu.name))) return { icon: <Laptop />, tone: 'laptop' };
  if (machine.os.toLowerCase() === 'linux') return { icon: <Server />, tone: 'server' };
  return { icon: <Monitor />, tone: 'desktop' };
}

/** The GPU in two lines, as drawn: its name, then "24 GB · 21 GB free". */
function gpuLines(machine: Machine): { name: string; memory: string | null } {
  const gpu = machine.gpus[0];
  if (!gpu) return { name: 'No GPU reported', memory: null };
  const total = `${Math.round(gpu.vramMb / 1024)} GB`;
  const free = gpu.freeVramMb != null ? ` · ${Math.round(gpu.freeVramMb / 1024)} GB free` : '';
  return { name: machine.gpus.length > 1 ? `${gpu.name} +${machine.gpus.length - 1}` : gpu.name, memory: `${total}${free}` };
}

/** One machine: its name and OS, its GPU, its live status, and what work it may run. */
function MachineRow({ machine, onRename, onRemove }: { machine: Machine; onRename: () => void; onRemove: () => void }) {
  const api = useApi();
  const { config } = useServices();
  const workloads = useQuery(workloadsOptions(api));
  const update = useUpdateMachine();

  const status = machineStatus(machine);
  const allowed = machine.allowedKinds;
  const kinds = workloads.data ?? [];
  const device = deviceIcon(machine);
  const gpu = gpuLines(machine);

  const toggleKind = (kind: string, checked: boolean) => {
    const next = checked ? [...(allowed ?? []), kind] : (allowed ?? []).filter((k) => k !== kind);
    update.mutate({ machineId: machine.machineId, patch: { allowedKinds: next } });
  };

  const seen = machine.online ? 'Last seen just now' : (machine.lastSeenAt ? `Last seen ${relativeTime(machine.lastSeenAt)}` : 'Never seen');

  return (
    <div className="machines-row">
      <div className="machines-cell machines-cell-id">
        <span className={`machines-device machines-device--${device.tone}`} aria-hidden="true">
          {device.icon}
        </span>
        <div className="machines-row-id">
          <span className="machines-row-name">{machine.name}</span>
          <span className="muted machines-row-os">
            {osLine(machine)} · connector {machine.connectorVersion}
          </span>
        </div>
      </div>
      <div className="machines-cell machines-row-gpu">
        <span className="machines-row-gpu-name">{gpu.name}</span>
        {gpu.memory ? <span className="muted machines-row-os">{gpu.memory}</span> : null}
      </div>
      <div className="machines-cell machines-row-status">
        <span className={`machines-chip machines-chip--${status.tone}`}>
          <span className={`machines-dot machines-dot--${status.tone}`} aria-hidden="true" />
          {status.label}
        </span>
        {machine.status.toLowerCase() === 'update_required' && config.connectorDownloadUrl ? (
          <a className="machines-row-seen" href={config.connectorDownloadUrl}>
            Download the connector
          </a>
        ) : machine.currentRun ? (
          <Link className="machines-row-seen" to="/jobs/$jobId" params={{ jobId: machine.currentRun.jobId }}>
            View the run
          </Link>
        ) : (
          <span className="muted machines-row-seen">{seen}</span>
        )}
      </div>
      <div className="machines-cell machines-row-actions">
        <Button size="sm" onClick={onRename}>
          Rename
        </Button>
        <Button size="sm" variant="danger" onClick={onRemove}>
          Remove
        </Button>
      </div>
      {kinds.length > 0 ? (
        <details className="machines-workloads">
          <summary>Work it may run</summary>
          <div className="machines-workloads-list">
            {kinds.map((workload) => (
              <label key={workload.kind} className="machines-workload">
                <input
                  type="checkbox"
                  checked={allowed?.includes(workload.kind) ?? false}
                  onChange={(event) => toggleKind(workload.kind, event.target.checked)}
                  disabled={update.isPending}
                />
                <span>
                  {workload.name}
                  <span className="muted"> — {workload.needs}</span>
                </span>
              </label>
            ))}
          </div>
        </details>
      ) : null}
    </div>
  );
}

/** The machine's live status, in words and tone. */
function machineStatus(machine: Machine): { label: string; tone: 'ok' | 'off' | 'warn' | 'busy' } {
  const status = machine.status.toLowerCase();
  if (status === 'update_required') return { label: 'Update required', tone: 'warn' };
  if (status === 'paused') return { label: 'Paused', tone: 'warn' };
  if (!machine.online) return { label: 'Offline', tone: 'off' };
  if (status === 'busy') return { label: machine.currentRun ? `Busy · ${machine.currentRun.kind.replace('.run', '')}` : 'Busy', tone: 'busy' };
  return { label: 'Online · idle', tone: 'ok' };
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
      <TextInput aria-label="New name" value={name} maxLength={60} onChange={(event) => setName(event.target.value)} />
      {invalid ? <p className="muted" role="alert">The name needs 1 to 60 characters.</p> : null}
    </Modal>
  );
}

function RemoveMachineDialog({ machine, onClose }: { machine: Machine; onClose: () => void }) {
  const remove = useRemoveMachine();

  return (
    <ConfirmDialog
      title={`Remove ${machine.name}?`}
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
      <p>
        Its connector stops working at once. A run already going on it ends when it next checks in, and you can start it again in the cloud.
      </p>
    </ConfirmDialog>
  );
}
