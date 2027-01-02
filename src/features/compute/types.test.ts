import { describe, expect, it } from 'vitest';
import { savedTargetFor } from './queries.ts';
import { gpuEntries, gpuLine, machineSchema, mostFreeVramMb, osLine, parseTargetValue, reasonLine, shownTargetFor, targetValue, targetsSchema, type Device, type Machine, type Targets } from './types.ts';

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

  it('round-trips a pinned GPU whose device id contains a colon', () => {
    const target = { type: 'machine' as const, machineId: 'AG01', deviceId: 'GPU:0' };
    expect(targetValue(target)).toBe('machine:AG01:GPU:0');
    expect(parseTargetValue('machine:AG01:GPU:0')).toEqual(target);
    // The machine id is everything before the first `:` after `machine:`; the device id keeps the rest.
    expect(parseTargetValue('machine:AG01:GPU:0:extra')).toEqual({ type: 'machine', machineId: 'AG01', deviceId: 'GPU:0:extra' });
  });
});

describe('the devices of a target', () => {
  it('reads the devices the server sends, and the remembered default device', () => {
    const parsed = targetsSchema.parse({
      default: 'cloud',
      defaultDeviceId: 'GPU-0',
      targets: [{ type: 'machine', machineId: 'AG01', devices: [{ deviceId: 'GPU-0', name: 'RTX 3090', vramMb: 24576, freeVramMb: 21000, available: true, reason: null }] }],
    });
    expect(parsed.defaultDeviceId).toBe('GPU-0');
    expect(parsed.targets[0]!.devices).toEqual([{ deviceId: 'GPU-0', name: 'RTX 3090', vramMb: 24576, freeVramMb: 21000, available: true, reason: null }]);
  });

  it('falls back to no devices when the list is absent, null or malformed', () => {
    const devicesOf = (devices: unknown) => targetsSchema.parse({ default: 'cloud', targets: [{ type: 'machine', machineId: 'AG01', devices }] }).targets[0]!.devices;
    expect(devicesOf(undefined)).toEqual([]);
    expect(devicesOf(null)).toEqual([]);
    expect(devicesOf('nonsense')).toEqual([]);
    // An entry without the id the picker keys on makes the whole list unusable.
    expect(devicesOf([{ name: 'RTX 3090' }])).toEqual([]);
  });

  it('tolerates a device entry that is missing fields', () => {
    const parsed = targetsSchema.parse({ default: 'cloud', targets: [{ type: 'machine', machineId: 'AG01', devices: [{ deviceId: 'GPU-0' }] }] });
    const [device] = parsed.targets[0]!.devices;
    expect(device!.deviceId).toBe('GPU-0');
    expect(device!.name).toBe('');
    expect(device!.vramMb).toBe(0);
    expect(device!.available).toBe(true);
    expect(device!.freeVramMb).toBeUndefined();
    expect(device!.reason).toBeUndefined();
  });

  it('tolerates a device entry whose fields are the wrong shape', () => {
    const parsed = targetsSchema.parse({ default: 'cloud', targets: [{ type: 'machine', machineId: 'AG01', devices: [{ deviceId: 'GPU-0', name: 42, vramMb: 'lots', freeVramMb: 'lots', available: 'yes', reason: 7 }] }] });
    expect(parsed.targets[0]!.devices).toEqual([{ deviceId: 'GPU-0', name: '', vramMb: 0, freeVramMb: null, available: true, reason: null }]);
  });

  it('tolerates defaultDeviceId being absent, null or malformed', () => {
    expect(targetsSchema.parse({ default: 'cloud', targets: [] }).defaultDeviceId).toBeUndefined();
    expect(targetsSchema.parse({ default: 'cloud', defaultDeviceId: null, targets: [] }).defaultDeviceId).toBeNull();
    expect(targetsSchema.parse({ default: 'cloud', defaultDeviceId: 42, targets: [] }).defaultDeviceId).toBeNull();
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
    expect(reasonLine('gpus_disabled', 'Desk PC', null)).toBe('The GPUs on Desk PC are turned off in its connector');
    expect(reasonLine('gpus_disabled', null, null)).toBe('The GPUs on your machine are turned off in its connector');
    expect(reasonLine('workload_not_allowed', 'Desk PC', null)).toBe('Desk PC is not set to run this');
    expect(reasonLine(null, 'Desk PC', null)).toBe('Desk PC is not available');
  });
});

