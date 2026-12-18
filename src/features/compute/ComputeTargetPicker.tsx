import * as RadioGroup from '@radix-ui/react-radio-group';
import { useQuery } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import { Fragment } from 'react';
import { useApi } from '@/app/services.tsx';
import { RadioCards } from '@/shared/ui/RadioCards.tsx';
import { machinesOptions, targetsOptions, useSaveTarget, workloadsOptions } from './queries.ts';
import { gpuEntries, mostFreeVramMb, parseTargetValue, reasonLine, targetValue, type Device, type Machine } from './types.ts';
import './ComputeTargetPicker.css';

interface Props {
  /** The workload kind the picker is for (the targets are fetched for it). */
  kind: string;
  /** The current choice, as the picker's values spell it (`cloud`, `machine`, `machine:<id>`, `machine:<id>:<deviceId>`). */
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  /** The start was refused: the hint then only says the choice is remembered, and the error shows below it. */
  startError?: string | null;
}

/** The card value that stands for every machine; the rows below it carry the actual choice. */
const LINKED = 'linked';

/** The inner value of the "Any GPU" row of a machine's GPU step. */
const ANY_GPU = '__any__';

/** "RTX 5080 · 2 GB free, RTX 3060 · 8 GB free" for a machine row: every GPU the machine reports. */
function gpuSummary(machine: Machine | undefined): string | undefined {
  const entries = gpuEntries(machine);
  return entries.length > 0 ? entries.map((gpu) => gpu.summary).join(', ') : undefined;
}

/** The device name without the vendor prefix, the rule `gpuEntries` uses for a machine's GPUs. */
function shortDeviceName(name: string): string {
  return name.replace(/^(NVIDIA\s+)?GeForce\s+/i, '');
}

/** Gigabytes with one decimal when it is not whole and small (1.2, 1.5), else whole. */
function gb(mb: number): string {
  const v = mb / 1024;
  return v < 10 && Math.abs(v - Math.round(v)) >= 0.05 ? v.toFixed(1) : String(Math.round(v));
}

/** The memory line of a GPU row: "24 GB · 22 GB free" (the free part only when the machine reports it). */
function memoryLine(device: Device): string {
  const total = `${Math.round(device.vramMb / 1024)} GB`;
  const free = device.freeVramMb != null ? `${gb(device.freeVramMb)} GB free` : null;
  return free ? `${total} · ${free}` : total;
}

/** Why a GPU cannot be chosen, in words; the workload's `needs` text is the number in the sentence. */
function deviceReasonText(device: Device, needs: string | null): string {
  switch (device.reason) {
    case 'busy':
      return `Busy: ${device.freeVramMb != null ? `${gb(device.freeVramMb)} GB free` : 'no free memory reported'}${needs ? `, needs ${needs}` : ''}`;
    case 'disabled':
      return 'Turned off in the connector';
    case 'too_small':
      return `Too small: ${Math.round(device.vramMb / 1024)} GB${needs ? `, needs ${needs}` : ''}`;
    default:
      return device.reason ?? '';
  }
}

/**
 * "Where to run": the cloud, or Linked Resources. Choosing Linked Resources opens the list of
 * machines: "Any of my machines" (the first free one) when there is more than one, then one row
 * per machine with its GPU and free memory, or in grey the reason it cannot be chosen.
 * A chosen machine with GPUs opens its GPU step: "Any GPU" plus one row per GPU, or the single
 * GPU alone. It knows no kind: every label, need and reason comes from `GET /compute/targets?kind=…`,
 * so a new workload's page uses it and writes no compute code. The choice is remembered per kind on the server.
 */
