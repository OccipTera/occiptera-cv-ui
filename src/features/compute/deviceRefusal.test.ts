import { describe, expect, it } from 'vitest';
import { ApiError } from '@/shared/api/problem.ts';
import { DEVICE_REFUSAL_CODES, deviceRefusalLine } from './deviceRefusal.ts';
import { targetsSchema, type Targets } from './types.ts';

/** The targets the tests read the names from: one machine with two GPUs. */
const targets: Targets = targetsSchema.parse({
  default: 'cloud',
  targets: [
    { type: 'cloud', available: true },
    {
      type: 'machine',
      machineId: 'AG01',
      name: 'DESK-PC',
      available: true,
      devices: [
        { deviceId: 'GPU-0', name: 'NVIDIA GeForce RTX 3090', vramMb: 24576, freeVramMb: 21000, available: true },
        { deviceId: 'GPU-1', name: 'NVIDIA GeForce RTX 3060', vramMb: 12288, freeVramMb: 12288, available: true },
      ],
    },
  ],
});

const refusal = (code: string) => new ApiError({ status: 409, code, title: 'Conflict', detail: 'refused' });

describe('the device refusal line', () => {
  it('names the pinned GPU and the machine for each refusal code', () => {
    expect(deviceRefusalLine(refusal('compute.device_busy'), targets, 'machine:AG01:GPU-0')).toBe('RTX 3090 on DESK-PC is busy right now. Choose another GPU, or Any GPU.');
    expect(deviceRefusalLine(refusal('compute.device_disabled'), targets, 'machine:AG01:GPU-0')).toBe('RTX 3090 on DESK-PC is turned off in the connector. Choose another GPU, or Any GPU.');
    expect(deviceRefusalLine(refusal('compute.device_too_small'), targets, 'machine:AG01:GPU-1')).toBe('RTX 3060 on DESK-PC is too small for this. Choose another GPU, or Any GPU.');
    expect(deviceRefusalLine(refusal('compute.device_not_found'), targets, 'machine:AG01:GPU-0')).toBe('RTX 3090 on DESK-PC is no longer there. Choose another GPU, or Any GPU.');
  });

  it('says nothing for an error that is not a device refusal', () => {
    expect(deviceRefusalLine(new ApiError({ status: 409, code: 'run.already_running' }), targets, 'machine:AG01:GPU-0')).toBeNull();
    expect(deviceRefusalLine(new Error('boom'), targets, 'machine:AG01:GPU-0')).toBeNull();
    expect(deviceRefusalLine(null, targets, 'machine:AG01:GPU-0')).toBeNull();
  });

  it('falls back to "The GPU" and "your machine" when the choice names neither', () => {
    // The pinned device is no longer listed: the sentence still reads, with the fallback name.
    expect(deviceRefusalLine(refusal('compute.device_not_found'), targets, 'machine:AG01:GPU-9')).toBe('The GPU on DESK-PC is no longer there. Choose another GPU, or Any GPU.');
    // A bare machine (no id) and the cloud name nothing they can name.
    expect(deviceRefusalLine(refusal('compute.device_busy'), targets, 'machine')).toBe('The GPU on your machine is busy right now. Choose another GPU, or Any GPU.');
    expect(deviceRefusalLine(refusal('compute.device_busy'), targets, 'cloud')).toBe('The GPU on your machine is busy right now. Choose another GPU, or Any GPU.');
    // The list has not loaded: the fallbacks carry the sentence.
    expect(deviceRefusalLine(refusal('compute.device_busy'), undefined, 'machine:AG01:GPU-0')).toBe('The GPU on your machine is busy right now. Choose another GPU, or Any GPU.');
  });

  it('covers exactly the four codes the server sends for a refused GPU', () => {
    expect(DEVICE_REFUSAL_CODES).toEqual(['compute.device_busy', 'compute.device_disabled', 'compute.device_too_small', 'compute.device_not_found']);
  });
});