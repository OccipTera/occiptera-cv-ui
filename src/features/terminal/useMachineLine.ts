import { useQuery } from '@tanstack/react-query';
import { useApi } from '@/app/services.tsx';
import { machinesOptions } from '@/features/compute/queries.ts';
import { placementSchema, type Machine } from '@/features/compute/types.ts';
import { useJobRuns } from '@/features/runs/jobRuns.ts';

/** The machine that is running work of the job right now, from the machine list's `currentRun`. */
export function machineRunningJob(machines: Machine[] | undefined, jobId: string): Machine | null {
  return (machines ?? []).find((m) => m.currentRun?.jobId === jobId) ?? null;
}

/**
 * The line's text. The GPU is the one the run was placed on (`deviceName`); without a pinned
 * device it is named only when the machine has exactly one, because naming the first of several
 * would be a guess.
 */
export function machineLineText(machine: Machine, deviceName: string | null | undefined): string {
  const gpu = deviceName ?? (machine.gpus.length === 1 ? machine.gpus[0]?.name : null);
  return `Running on ${machine.name}${gpu ? ` (${gpu})` : ''}`;
}

/**
 * The one-line "Running on Desk PC (RTX 3090)" the terminal shows above a machine run's
 * output. The machine is found from the machine list (`currentRun`), re-read on the machines'
 * own timer. Neither the machine list nor the run list names the GPU, so it is read from the
 * running run's own view (its placement).
 */
export function useMachineLine(jobId: string): string | null {
  const api = useApi();
  const machines = useQuery(machinesOptions(api));
  const machine = machineRunningJob(machines.data?.items, jobId);
  // The machine list names the work kind ("training.run"); the run list names the run kind ("training").
  const kind = (machine?.currentRun?.kind ?? '').replace(/\.run$/, '');
  const run = useJobRuns(jobId).activeOf(kind);
  const placed = useQuery({
    queryKey: ['machine-line-placement', jobId, run?.runId ?? ''],
    enabled: Boolean(machine && run && (kind === 'tracking' || kind === 'training')),
    queryFn: async ({ signal }) => {
      if (!run) return null;
      const { data } =
        kind === 'tracking'
          ? await api.GET('/api/v1/jobs/{job_id}/tracking-runs/{run_id}', { params: { path: { job_id: jobId, run_id: run.runId } }, signal })
          : await api.GET('/api/v1/training-runs/{run_id}', { params: { path: { run_id: run.runId } }, signal });
      const parsed = placementSchema.safeParse((data as { placement?: unknown } | undefined)?.placement);
      return parsed.success ? (parsed.data.deviceName ?? null) : null;
    },
  });
  if (!machine) return null;
  return machineLineText(machine, placed.data);
}
