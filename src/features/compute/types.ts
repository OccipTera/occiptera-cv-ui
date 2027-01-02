import { z } from 'zod';

/**
 * The local-compute responses, in the shape `GET /compute/…` sends them (the contract in
 * `contracts/openapi.v1.json`). Kinds, labels and reasons come from the server: nothing here
 * knows a specific workload, so a new offloadable kind needs no change in this file.
 */

export const machineGpuSchema = z.object({
  name: z.string(),
  vramMb: z.number(),
  freeVramMb: z.number().nullish().catch(null),
  disabled: z.boolean().optional().catch(false),
  /** The GPU's own id, when the API sends one (it lets a run be shown on the GPU it runs on). */
  deviceId: z.string().nullish().catch(null),
});

export const machineCurrentRunSchema = z.object({
  jobId: z.string(),
  kind: z.string(),
  /** The run's id, to find its name and percent in `/me/activity`. */
  runId: z.string().nullish().catch(null),
  /** The GPU the run asked for, when it asked for one. */
  deviceId: z.string().nullish().catch(null),
});

export const machineSchema = z.object({
  machineId: z.string(),
  name: z.string(),
  os: z.string(),
  connectorVersion: z.string(),
  online: z.boolean(),
  status: z.string(),
  lastSeenAt: z.string().nullish().catch(null),
  gpus: z.array(machineGpuSchema).catch([]),
  currentRun: machineCurrentRunSchema.nullish().catch(null),
  allowedKinds: z.array(z.string()).nullish().catch(undefined),
});

export type Machine = z.infer<typeof machineSchema>;

export const machineListSchema = z.object({
  items: z.array(machineSchema).catch([]),
});

/** One GPU of a machine target, as the picker shows it. Every field but the id is tolerant: a missing or malformed one falls back to a neutral value. */
export const deviceSchema = z.object({
  deviceId: z.string(),
  name: z.string().catch(''),
  vramMb: z.number().catch(0),
  freeVramMb: z.number().nullish().catch(null),
  available: z.boolean().catch(true),
  reason: z.string().nullish().catch(null),
});

export type Device = z.infer<typeof deviceSchema>;

/** One place a workload may run, as `GET /compute/targets?kind=…` sends it. */
export const targetSchema = z.object({
  type: z.string(),
  machineId: z.string().nullish().catch(null),
  name: z.string().nullish().catch(null),
  available: z.boolean().catch(true),
  reason: z.string().nullish().catch(null),
  devices: z.array(deviceSchema).catch([]),
});

export type Target = z.infer<typeof targetSchema>;

export const targetsSchema = z.object({
  default: z.string(),
  defaultDeviceId: z.string().nullish().catch(null),
  targets: z.array(targetSchema).catch([]),
});

export type Targets = z.infer<typeof targetsSchema>;

/** An offloadable workload, as `GET /compute/workloads` sends it. */
export const workloadSchema = z.object({
  kind: z.string(),
  name: z.string(),
  needs: z.string(),
});

export type Workload = z.infer<typeof workloadSchema>;

/** Where a run runs, as the run views carry it (cloud runs send none). */
export const placementSchema = z.object({
  type: z.string(),
  machineId: z.string().nullish().catch(null),
  machineName: z.string().nullish().catch(null),
  deviceId: z.string().nullish().catch(null),
  deviceName: z.string().nullish().catch(null),
  requested: z.string().catch('any'),
});

export type Placement = z.infer<typeof placementSchema>;

/** Why a queued machine run is waiting (only while it is QUEUED). */
export const waitingSchema = z.object({
  reason: z.string(),
  since: z.string().nullish().catch(null),
});

export type Waiting = z.infer<typeof waitingSchema>;

/** What a start route accepts: the cloud, or one machine (no id = any linked machine; a device id pins one GPU). */
export type ComputeTarget = { type: 'cloud' } | { type: 'machine'; machineId?: string; deviceId?: string };

/**
 * The value of a picker: `cloud`, `machine:<machineId>` (a bare `machine` is "any linked machine"),
 * or `machine:<machineId>:<deviceId>` to pin one GPU. The device id is opaque and may itself
 * contain `:`, so the value splits at the FIRST `:` after `machine:`.
 */
export const targetValue = (target: ComputeTarget): string => {
  if (target.type === 'cloud') return 'cloud';
  if (!target.machineId) return 'machine';
  return target.deviceId ? `machine:${target.machineId}:${target.deviceId}` : `machine:${target.machineId}`;
};

export const parseTargetValue = (value: string): ComputeTarget => {
  if (value === 'cloud') return { type: 'cloud' };
  if (!value.startsWith('machine:')) return { type: 'machine' };
  const rest = value.slice('machine:'.length);
  const sep = rest.indexOf(':');
  if (sep === -1) return { type: 'machine', ...(rest ? { machineId: rest } : {}) };
  const machineId = rest.slice(0, sep);
  const deviceId = rest.slice(sep + 1);
  return { type: 'machine', ...(machineId ? { machineId } : {}), ...(deviceId ? { deviceId } : {}) };
};

/**
 * The picker value that is shown and sent: the remembered one while it is still a valid choice,
 * else a valid fallback. A remembered machine that is merely unavailable (offline, paused, …)
 * stays selected — the cloud costs money; only a machine that is gone or not allowed for this
 * workload falls back. The fallback is only shown and sent; it is never saved by itself.
 */
