import { describe, expect, it } from 'vitest';
import { savedTargetFor, startTargetFor } from './queries.ts';
import { gpuLine, osLine, parseTargetValue, reasonLine, targetValue, type Machine, type Targets } from './types.ts';

const machine = (over: Partial<Machine> = {}): Machine => ({
  machineId: 'AG01',
  name: 'Desk PC',
  os: 'windows',
  connectorVersion: '0.1.0',
  online: true,
  status: 'idle',
  lastSeenAt: null,
  gpus: [],
  currentRun: null,
  ...over,
});

describe('the picker values', () => {
  it('spells the cloud and the machines as the server reads them', () => {
    expect(targetValue({ type: 'cloud' })).toBe('cloud');
    expect(targetValue({ type: 'machine' })).toBe('machine');
    expect(targetValue({ type: 'machine', machineId: 'AG01' })).toBe('machine:AG01');
  });

  it('reads the values back', () => {
    expect(parseTargetValue('cloud')).toEqual({ type: 'cloud' });
    expect(parseTargetValue('machine')).toEqual({ type: 'machine' });
    expect(parseTargetValue('machine:AG01')).toEqual({ type: 'machine', machineId: 'AG01' });
  });
});

describe('the machine lines, in words', () => {
  it('names the GPUs with their memory, and the free part when the machine reports it', () => {
    expect(gpuLine(machine())).toBe('No GPU reported');
    expect(gpuLine(machine({ gpus: [{ name: 'RTX 3090', vramMb: 24576, freeVramMb: 21000 }] }))).toBe('RTX 3090 · 24 GB (21 GB free)');
    expect(gpuLine(machine({ gpus: [{ name: 'RTX 3090', vramMb: 24576, freeVramMb: null }] }))).toBe('RTX 3090 · 24 GB');
  });

  it('capitalises the operating system', () => {
    expect(osLine(machine({ os: 'windows' }))).toBe('Windows');
    expect(osLine(machine({ os: 'linux' }))).toBe('Linux');
    expect(osLine(machine({ os: 'macos' }))).toBe('macos');
  });

  it('turns the server reason codes into a line', () => {
    expect(reasonLine('offline', 'Desk PC', null)).toBe('Desk PC is offline');
    expect(reasonLine('paused', 'Desk PC', null)).toBe('Work is paused on Desk PC');
    expect(reasonLine('not_enough_vram', 'Desk PC', '8 GB')).toBe('Not enough free GPU memory on Desk PC (needs 8 GB)');
    expect(reasonLine('update_required', 'Desk PC', null)).toBe('Update the connector on Desk PC');
    expect(reasonLine('workload_not_allowed', 'Desk PC', null)).toBe('Desk PC is not set to run this');
    expect(reasonLine(null, 'Desk PC', null)).toBe('Desk PC is not available');
  });
});

describe('the target a start route sends', () => {
  const targets: Targets = {
    default: 'cloud',
    targets: [
      { type: 'cloud', available: true },
      { type: 'machine', machineId: 'AG01', name: 'Desk PC', available: true },
    ],
  };

  it('uses the saved choice, else the server default, else the cloud', () => {
    expect(startTargetFor(targets, 'machine:AG01')).toEqual({ type: 'machine', machineId: 'AG01' });
    expect(startTargetFor(targets, null)).toEqual({ type: 'cloud' });
    expect(startTargetFor(undefined, null)).toEqual({ type: 'cloud' });
  });

  it('sends any linked machine when the saved one is gone', () => {
    expect(startTargetFor(targets, 'machine:GONE')).toEqual({ type: 'machine' });
    expect(startTargetFor(undefined, 'machine:AG01')).toEqual({ type: 'machine', machineId: 'AG01' });
  });
});

describe('the saved choice per kind', () => {
  it('reads computeTargets from the preferences', () => {
    expect(savedTargetFor({ computeTargets: { 'tracking.run': 'machine:AG01' } }, 'tracking.run')).toBe('machine:AG01');
    expect(savedTargetFor({ computeTargets: { 'tracking.run': '' } }, 'tracking.run')).toBeNull();
    expect(savedTargetFor({}, 'tracking.run')).toBeNull();
    expect(savedTargetFor(null, 'tracking.run')).toBeNull();
  });
});
