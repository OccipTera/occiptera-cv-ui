import { describe, expect, it } from 'vitest';
import type { Targets } from '@/features/compute/types.ts';
import { firstPlaceFor } from './runFirst.ts';

const targets = (machines: Array<{ machineId: string; available: boolean }>): Targets => ({
  default: 'cloud',
  defaultDeviceId: null,
  targets: [
    { type: 'cloud', available: true, devices: [] },
    ...machines.map((m) => ({ type: 'machine', machineId: m.machineId, name: m.machineId, available: m.available, reason: null, devices: [] })),
  ] as Targets['targets'],
});

describe('where to run first', () => {
  it('leaves the choice to the page for the last place used, or when nothing is saved', () => {
    expect(firstPlaceFor('last', targets([{ machineId: 'm1', available: true }]))).toBeNull();
    expect(firstPlaceFor(undefined, targets([]))).toBeNull();
  });

  it('starts at the cloud for Cloud GPU, even before the places are known', () => {
    expect(firstPlaceFor('cloud', undefined)).toBe('cloud');
  });

  it('starts at the first linked machine that can take the work now for Linked Resources', () => {
    expect(firstPlaceFor('machine', targets([{ machineId: 'm1', available: false }, { machineId: 'm2', available: true }]))).toBe('machine:m2');
  });

  it('leaves the choice to the page when no linked machine can take the work', () => {
    expect(firstPlaceFor('machine', targets([{ machineId: 'm1', available: false }]))).toBeNull();
    expect(firstPlaceFor('machine', targets([]))).toBeNull();
    expect(firstPlaceFor('machine', undefined)).toBeNull();
  });
});
