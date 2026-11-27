import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useApi } from '@/app/services.tsx';
import type { Api } from '@/shared/api/client.ts';
import { machineListSchema, targetsSchema, workloadSchema, type ComputeTarget, type Machine, type Targets } from './types.ts';

/** Machines are not on the SSE stream in the MVP: the pages that show them re-read on a timer. */
export const machinesRefreshMs = 15_000;

export const computeKeys = {
  machines: ['compute', 'machines'] as const,
  targets: (kind: string) => ['compute', 'targets', kind] as const,
  workloads: ['compute', 'workloads'] as const,
};

/** The paired machines, re-read every 15 s while a page that shows them is open. */
export function machinesOptions(api: Api) {
  return queryOptions({
    queryKey: computeKeys.machines,
    refetchInterval: machinesRefreshMs,
    queryFn: async ({ signal }) => {
      const { data } = await api.GET('/api/v1/compute/machines', { signal });
      return machineListSchema.parse(data ?? { items: [] });
    },
  });
}

/** Where a workload may run, per kind: the labels, the availability and the reasons all come from the server. */
export function targetsOptions(api: Api, kind: string) {
  return queryOptions({
    queryKey: computeKeys.targets(kind),
    refetchInterval: machinesRefreshMs,
    queryFn: async ({ signal }) => {
      const { data } = await api.GET('/api/v1/compute/targets', { params: { query: { kind } }, signal });
      return targetsSchema.parse(data ?? { default: 'cloud', targets: [] });
    },
  });
}

/** The offloadable workloads the server offers, with what each needs in words. */
export function workloadsOptions(api: Api) {
  return queryOptions({
    queryKey: computeKeys.workloads,
    staleTime: 5 * 60_000,
    queryFn: async ({ signal }) => {
      const { data } = await api.GET('/api/v1/compute/workloads', { signal });
      const items = Array.isArray(data) ? data : [];
      return items.flatMap((item) => {
        const parsed = workloadSchema.safeParse(item);
        return parsed.success ? [parsed.data] : [];
      });
    },
  });
}

/** A one-time pairing code for a new machine. */
export function useCreatePairingCode() {
  const api = useApi();
  return useMutation({
    mutationFn: async () => (await api.POST('/api/v1/compute/pairing-codes')).data!,
  });
}

/** Rename a machine and/or choose which workloads it may run. */
export function useUpdateMachine() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ machineId, patch }: { machineId: string; patch: { name?: string; allowedKinds?: string[] } }) => {
      const { data } = await api.PATCH('/api/v1/compute/machines/{machine_id}', {
        params: { path: { machine_id: machineId } },
        body: patch,
      });
      return data as Machine;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: computeKeys.machines });
      // The targets of every kind may have changed with the machine's name or allowed kinds.
      void queryClient.invalidateQueries({ queryKey: ['compute', 'targets'] });
    },
  });
}

/** Remove a machine (revoke its connector). */
export function useRemoveMachine() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (machineId: string) => {
      await api.DELETE('/api/v1/compute/machines/{machine_id}', { params: { path: { machine_id: machineId } } });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: computeKeys.machines });
      void queryClient.invalidateQueries({ queryKey: ['compute', 'targets'] });
    },
  });
}

/** "Run in the cloud instead": move a waiting machine run to the cloud queue. */
export function useRetargetToCloud() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ jobId, runId }: { jobId: string; runId: string }) =>
      (await api.POST('/api/v1/jobs/{job_id}/runs/{run_id}/retarget', {
        params: { path: { job_id: jobId, run_id: runId } },
        body: { target: { type: 'cloud' } },
      })).data,
    onSuccess: (_data, { jobId }) => {
      void queryClient.invalidateQueries({ queryKey: ['runs', jobId] });
    },
  });
}

/** The saved choice per workload kind, from `GET /me/preferences` (`computeTargets`). */
export function savedTargetFor(preferences: unknown, kind: string): string | null {
  const map = (preferences as { computeTargets?: Record<string, string> } | null | undefined)?.computeTargets;
  const value = map?.[kind];
  return typeof value === 'string' && value !== '' ? value : null;
}

/**
 * The saved where-to-run choices (`computeTargets`), read from the same preferences the
 * settings panel keeps (a separate key: the settings' own schema does not carry the field).
 */
export function savedTargetsOptions(api: Api) {
  return queryOptions({
    queryKey: ['compute', 'saved-targets'],
    staleTime: 5 * 60_000,
    queryFn: async ({ signal }) => {
      const { data } = await api.GET('/api/v1/me/preferences', { signal });
      const map = (data as { computeTargets?: Record<string, string> } | null | undefined)?.computeTargets;
      return map && typeof map === 'object' ? map : {};
    },
  });
}

export function useSavedTargets(): Record<string, string> {
  const api = useApi();
  return useQuery(savedTargetsOptions(api)).data ?? {};
}

/** Remember the choice per workload kind (`PATCH /me/preferences { computeTargets }`). */
export function useSaveTarget(kind: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (value: string) => {
      const { data } = await api.PATCH('/api/v1/me/preferences', {
        body: { computeTargets: { [kind]: value } },
      });
      return data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['preferences'] });
      void queryClient.invalidateQueries({ queryKey: ['compute', 'saved-targets'] });
    },
  });
}

/** The target to send with a start route: the user's choice, else the server's default, else the cloud. */
export function startTargetFor(targets: Targets | undefined, saved: string | null): ComputeTarget {
  const value = saved ?? targets?.default ?? 'cloud';
  if (value === 'cloud') return { type: 'cloud' };
  const machineId = value.startsWith('machine:') ? value.slice('machine:'.length) : undefined;
  // The saved machine may have gone away since; then the server places it on any available one.
  if (machineId && targets && !targets.targets.some((t) => t.machineId === machineId)) return { type: 'machine' };
  return { type: 'machine', ...(machineId ? { machineId } : {}) };
}
