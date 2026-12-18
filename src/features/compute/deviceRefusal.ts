import { isApiError } from '@/shared/api/problem.ts';
import { parseTargetValue, type Targets } from './types.ts';

/** The codes the server sends when it refuses a start because of the GPU the choice pins. */
export const DEVICE_REFUSAL_CODES: readonly string[] = ['compute.device_busy', 'compute.device_disabled', 'compute.device_too_small', 'compute.device_not_found'];

/** The GPU's name without the vendor prefix, the rule `gpuEntries` uses for a machine's GPUs. */
function shortDeviceName(name: string): string {
  return name.replace(/^(NVIDIA\s+)?GeForce\s+/i, '');
}

/**
 * The line to show under the where-to-run picker when the server refuses a start because of the
 * GPU: null for anything else, so the app-wide toast stays the only message. The GPU and machine
 * names come from the chosen value: the machine the targets list shows for it, the GPU it pins.
 */
export function deviceRefusalLine(error: unknown, targets: Targets | undefined, value: string): string | null {
  if (!isApiError(error) || !DEVICE_REFUSAL_CODES.includes(error.code)) return null;
  const parsed = parseTargetValue(value);
  const machineId = parsed.type === 'machine' ? parsed.machineId : undefined;
  const deviceId = parsed.type === 'machine' ? parsed.deviceId : undefined;
  const machine = targets?.targets.find((t) => t.machineId === machineId);
  const machineName = machine?.name ?? 'your machine';
  const device = machine?.devices.find((d) => d.deviceId === deviceId);
  const gpuName = device ? shortDeviceName(device.name) : 'The GPU';
  switch (error.code) {
    case 'compute.device_busy':
      return `${gpuName} on ${machineName} is busy right now. Choose another GPU, or Any GPU.`;
    case 'compute.device_disabled':
      return `${gpuName} on ${machineName} is turned off in the connector. Choose another GPU, or Any GPU.`;
    case 'compute.device_too_small':
      return `${gpuName} on ${machineName} is too small for this. Choose another GPU, or Any GPU.`;
    default:
      // compute.device_not_found
      return `${gpuName} on ${machineName} is no longer there. Choose another GPU, or Any GPU.`;
  }
}