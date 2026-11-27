import { useQuery } from '@tanstack/react-query';
import { useApi } from '@/app/services.tsx';
import { RadioCards } from '@/shared/ui/RadioCards.tsx';
import { targetsOptions, useSaveTarget, workloadsOptions } from './queries.ts';
import { reasonLine, targetValue } from './types.ts';
import './ComputeTargetPicker.css';

interface Props {
  /** The workload kind the picker is for (the targets are fetched for it). */
  kind: string;
  /** The current choice, as the picker's values spell it (`cloud`, `machine`, `machine:<id>`). */
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}

/**
 * "Where to run": the cloud, or one of the user's machines. It knows no kind: every label,
 * need and reason comes from `GET /compute/targets?kind=…`, so a new workload's page uses it
 * and writes no compute code. The choice is remembered per kind on the server.
 */
export function ComputeTargetPicker({ kind, value, onChange, disabled = false }: Props) {
  const api = useApi();
  const targets = useQuery(targetsOptions(api, kind));
  const workloads = useQuery(workloadsOptions(api));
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
  const anyAvailable = machines.some((m) => m.available);
  const single = machines.length === 1 ? machines[0]! : null;

  // One card per place: the cloud first, then the machines (unavailable ones stay, disabled, with the reason in words).
  const cards = [
    {
      value: 'cloud',
      title: 'Cloud GPU',
      description: 'Uses your cloud GPU time',
      disabled: disabled || (cloud ? !cloud.available : false),
    },
    ...(single
      ? [
          {
            value: targetValue({ type: 'machine', machineId: single.machineId ?? undefined }),
            title: `My machine: ${single.name ?? 'machine'}`,
            description: single.available ? undefined : reasonLine(single.reason, single.name, needs),
            disabled: disabled || !single.available,
          },
        ]
      : [
          {
            value: 'machine',
            title: 'Any of my machines',
            description: anyAvailable ? 'first free one' : reasonLine(machines[0]?.reason, machines[0]?.name, needs),
            disabled: disabled || !anyAvailable,
          },
          ...machines.map((m) => ({
            value: targetValue({ type: 'machine', machineId: m.machineId ?? undefined }),
            title: m.name ?? m.machineId ?? 'machine',
            description: m.available ? undefined : reasonLine(m.reason, m.name, needs),
            disabled: disabled || !m.available,
          })),
        ]),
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
      <RadioCards label="Where to run" value={value} onChange={choose} cards={cards} />
      <p className="compute-picker-hint" role="status">
        {hint}
      </p>
    </div>
  );
}

