import { useQuery } from '@tanstack/react-query';
import { useApi } from '@/app/services.tsx';
import { machinesOptions } from '@/features/compute/queries.ts';
import type { Machine } from '@/features/compute/types.ts';

/** The machine that is running work of the job right now, from the machine list's `currentRun`. */
export function machineRunningJob(machines: Machine[] | undefined, jobId: string): Machine | null {
  return (machines ?? []).find((m) => m.currentRun?.jobId === jobId) ?? null;
}

/**
 * The one-line "Running on Desk PC (RTX 3090)" the terminal shows above a machine run's
 * output. The job's run list does not carry the placement, so the machine is found from the
 * machine list (`currentRun`), re-read on the machines' own timer.
 */
export function useMachineLine(jobId: string): string | null {
  const api = useApi();
  const machines = useQuery(machinesOptions(api));
  const machine = machineRunningJob(machines.data?.items, jobId);
  if (!machine) return null;
  const gpu = machine.gpus[0];
  return `Running on ${machine.name}${gpu ? ` (${gpu.name})` : ''}`;
}
