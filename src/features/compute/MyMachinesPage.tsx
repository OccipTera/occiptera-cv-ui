import { useQuery } from '@tanstack/react-query';
import { Cpu, Monitor, Plus } from 'lucide-react';
import { useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { relativeTime } from '@/shared/lib/format.ts';
import { Button } from '@/shared/ui/Button.tsx';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog.tsx';
import { EmptyState } from '@/shared/ui/EmptyState.tsx';
import { Modal } from '@/shared/ui/Modal.tsx';
import { PageHeader } from '@/shared/ui/PageHeader.tsx';
import { TextInput } from '@/shared/ui/Field.tsx';
import { toast } from '@/shared/ui/toast.ts';
import { AddMachineModal } from './AddMachineModal.tsx';
import { machinesOptions, useRemoveMachine, useUpdateMachine, workloadsOptions } from './queries.ts';
import { gpuLine, osLine, type Machine } from './types.ts';
import './MyMachinesPage.css';

/**
 * My machines (Settings): the computers paired to the account, what they can run, and the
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

  return (
    <div className="machines-page">
      <PageHeader title="My machines" count={items.length || undefined}>
        {/* With no machine the empty state carries the one Add button (as drawn); the header's is for the list. */}
        {items.length > 0 ? (
          <Button variant="primary" icon={<Plus />} onClick={() => setAdding(true)}>
            Add a machine
          </Button>
        ) : null}
      </PageHeader>
      <p className="muted machines-intro">
        Computers with an NVIDIA GPU that can run your tracking, re-anchoring and training. Results land in the app exactly as if the cloud had run them.
      </p>

      {machines.isError ? (
        <p role="alert">Your machines could not be loaded.</p>
      ) : items.length === 0 && !machines.isLoading ? (
        <EmptyState
          icon={<Cpu />}
          action={
            <Button variant="primary" icon={<Plus />} onClick={() => setAdding(true)}>
              Add a machine
            </Button>
          }
        >
          <span className="machines-empty-title">Run tracking and training on your own NVIDIA GPU, free</span>
          <br />
          Install one small program on a computer with an NVIDIA graphics card. It shows up here, and on Track, Fix and Train you can choose to run on it
          instead of the cloud. No GPU time to pay for, no cloud queue.
          <br />
          <span className="machines-empty-needs">Needs an NVIDIA GPU with 6 GB or more (8 GB for training) and an up-to-date NVIDIA driver. Nothing else to install.</span>
        </EmptyState>
      ) : (
        <section className="machines-list" aria-label="Paired machines">
          {items.map((machine) => (
            <MachineRow key={machine.machineId} machine={machine} onRename={() => setRenaming(machine)} onRemove={() => setRemoving(machine)} />
          ))}
        </section>
      )}

      {adding ? <AddMachineModal onClose={() => setAdding(false)} /> : null}
      {renaming ? <RenameMachineDialog machine={renaming} onClose={() => setRenaming(null)} /> : null}
      {removing ? <RemoveMachineDialog machine={removing} onClose={() => setRemoving(null)} /> : null}
    </div>
  );
}

/** One machine: its name and OS, its GPU, its live status, and what work it may run. */
function MachineRow({ machine, onRename, onRemove }: { machine: Machine; onRename: () => void; onRemove: () => void }) {
  const api = useApi();
  const workloads = useQuery(workloadsOptions(api));
  const update = useUpdateMachine();

  const status = machineStatus(machine);
  const allowed = machine.allowedKinds;
  const kinds = workloads.data ?? [];

  const toggleKind = (kind: string, checked: boolean) => {
    const next = checked ? [...(allowed ?? []), kind] : (allowed ?? []).filter((k) => k !== kind);
    update.mutate({ machineId: machine.machineId, patch: { allowedKinds: next } });
  };

  return (
    <div className="machines-row">
      <div className="machines-row-main">
        <span className={`machines-dot ${status.tone}`} aria-hidden="true" />
        <div className="machines-row-id">
          <span className="machines-row-name">{machine.name}</span>
          <span className="muted machines-row-os">
            {osLine(machine)} · connector {machine.connectorVersion}
          </span>
        </div>
        <span className="machines-row-gpu">
          <Monitor aria-hidden="true" />
          {gpuLine(machine)}
        </span>
        <div className="machines-row-status">
          <span className={`machines-chip machines-chip--${status.tone}`}>{status.label}</span>
          <span className="muted machines-row-seen">{machine.online ? 'Last seen just now' : `Last seen ${relativeTime(machine.lastSeenAt)}`}</span>
        </div>
      </div>
      <div className="machines-row-actions">
        <Button size="sm" onClick={onRename}>
          Rename
        </Button>
        <Button size="sm" variant="danger" onClick={onRemove}>
          Remove
        </Button>
      </div>
      {kinds.length > 0 ? (
        <fieldset className="machines-workloads">
          <legend>Work it may run</legend>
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
        </fieldset>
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