export function ComputeTargetPicker({ kind, value, onChange, disabled = false, startError = null }: Props) {
  const api = useApi();
  const targets = useQuery(targetsOptions(api, kind));
  const workloads = useQuery(workloadsOptions(api));
  const paired = useQuery(machinesOptions(api));
  const save = useSaveTarget(kind);

  const data = targets.data;
  const machines = (data?.targets ?? []).filter((t) => t.type === 'machine');
  // No machines at all: the picker is hidden entirely (the page offers the "Run on your own GPU" link).
  if (!targets.isLoading && machines.length === 0) return null;

  // The server remembers `cloud`, `machine` (any) or `machine:<id>`. A failed save is reported by the
  // app's mutation handler (a toast), so it is never silent.
  const choose = (next: string) => {
    onChange(next);
    save.mutate(next);
  };

  const needs = workloads.data?.find((w) => w.kind === kind)?.needs ?? null;
  const cloud = (data?.targets ?? []).find((t) => t.type === 'cloud');
  const available = machines.filter((m) => m.available);
  const several = machines.length > 1;
  const onMachine = value !== 'cloud';
  // "machine" with one machine can only mean that machine: show its row checked.
  const only = !several && machines.length === 1 ? targetValue({ type: 'machine', machineId: machines[0]?.machineId ?? undefined }) : null;
  const rowsValue = value === 'machine' && only ? only : value;
  const details = new Map((paired.data?.items ?? []).map((m) => [m.machineId, m]));

  // The value in force, split: which machine, and which of its GPUs (if any).
  const picked = parseTargetValue(value);
  const pickedMachineId = picked.type === 'machine' ? picked.machineId : undefined;
  const pickedDeviceId = picked.type === 'machine' ? picked.deviceId : undefined;
  // A value that names a device the machine does not list, or a one-GPU machine's pin, is
  // treated as "Any GPU" being selected.
  const listed = pickedMachineId ? machines.find((m) => m.machineId === pickedMachineId)?.devices ?? [] : [];
  const pinnedDevice = listed.length >= 2 && pickedDeviceId ? listed.find((d) => d.deviceId === pickedDeviceId) ?? null : null;

  // Choosing the card picks the sensible machine: "any" when there are several, else the one that is free.
  const chooseCard = (next: string) => {
    if (next === 'cloud') return choose('cloud');
    if (several && available.length > 0) return choose('machine');
    const first = available[0];
    if (first) choose(targetValue({ type: 'machine', machineId: first.machineId ?? undefined }));
  };

  // When no machine can take the run the card says why (the reasons are the server's).
  const noneFree = machines.length > 0 && available.length === 0;
  const linkedWhy = noneFree ? (several ? 'None of your machines can run this right now' : reasonLine(machines[0]?.reason, machines[0]?.name, needs, machines[0]?.reason === 'not_enough_vram' ? mostFreeVramMb(details.get(machines[0]?.machineId ?? '')) : null)) : undefined;

  const cards = [
    { value: 'cloud', title: 'Cloud GPU', disabled: disabled || (cloud ? !cloud.available : false) },
    { value: LINKED, title: 'Linked Resources', disabled: disabled || noneFree },
  ];

  const chosenMachine = pickedMachineId ? machines.find((m) => m.machineId === pickedMachineId) ?? null : null;
  // When no machine can run the workload the warning line below the cards carries the reason; the hint
  // then only says the choice is remembered, never repeats the reason.
  const hint =
    startError
      ? 'Remembered for next time.'
      : value === 'cloud'
        ? 'Counts towards your cloud runs. Remembered for next time.'
        : linkedWhy
          ? 'Remembered for next time.'
          : chosenMachine && !chosenMachine.available && chosenMachine.devices.length > 0 && chosenMachine.reason === 'offline'
            ? `${chosenMachine.name ?? chosenMachine.machineId ?? 'machine'} is offline. The run waits for it. Remembered for next time.`
            : pinnedDevice
              ? `Runs on ${shortDeviceName(pinnedDevice.name)} only. Remembered for next time.`
              : chosenMachine && !chosenMachine.available
                ? reasonLine(chosenMachine.reason, chosenMachine.name, needs, chosenMachine.reason === 'not_enough_vram' ? mostFreeVramMb(details.get(chosenMachine.machineId ?? '')) : null)
                : 'Your machine is free to use. Results appear here as usual. Remembered for next time.';

  return (
    <div className="compute-picker">
      <div className="compute-picker-places">
        <RadioCards label="Where to run" value={onMachine ? LINKED : 'cloud'} onChange={chooseCard} cards={cards} />
      </div>
      {linkedWhy ? (
        <p className="compute-picker-warning" role="status">
          {linkedWhy}
        </p>
      ) : null}
      {onMachine ? (
        <RadioGroup.Root className="compute-picker-list" value={rowsValue} onValueChange={choose} aria-label="Linked Resources">
          {several ? (
            <Row value="machine" selected={value === 'machine'} disabled={disabled || available.length === 0} title="Any of my machines" detail="first free one" />
          ) : null}
          {machines.map((m) => {
            const rowValue = targetValue({ type: 'machine', machineId: m.machineId ?? undefined });
            const name = m.name ?? m.machineId ?? 'machine';
            const machine = details.get(m.machineId ?? '');
            // The chosen machine's row says how many GPUs its step lists; the rest keep the GPU line.
            const selected = rowsValue === rowValue || pickedMachineId === m.machineId;
            const stepShown = selected && m.devices.length > 0;
            // With one machine and no free machine at all, the warning line under the cards already
            // carries the reason; the row then only keeps the GPU line when it adds something new.
            const detail = m.available || (stepShown && m.reason !== 'offline')
              ? stepShown
                ? `${m.devices.length} GPU${m.devices.length === 1 ? '' : 's'}`
                : gpuSummary(machine)
              : linkedWhy && !several
                ? m.reason === 'not_enough_vram'
                  ? gpuSummary(machine)
                  : undefined
                : [reasonLine(m.reason, m.name, needs, m.reason === 'not_enough_vram' ? mostFreeVramMb(machine) : null), m.reason === 'not_enough_vram' ? gpuSummary(machine) : undefined].filter(Boolean).join('. ');
            return (
              <Fragment key={rowValue}>
                <Row value={rowValue} selected={selected} disabled={disabled || !m.available} title={name} detail={detail} />
                {stepShown ? (
                  <GpuStep rowValue={rowValue} name={name} devices={m.devices} offline={!m.available} locked={disabled} needs={needs} pinnedDeviceId={pinnedDevice?.deviceId ?? null} onChoose={choose} />
                ) : null}
              </Fragment>
            );
          })}
        </RadioGroup.Root>
      ) : null}
      <p className="compute-picker-hint" {...(linkedWhy && !startError ? {} : { role: 'status' })}>
        {hint}
      </p>
      {startError ? (
        <p className="compute-start-error" role="alert">
          {startError}
        </p>
      ) : null}
    </div>
  );
}