describe('the place to run that is shown and sent', () => {
  const oneMachine: Targets = {
    default: 'cloud',
    targets: [
      { type: 'cloud', available: true, devices: [] },
      { type: 'machine', machineId: 'AG01', name: 'Desk PC', available: true, devices: [] },
    ],
  };
  const twoMachines: Targets = {
    default: 'cloud',
    targets: [
      { type: 'cloud', available: true, devices: [] },
      { type: 'machine', machineId: 'AG01', name: 'Desk PC', available: true, devices: [] },
      { type: 'machine', machineId: 'AG02', name: 'Studio', available: true, devices: [] },
    ],
  };
  const noMachines: Targets = { default: 'cloud', targets: [{ type: 'cloud', available: true, devices: [] }] };

  it('keeps the remembered value while the list has not loaded', () => {
    expect(shownTargetFor(undefined, 'machine:AG01')).toBe('machine:AG01');
    expect(shownTargetFor(undefined, 'machine')).toBe('machine');
    expect(shownTargetFor(undefined, 'cloud')).toBe('cloud');
  });

  it('sends the cloud when no machine is paired, whatever is remembered', () => {
    expect(shownTargetFor(noMachines, 'machine:AG01')).toBe('cloud');
    expect(shownTargetFor(noMachines, 'machine')).toBe('cloud');
    expect(shownTargetFor(noMachines, 'cloud')).toBe('cloud');
  });

  it('keeps the cloud when the cloud is remembered', () => {
    expect(shownTargetFor(oneMachine, 'cloud')).toBe('cloud');
    expect(shownTargetFor(twoMachines, 'cloud')).toBe('cloud');
  });

  it.each(['offline', 'paused', 'not_enough_vram', 'gpus_disabled', 'update_required'])('keeps a remembered machine that is %s', (reason) => {
    const targets: Targets = {
      default: 'cloud',
      targets: [
        { type: 'cloud', available: true, devices: [] },
        { type: 'machine', machineId: 'AG01', name: 'Desk PC', available: false, reason, devices: [] },
        { type: 'machine', machineId: 'AG02', name: 'Studio', available: true, devices: [] },
      ],
    };
    // The cloud costs money: an unavailable machine stays selected rather than falling back.
    expect(shownTargetFor(targets, 'machine:AG01')).toBe('machine:AG01');
  });

  it('keeps the remembered machine when it exists and is allowed', () => {
    expect(shownTargetFor(oneMachine, 'machine:AG01')).toBe('machine:AG01');
    expect(shownTargetFor(twoMachines, 'machine:AG02')).toBe('machine:AG02');
  });

  it('falls back to the one allowed machine when the remembered one is gone', () => {
    expect(shownTargetFor(oneMachine, 'machine:GONE')).toBe('machine:AG01');
  });

  it('falls back to any linked machine when the remembered one is gone and two are allowed', () => {
    expect(shownTargetFor(twoMachines, 'machine:GONE')).toBe('machine');
  });

  it('falls back to the cloud when the remembered one is gone and none is allowed', () => {
    const targets: Targets = {
      default: 'cloud',
      targets: [
        { type: 'cloud', available: true, devices: [] },
        { type: 'machine', machineId: 'AG01', name: 'Desk PC', available: false, reason: 'workload_not_allowed', devices: [] },
      ],
    };
    expect(shownTargetFor(targets, 'machine:GONE')).toBe('cloud');
  });

  it('falls back to the other machine when the remembered one is not allowed for this workload', () => {
    const targets: Targets = {
      default: 'cloud',
      targets: [
        { type: 'cloud', available: true, devices: [] },
        { type: 'machine', machineId: 'AG01', name: 'Desk PC', available: true, reason: 'workload_not_allowed', devices: [] },
        { type: 'machine', machineId: 'AG02', name: 'Studio', available: true, devices: [] },
      ],
    };
    expect(shownTargetFor(targets, 'machine:AG01')).toBe('machine:AG02');
  });

  it('keeps a bare machine while one machine is allowed, and falls back to the cloud when none is', () => {
    expect(shownTargetFor(twoMachines, 'machine')).toBe('machine');
    expect(shownTargetFor(oneMachine, 'machine')).toBe('machine');
    const targets: Targets = {
      default: 'cloud',
      targets: [
        { type: 'cloud', available: true, devices: [] },
        { type: 'machine', machineId: 'AG01', name: 'Desk PC', available: true, reason: 'workload_not_allowed', devices: [] },
      ],
    };
    expect(shownTargetFor(targets, 'machine')).toBe('cloud');
  });

  it('falls back to the cloud for a value the picker does not know', () => {
    expect(shownTargetFor(oneMachine, 'nonsense')).toBe('cloud');
    expect(shownTargetFor(twoMachines, '')).toBe('cloud');
  });
});

