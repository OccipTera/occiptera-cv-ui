import * as RadioGroup from '@radix-ui/react-radio-group';
import { useQuery } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import { useApi } from '@/app/services.tsx';
import { RadioCards } from '@/shared/ui/RadioCards.tsx';
import { machinesOptions, targetsOptions, useSaveTarget, workloadsOptions } from './queries.ts';
import { reasonLine, targetValue, type Machine } from './types.ts';
import './ComputeTargetPicker.css';

interface Props {
  /** The workload kind the picker is for (the targets are fetched for it). */
  kind: string;
  /** The current choice, as the picker's values spell it (`cloud`, `machine`, `machine:<id>`). */
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}

/** The card value that stands for every machine; the rows below it carry the actual choice. */
const LINKED = 'linked';

/** "RTX 3090 · 21 GB free" for a machine row, from what the machine reports. */
function gpuSummary(machine: Machine | undefined): string | undefined {
  const gpu = machine?.gpus[0];
  if (!gpu) return undefined;
  const name = gpu.name.replace(/^(NVIDIA\s+)?GeForce\s+/i, '');
  return gpu.freeVramMb != null ? `${name} · ${Math.round(gpu.freeVramMb / 1024)} GB free` : `${name} · ${Math.round(gpu.vramMb / 1024)} GB`;
}

/**
 * "Where to run": the cloud, or Linked Resources. Choosing Linked Resources opens the list of
 * machines: "Any of my machines" (the first free one) when there is more than one, then one row
 * per machine with its GPU and free memory, or in grey the reason it cannot be chosen.
 * It knows no kind: every label, need and reason comes from `GET /compute/targets?kind=…`, so a
 * new workload's page uses it and writes no compute code. The choice is remembered per kind on the server.
 */
export function ComputeTargetPicker({ kind, value, onChange, disabled = false }: Props) {
  const api = useApi();
  const targets = useQuery(targetsOptions(api, kind));
  const workloads = useQuery(workloadsOptions(api));
  const paired = useQuery(machinesOptions(api));
  const save = useSaveTarget(kind);

  const data = targets.data;
  const machines = (data?.targets ?? []).filter((t) => t.type === 'machine');
  // No machines at all: the picker is hidden entirely (the page offers the "Run on your own GPU" link).
  if (!targets.isLoading && machines.length === 0) return null;

  const choose = (next: string) => {
    onChange(next);
    save.mutate(next);
  };

  const needs = workloads.data?.find((w) => w.kind === kind)?.needs ?? null;
  const cloud = (data?.targets ?? []).find((t) => t.type === 'cloud');
  const available = machines.filter((m) => m.available);
  const several = machines.length > 1;
  const onMachine = value !== 'cloud';
  const details = new Map((paired.data?.items ?? []).map((m) => [m.machineId, m]));

  // Choosing the card picks the sensible machine: "any" when there are several, else the one that is free.
  const chooseCard = (next: string) => {
    if (next === 'cloud') return choose('cloud');
    if (several && available.length > 0) return choose('machine');
    const first = available[0];
    if (first) choose(targetValue({ type: 'machine', machineId: first.machineId ?? undefined }));
  };

  // When no machine can take the run the card says why (the reasons are the server's).
  const noneFree = machines.length > 0 && available.length === 0;
  const linkedWhy = noneFree ? (several ? 'None of your machines can run this right now' : reasonLine(machines[0]?.reason, machines[0]?.name, needs)) : undefined;

  const cards = [
    { value: 'cloud', title: 'Cloud GPU', disabled: disabled || (cloud ? !cloud.available : false) },
    { value: LINKED, title: 'Linked Resources', ...(linkedWhy ? { description: linkedWhy } : {}), disabled: disabled || noneFree },
  ];

  const chosenMachine = value.startsWith('machine:') ? machines.find((m) => m.machineId === value.slice('machine:'.length)) : null;
  const hint =
    value === 'cloud'
      ? 'Counts towards your cloud runs. Remembered for next time.'
      : chosenMachine && !chosenMachine.available
        ? reasonLine(chosenMachine.reason, chosenMachine.name, needs)
        : 'Your machine is free to use. Results appear here as usual. Remembered for next time.';

  return (
    <div className="compute-picker">
      <div className="compute-picker-places">
        <RadioCards label="Where to run" value={onMachine ? LINKED : 'cloud'} onChange={chooseCard} cards={cards} />
      </div>
      {onMachine ? (
        <RadioGroup.Root className="compute-picker-list" value={value} onValueChange={choose} aria-label="Linked Resources">
          {several || value === 'machine' ? (
            <Row value="machine" selected={value === 'machine'} disabled={disabled || available.length === 0} title="Any of my machines" detail="first free one" />
          ) : null}
          {machines.map((m) => {
            const rowValue = targetValue({ type: 'machine', machineId: m.machineId ?? undefined });
            const name = m.name ?? m.machineId ?? 'machine';
            const detail = m.available ? gpuSummary(details.get(m.machineId ?? '')) : reasonLine(m.reason, m.name, needs);
            return <Row key={rowValue} value={rowValue} selected={value === rowValue} disabled={disabled || !m.available} title={name} detail={detail} />;
          })}
        </RadioGroup.Root>
      ) : null}
      <p className="compute-picker-hint" role="status">
        {hint}
      </p>
    </div>
  );
}

/** One row of the machine list: a check when chosen, the name, and a grey line (the GPU, or why it cannot be chosen). */
function Row({ value, selected, disabled, title, detail }: { value: string; selected: boolean; disabled: boolean; title: string; detail?: string | undefined }) {
  return (
    <RadioGroup.Item value={value} disabled={disabled} className="compute-picker-row" data-selected={selected || undefined}>
      <span className="compute-picker-check" aria-hidden="true">
        {selected ? <Check /> : null}
      </span>
      <span className="compute-picker-row-title">{title}</span>
      {detail ? <span className="compute-picker-row-detail">{detail}</span> : null}
    </RadioGroup.Item>
  );
}