/** One row of the machine list: a check when chosen, the name, and a grey line (the GPU, or why it cannot be chosen). */
function Row({ value, selected, disabled, title, detail, reason }: { value: string; selected: boolean; disabled: boolean; title: string; detail?: string | undefined; reason?: string | undefined }) {
  return (
    <RadioGroup.Item value={value} disabled={disabled} className="compute-picker-row" data-selected={selected || undefined}>
      <span className="compute-picker-check" aria-hidden="true">
        {selected ? <Check /> : null}
      </span>
      <span className="compute-picker-row-title">{title}</span>
      {detail ? <span className="compute-picker-row-detail" data-reason={reason}>{detail}</span> : null}
    </RadioGroup.Item>
  );
}

/**
 * The GPU step under a chosen machine row: "Any GPU" plus one row per GPU when the machine has
 * two or more, the single GPU alone (checked, its value the machine's own) when it has one.
 * A row is greyed with the reason when the GPU cannot be chosen; an offline machine shows no free memory.
 */
function GpuStep({ rowValue, name, devices, offline, locked, needs, pinnedDeviceId, onChoose }: { rowValue: string; name: string; devices: Device[]; offline: boolean; locked: boolean; needs: string | null; pinnedDeviceId: string | null; onChoose: (value: string) => void }) {
  const single = devices.length === 1;
  const value = single ? rowValue : pinnedDeviceId ?? ANY_GPU;
  const choose = (inner: string) => onChoose(single ? rowValue : inner === ANY_GPU ? rowValue : `${rowValue}:${inner}`);
  return (
    <RadioGroup.Root className="compute-gpu-step" value={value} onValueChange={choose} aria-label={`GPU on ${name}`}>
      <div className="compute-gpu-step-label">GPU on {name}</div>
      {single ? null : <Row value={ANY_GPU} selected={value === ANY_GPU} disabled={locked} title="Any GPU" detail="the one with the most free memory" />}
      {devices.map((d) => {
        const unavailable = offline ? d.reason === 'disabled' || d.reason === 'too_small' : !d.available;
        const detail = unavailable ? deviceReasonText(d, needs) : offline ? `${Math.round(d.vramMb / 1024)} GB` : memoryLine(d);
        // A one-GPU machine's row carries the machine's own value, so a pin is never saved for it.
        const itemValue = single ? rowValue : d.deviceId;
        return <Row key={d.deviceId} value={itemValue} selected={value === itemValue} disabled={locked || unavailable} title={shortDeviceName(d.name)} detail={detail} reason={unavailable ? d.reason ?? 'unavailable' : undefined} />;
      })}
    </RadioGroup.Root>
  );
}