describe('the pinned GPU in the shown value', () => {
  const gpu = (deviceId: string, over: Partial<Device> = {}): Device => ({ deviceId, name: 'RTX 3090', vramMb: 24576, freeVramMb: 21000, available: true, reason: null, ...over });
  const twoGpus: Targets = {
    default: 'cloud',
    targets: [
      { type: 'cloud', available: true, devices: [] },
      { type: 'machine', machineId: 'AG01', name: 'Desk PC', available: true, devices: [gpu('GPU-0'), gpu('GPU-1', { name: 'RTX 3060', vramMb: 12288, freeVramMb: 8192, available: false, reason: 'busy' })] },
    ],
  };
  const oneGpu: Targets = {
    default: 'cloud',
    targets: [
      { type: 'cloud', available: true, devices: [] },
      { type: 'machine', machineId: 'AG01', name: 'Desk PC', available: true, devices: [gpu('GPU-0')] },
    ],
  };
  const noDevices: Targets = {
    default: 'cloud',
    targets: [
      { type: 'cloud', available: true, devices: [] },
      { type: 'machine', machineId: 'AG01', name: 'Desk PC', available: true, devices: [] },
    ],
  };

  it('keeps the pin while the machine still lists the device, even when the device is unavailable', () => {
    expect(shownTargetFor(twoGpus, 'machine:AG01:GPU-0')).toBe('machine:AG01:GPU-0');
    // A device that is merely busy stays pinned.
    expect(shownTargetFor(twoGpus, 'machine:AG01:GPU-1')).toBe('machine:AG01:GPU-1');
  });

  it('drops the pin when the machine no longer lists the device', () => {
    expect(shownTargetFor(twoGpus, 'machine:AG01:GPU-9')).toBe('machine:AG01');
  });

  it('drops the pin on a machine with exactly one GPU', () => {
    expect(shownTargetFor(oneGpu, 'machine:AG01:GPU-0')).toBe('machine:AG01');
  });

  it('keeps the pin when the machine reports no devices at all', () => {
    expect(shownTargetFor(noDevices, 'machine:AG01:GPU-0')).toBe('machine:AG01:GPU-0');
  });

  it('falls back to the machine, never the device, when the machine is gone', () => {
    expect(shownTargetFor(oneGpu, 'machine:GONE:GPU-0')).toBe('machine:AG01');
    const twoMachines: Targets = {
      default: 'cloud',
      targets: [
        { type: 'cloud', available: true, devices: [] },
        { type: 'machine', machineId: 'AG01', name: 'Desk PC', available: true, devices: [gpu('GPU-0')] },
        { type: 'machine', machineId: 'AG02', name: 'Studio', available: true, devices: [gpu('GPU-0', { name: 'RTX 3060', vramMb: 12288 })] },
      ],
    };
    expect(shownTargetFor(twoMachines, 'machine:GONE:GPU-0')).toBe('machine');
  });

  it('falls back when the pinned machine is not allowed for this workload', () => {
    const targets: Targets = {
      default: 'cloud',
      targets: [
        { type: 'cloud', available: true, devices: [] },
        { type: 'machine', machineId: 'AG01', name: 'Desk PC', available: true, reason: 'workload_not_allowed', devices: [gpu('GPU-0')] },
        { type: 'machine', machineId: 'AG02', name: 'Studio', available: true, devices: [] },
      ],
    };
    expect(shownTargetFor(targets, 'machine:AG01:GPU-0')).toBe('machine:AG02');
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

describe('gpuEntries', () => {
  it('says so when no GPU is reported', () => {
    expect(gpuEntries(machine())).toEqual([]);
  });

  it('gives one entry per GPU, without the vendor prefix', () => {
    const gpus = [
      { name: 'NVIDIA GeForce RTX 5080', vramMb: 16384, freeVramMb: 2048 },
      { name: 'NVIDIA GeForce RTX 3060', vramMb: 12288, freeVramMb: 8192 },
    ];
    expect(gpuEntries(machine({ gpus }))).toEqual([
      { fullName: 'NVIDIA GeForce RTX 5080', name: 'RTX 5080', total: '16 GB', free: '2 GB free', memory: '16 GB · 2 GB free', summary: 'RTX 5080 · 2 GB free', disabled: false },
      { fullName: 'NVIDIA GeForce RTX 3060', name: 'RTX 3060', total: '12 GB', free: '8 GB free', memory: '12 GB · 8 GB free', summary: 'RTX 3060 · 8 GB free', disabled: false },
    ]);
  });

  it('leaves the free memory out when the machine does not report it', () => {
    const [gpu] = gpuEntries(machine({ gpus: [{ name: 'NVIDIA GeForce RTX 3090', vramMb: 24576 }] }));
    expect(gpu).toEqual({ fullName: 'NVIDIA GeForce RTX 3090', name: 'RTX 3090', total: '24 GB', free: null, memory: '24 GB', summary: 'RTX 3090 · 24 GB', disabled: false });
  });

  it('marks a GPU the connector has turned off, and only that one', () => {
    const gpus = [
      { name: 'NVIDIA GeForce RTX 5080', vramMb: 16384, freeVramMb: 2048 },
      { name: 'NVIDIA GeForce RTX 3060', vramMb: 12288, freeVramMb: 8192, disabled: true },
    ];
    const entries = gpuEntries(machine({ gpus }));
    expect(entries[0]!.disabled).toBe(false);
    expect(entries[1]!.disabled).toBe(true);
  });
});

describe('mostFreeVramMb', () => {
  it('ignores a GPU the connector has turned off', () => {
    const gpus = [
      { name: 'NVIDIA GeForce RTX 5080', vramMb: 16384, freeVramMb: 2048 },
      { name: 'NVIDIA GeForce RTX 3060', vramMb: 12288, freeVramMb: 8192, disabled: true },
    ];
    expect(mostFreeVramMb(machine({ gpus }))).toBe(2048);
  });

  it('is null when every reporting GPU is turned off', () => {
    const gpus = [
      { name: 'NVIDIA GeForce RTX 5080', vramMb: 16384, freeVramMb: 2048, disabled: true },
      { name: 'NVIDIA GeForce RTX 3060', vramMb: 12288, freeVramMb: 8192, disabled: true },
    ];
    expect(mostFreeVramMb(machine({ gpus }))).toBeNull();
  });
});

describe("the machine's current run", () => {
  it('reads the run id and the device id, and tolerates their absence', () => {
    const parsed = machineSchema.parse({ machineId: 'm1', name: 'Desk', os: 'windows', connectorVersion: '0.1.0', online: true, status: 'idle', lastSeenAt: null, gpus: [], currentRun: { jobId: '2', kind: 'training.run', runId: 'tr1', deviceId: null } });
    expect(parsed.currentRun).toEqual({ jobId: '2', kind: 'training.run', runId: 'tr1', deviceId: null });
    const bare = machineSchema.parse({ machineId: 'm1', name: 'Desk', os: 'windows', connectorVersion: '0.1.0', online: true, status: 'idle', lastSeenAt: null, gpus: [], currentRun: { jobId: '2', kind: 'tracking.run' } });
    // The two new fields are optional: an absent one reads as null, never as a crash.
    expect(bare.currentRun?.runId ?? null).toBeNull();
    expect(bare.currentRun?.deviceId ?? null).toBeNull();
  });
});