export function shownTargetFor(targets: Targets | undefined, remembered: string): string {
  // The list could not be loaded: keep the remembered value as it is.
  if (!targets) return remembered;
  const machines = targets.targets.filter((t) => t.type === 'machine');
  // No machines at all: the cloud is the only place.
  if (machines.length === 0) return 'cloud';
  if (remembered === 'cloud') return 'cloud';
  // "Allowed" for this workload: not the machine the server says is not set to run it.
  const allowed = machines.filter((t) => t.reason !== 'workload_not_allowed');
  if (remembered.startsWith('machine:')) {
    const parsed = parseTargetValue(remembered);
    const machineId = parsed.type === 'machine' ? parsed.machineId : undefined;
    const deviceId = parsed.type === 'machine' ? parsed.deviceId : undefined;
    const machine = machines.find((t) => t.machineId === machineId);
    // The remembered machine is still a valid choice, even when it is unavailable for any
    // other reason: keep it rather than send the run to the cloud.
    if (machine && machine.reason !== 'workload_not_allowed') {
      if (!deviceId) return remembered;
      const devices = machine.devices;
      // A machine with exactly one GPU never carries a pin.
      if (devices.length === 1) return `machine:${machineId}`;
      // The machine reports no devices: the pin is unknown, keep it. A device that is merely
      // unavailable (busy, disabled, too small) stays too; only a device the machine no longer
      // lists at all drops the pin.
      if (devices.length === 0) return remembered;
      return devices.some((d) => d.deviceId === deviceId) ? remembered : `machine:${machineId}`;
    }
    // It is gone or not allowed for this workload: fall back to what is allowed.
    if (allowed.length >= 2) return 'machine';
    if (allowed.length === 1) return `machine:${allowed[0]!.machineId}`;
    return 'cloud';
  }
  // A bare `machine` means "any linked machine": keep it while one is allowed.
  if (remembered === 'machine') return allowed.length > 0 ? 'machine' : 'cloud';
  // Anything else is not a value the picker knows.
  return 'cloud';
}

/** The GPU line of a machine, in words: "RTX 3090 · 24 GB (21 GB free)". */
export function gpuLine(machine: Machine): string {
  const gpus = machine.gpus;
  if (gpus.length === 0) return 'No GPU reported';
  const parts = gpus.map((gpu) => {
    const total = `${Math.round(gpu.vramMb / 1024)} GB`;
    const free = gpu.freeVramMb != null ? ` (${Math.round(gpu.freeVramMb / 1024)} GB free)` : '';
    return `${gpu.name} · ${total}${free}`;
  });
  return parts.join(', ');
}

/** One GPU of a machine, ready to show: its short name and its memory. */
export interface GpuEntry {
  /** As the machine reports it: "NVIDIA GeForce RTX 3090". */
  fullName: string;
  /** Without the vendor prefix: "RTX 3090". */
  name: string;
  total: string;
  free: string | null;
  /** "24 GB · 21 GB free" (the free part only when the machine reports it). */
  memory: string;
  /** "RTX 3090 · 21 GB free": the one-line form for a list row. */
  summary: string;
  /** True when the machine's connector has this GPU turned off. */
  disabled: boolean;
}

/** One entry per GPU the machine reports, in the order it reports them. Empty when there is none. */
export function gpuEntries(machine: Machine | undefined): GpuEntry[] {
  return (machine?.gpus ?? []).map((gpu) => {
    const name = gpu.name.replace(/^(NVIDIA\s+)?GeForce\s+/i, '');
    const total = `${Math.round(gpu.vramMb / 1024)} GB`;
    const free = gpu.freeVramMb != null ? `${Math.round(gpu.freeVramMb / 1024)} GB free` : null;
    return { fullName: gpu.name, name, total, free, memory: free ? `${total} · ${free}` : total, summary: `${name} · ${free ?? total}`, disabled: gpu.disabled === true };
  });
}

/** The operating system, in words. */
export function osLine(machine: Machine): string {
  const os = machine.os.toLowerCase();
  return os === 'windows' ? 'Windows' : os === 'linux' ? 'Linux' : machine.os;
}

/** The reason a target is unavailable, in words, from the server's code. */
export function reasonLine(reason: string | null | undefined, machineName: string | null | undefined, needs: string | null | undefined, mostFreeMb?: number | null): string {
  const name = machineName ?? 'your machine';
  switch (reason) {
    case 'offline':
      return `${name} is offline`;
    case 'paused':
      return `Work is paused on ${name}`;
    case 'not_enough_vram':
      return `Not enough free GPU memory on ${name}${needs ? ` (needs ${needs})` : ''}${mostFreeMb != null ? `, most free is ${(mostFreeMb / 1024).toFixed(1)} GB` : ''}`;
    case 'update_required':
      return `Update the connector on ${name}`;
    case 'gpus_disabled':
      return `The GPUs on ${name} are turned off in its connector`;
    case 'workload_not_allowed':
      return `${name} is not set to run this`;
    default:
      return reason ?? `${name} is not available`;
  }
}

/** The most free memory on any one GPU of the machine (the number a run needs to fit in), or null when not reported. A GPU the connector has turned off is ignored. */
export function mostFreeVramMb(machine: Machine | undefined): number | null {
  const free = (machine?.gpus ?? [])
    .filter((gpu) => !gpu.disabled)
    .map((gpu) => gpu.freeVramMb)
    .filter((mb): mb is number => mb != null);
  return free.length > 0 ? Math.max(...free) : null;
}
