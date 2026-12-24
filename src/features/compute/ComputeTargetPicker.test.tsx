import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '@/app/queryClient.ts';
import { ServicesProvider, type Services } from '@/app/services.tsx';
import { noAuth } from '@/shared/api/auth.ts';
import { createApi } from '@/shared/api/client.ts';
import machinesTwoGpus from '@/test/fixtures/machines-two-gpus.json';
import machinesFixture from '@/test/fixtures/machines-list.json';
import targetsFixture from '@/test/fixtures/compute-targets-tracking.json';
import workloads from '@/test/fixtures/compute-workloads.json';
import { toast } from '@/shared/ui/toast.ts';
import { json, mockApi, type MockApi } from '@/test/mockApi.ts';
import { ComputeTargetPicker } from './ComputeTargetPicker.tsx';

interface Server {
  mock: MockApi;
  targets: unknown;
  saved: Record<string, string>;
  patches: Array<Record<string, unknown>>;
  machines: unknown;
}

function server(over: { targets?: unknown; saved?: Record<string, string> } = {}): Server {
  const mock = mockApi();
  const s: Server = { mock, targets: over.targets ?? targetsFixture, saved: over.saved ?? {}, patches: [], machines: machinesFixture };
  mock.on('GET', '/api/v1/compute/targets', () => s.targets);
  mock.on('GET', '/api/v1/compute/machines', () => s.machines);
  mock.on('GET', '/api/v1/compute/workloads', () => workloads);
  mock.on('GET', '/api/v1/me/preferences', () => ({ computeTargets: s.saved }));
  mock.on('PATCH', '/api/v1/me/preferences', async (request) => {
    const body = (await request.json()) as Record<string, unknown>;
    s.patches.push(body);
    // As the real API: a computeTargets value is `cloud`, `machine` or `machine:<id>`, nothing else.
    const values = Object.values((body.computeTargets ?? {}) as Record<string, string>);
    if (values.some((v) => v !== 'cloud' && v !== 'machine' && !/^machine:.+/.test(v))) {
      return json({ type: 'about:blank', title: 'Invalid', status: 422, code: 'validation_error', detail: "computeTargets must be 'cloud' or 'machine'" }, 422);
    }
    // As the real API: the patch merges per kind, it does not replace the whole map.
    s.saved = { ...s.saved, ...(body.computeTargets as Record<string, string> | undefined) };
    return { computeTargets: s.saved };
  });
  return s;
}

/** The picker holding its own choice, so the test can drive it in isolation. */
function Picker({ kind = 'tracking.run', initial = 'cloud', startError }: { kind?: string; initial?: string; startError?: string | null }) {
  const [value, setValue] = useState(initial);
  return <ComputeTargetPicker kind={kind} value={value} onChange={setValue} startError={startError} />;
}

function mount(s: Server, initial = 'cloud', startError?: string | null) {
  const api = createApi({ baseUrl: 'http://api.test', fetch: s.mock.fetch as typeof fetch });
  const services: Services = { api, config: { apiBaseUrl: 'http://api.test' }, auth: noAuth, session: null };
  const queryClient = createQueryClient();
  queryClient.setDefaultOptions({ queries: { retry: false, staleTime: 0 } });
  return render(
    <ServicesProvider services={services}>
      <QueryClientProvider client={queryClient}>
        <Picker initial={initial} startError={startError} />
      </QueryClientProvider>
    </ServicesProvider>,
  );
}

const twoMachines = {
  default: 'cloud',
  targets: [
    { type: 'cloud', available: true },
    { type: 'machine', machineId: 'AG01J0000000000000000FIXED', name: 'Desk PC', available: true },
    { type: 'machine', machineId: 'AG02', name: 'Studio', available: true },
  ],
};

describe('the where-to-run picker', () => {
  it('shows Cloud GPU and Linked Resources as two cards', async () => {
    mount(server());
    const group = await screen.findByRole('radiogroup', { name: 'Where to run' });
    expect(await within(group).findByRole('radio', { name: /Linked Resources/ })).toBeInTheDocument();
    expect(within(group).getByRole('radio', { name: /Cloud GPU/ })).toBeInTheDocument();
    // The machine list stays closed until Linked Resources is chosen.
    expect(screen.queryByRole('radiogroup', { name: 'Linked Resources' })).not.toBeInTheDocument();
  });

  it('opens the machine list and remembers the choice when Linked Resources is chosen', async () => {
    const s = server();
    mount(s);
    await userEvent.click(await screen.findByRole('radio', { name: /Linked Resources/ }));
    const list = await screen.findByRole('radiogroup', { name: 'Linked Resources' });
    // One machine: it is chosen for the user, with its GPU and free memory.
    const row = within(list).getByRole('radio', { name: /Desk PC/ });
    expect(row).toBeChecked();
    expect(within(list).getByText('RTX 3090')).toBeInTheDocument();
    expect(within(list).getByText('24 GB · 21 GB free')).toBeInTheDocument();
    expect(within(list).queryByRole('radio', { name: /Any of my machines/ })).not.toBeInTheDocument();
    await waitFor(() => expect(s.patches).toEqual([{ computeTargets: { 'tracking.run': 'machine:AG01J0000000000000000FIXED' } }]));
  });

  it('offers any of my machines first, then each machine, when there is more than one', async () => {
    const s = server({ targets: twoMachines });
    mount(s);
    await userEvent.click(await screen.findByRole('radio', { name: /Linked Resources/ }));
    const list = await screen.findByRole('radiogroup', { name: 'Linked Resources' });
    const rows = within(list).getAllByRole('radio');
    expect(rows.map((r) => r.textContent)).toEqual([expect.stringContaining('Any of my machines'), expect.stringContaining('Desk PC'), expect.stringContaining('Studio')]);
    expect(rows[0]).toBeChecked();
    expect(within(list).getByText('first free one')).toBeInTheDocument();
  });

  it('lets the user pick one machine explicitly and remembers it', async () => {
    const s = server({ targets: twoMachines, saved: {} });
    mount(s, 'machine');
    const list = await screen.findByRole('radiogroup', { name: 'Linked Resources' });
    await userEvent.click(await within(list).findByRole('radio', { name: /Studio/ }));
    await waitFor(() => expect(s.patches).toEqual([{ computeTargets: { 'tracking.run': 'machine:AG02' } }]));
    expect(within(list).getByRole('radio', { name: /Studio/ })).toBeChecked();
  });

  it('saves two quick clicks in order', async () => {
    const s = server({ targets: twoMachines });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let held = true;
    s.mock.on('PATCH', '/api/v1/me/preferences', async (request) => {
      const body = (await request.json()) as Record<string, unknown>;
      s.patches.push(body);
      if (held) {
        held = false;
        await gate;
      }
      s.saved = { ...s.saved, ...(body.computeTargets as Record<string, string> | undefined) };
      return { computeTargets: s.saved };
    });
    mount(s);
    await userEvent.click(await screen.findByRole('radio', { name: /Linked Resources/ }));
    const list = await screen.findByRole('radiogroup', { name: 'Linked Resources' });
    await userEvent.click(within(list).getByRole('radio', { name: /Studio/ }));
    // The second click waits for the first save to finish before it is sent.
    expect(s.patches).toHaveLength(1);
    release();
    await waitFor(() => expect(s.patches).toHaveLength(2));
    expect(s.patches[1]).toEqual({ computeTargets: { 'tracking.run': 'machine:AG02' } });
  });

  it('goes back to the cloud from the cards', async () => {
    const s = server();
    mount(s, 'machine:AG01J0000000000000000FIXED');
    await userEvent.click(await screen.findByRole('radio', { name: /Cloud GPU/ }));
    await waitFor(() => expect(s.patches).toEqual([{ computeTargets: { 'tracking.run': 'cloud' } }]));
    expect(screen.queryByRole('radiogroup', { name: 'Linked Resources' })).not.toBeInTheDocument();
  });

  it('shows the reason in grey and disables a machine that cannot be chosen', async () => {
    const s = server({
      targets: {
        default: 'cloud',
        targets: [
          { type: 'cloud', available: true },
          { type: 'machine', machineId: 'AG01J0000000000000000FIXED', name: 'Desk PC', available: true },
          { type: 'machine', machineId: 'AG02', name: 'Laptop', available: false, reason: 'offline' },
        ],
      },
    });
    mount(s, 'machine');
    const list = await screen.findByRole('radiogroup', { name: 'Linked Resources' });
    const laptop = await within(list).findByRole('radio', { name: /Laptop/ });
    expect(laptop).toBeDisabled();
    expect(within(list).getByText('Laptop is offline')).toBeInTheDocument();
  });

  it('disables Linked Resources and says why when the only machine is offline', async () => {
    const s = server({
      targets: {
        default: 'cloud',
        targets: [
          { type: 'cloud', available: true },
          { type: 'machine', machineId: 'AG01', name: 'Desk PC', available: false, reason: 'offline' },
        ],
      },
    });
    mount(s);
    const card = await screen.findByRole('radio', { name: 'Linked Resources' });
    await waitFor(() => expect(card).toBeDisabled());
    expect(screen.getByRole('radio', { name: 'Cloud GPU' })).toBeInTheDocument();
    // The reason shows once, as the full-width warning under the cards.
    expect(await screen.findAllByText('Desk PC is offline')).toHaveLength(1);
  });

  it('keeps the cloud hint and a single status region when the warning is shown', async () => {
    const s = server({
      targets: {
        default: 'cloud',
        targets: [
          { type: 'cloud', available: true },
          { type: 'machine', machineId: 'AG01', name: 'Desk PC', available: false, reason: 'offline' },
        ],
      },
    });
    mount(s);
    await screen.findByText('Desk PC is offline');
    expect(screen.getByText('Counts towards your cloud runs. Remembered for next time.')).toBeInTheDocument();
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(screen.getByRole('status')).toHaveTextContent('Desk PC is offline');
  });

  it('says only that the choice is remembered when the warning is shown and a machine is chosen', async () => {
    const s = server({
      targets: {
        default: 'cloud',
        targets: [
          { type: 'cloud', available: true },
          { type: 'machine', machineId: 'AG01', name: 'Desk PC', available: false, reason: 'offline' },
        ],
      },
    });
    mount(s, 'machine:AG01');
    await screen.findByText('Desk PC is offline');
    expect(screen.getByText('Remembered for next time.')).toBeInTheDocument();
    expect(screen.getAllByRole('status')).toHaveLength(1);
  });

  it('shows the not-enough-memory reason with the workload need', async () => {
    const s = server({
      targets: {
        default: 'cloud',
        targets: [
          { type: 'cloud', available: true },
          { type: 'machine', machineId: 'AG01', name: 'Desk PC', available: false, reason: 'not_enough_vram' },
        ],
      },
    });
    mount(s);
    await screen.findByRole('radio', { name: 'Linked Resources' });
    expect(screen.getByRole('radio', { name: 'Cloud GPU' })).toBeInTheDocument();
    // The reason shows once, as the full-width warning under the cards.
    expect(await screen.findAllByText(/Not enough free GPU memory on Desk PC/)).toHaveLength(1);
  });

  it('explains a machine whose GPUs are turned off in its connector', async () => {
    const s = server({
      targets: {
        default: 'cloud',
        targets: [
          { type: 'cloud', available: true },
          { type: 'machine', machineId: 'AG01', name: 'Desk PC', available: false, reason: 'gpus_disabled' },
        ],
      },
    });
    mount(s);
    await screen.findByRole('radio', { name: 'Linked Resources' });
    expect(screen.getByRole('radio', { name: 'Cloud GPU' })).toBeInTheDocument();
    // The reason shows once, as the full-width warning under the cards.
    expect(await screen.findAllByText('The GPUs on Desk PC are turned off in its connector')).toHaveLength(1);
  });

  it('keeps the reason in the hint when the chosen machine is unavailable but another is free', async () => {
    const s = server({
      targets: {
        default: 'cloud',
        targets: [
          { type: 'cloud', available: true },
          { type: 'machine', machineId: 'AG01', name: 'Desk PC', available: true },
          { type: 'machine', machineId: 'AG02', name: 'Laptop', available: false, reason: 'offline' },
        ],
      },
    });
    mount(s, 'machine:AG02');
    // Several machines, one free: no full-width warning, and the hint still says why the chosen one is grey.
    expect(screen.queryByText('None of your machines can run this right now')).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Laptop is offline'));
  });

  it('shows the only machine checked when the saved choice is machine', async () => {
    mount(server({ saved: { 'tracking.run': 'machine' } }), 'machine');
    const list = await screen.findByRole('radiogroup', { name: 'Linked Resources' });
    expect(await within(list).findByRole('radio', { name: /Desk PC/ })).toBeChecked();
    expect(within(list).queryByRole('radio', { name: /Any of my machines/ })).not.toBeInTheDocument();
  });

  it('shows every GPU of a machine with its free memory', async () => {
    const s = server();
    s.machines = machinesTwoGpus;
    s.targets = { default: 'cloud', targets: [{ type: 'cloud', available: true }, { type: 'machine', machineId: 'AG02', name: 'Studio', available: true }] };
    mount(s, 'machine');
    const list = await screen.findByRole('radiogroup', { name: 'Linked Resources' });
    expect(await within(list).findByText(/RTX 5080 · 2 GB free/)).toBeInTheDocument();
    expect(within(list).getByText(/RTX 3060 · 8 GB free/)).toBeInTheDocument();
  });

  it('tells the user when the choice could not be saved', async () => {
    const s = server();
    s.mock.on('PATCH', '/api/v1/me/preferences', () => json({ type: 'about:blank', title: 'Down', status: 500, code: 'server_error', detail: 'boom' }, 500));
    const errors = vi.spyOn(toast, 'error');
    mount(s);
    await userEvent.click(await screen.findByRole('radio', { name: /Linked Resources/ }));
    await waitFor(() => expect(errors).toHaveBeenCalled());
  });

  it('says why a machine is greyed out, with the most free memory on any of its GPUs', async () => {
    const s = server();
    s.machines = { items: [{ ...machinesTwoGpus.items[0], gpus: [{ name: 'NVIDIA GeForce RTX 5080', vramMb: 16384, freeVramMb: 2240 }, { name: 'NVIDIA GeForce RTX 3090', vramMb: 24576, freeVramMb: 3981 }] }] };
    s.targets = { default: 'cloud', targets: [{ type: 'cloud', available: true }, { type: 'machine', machineId: 'AG02', name: 'Studio', available: false, reason: 'not_enough_vram' }] };
    mount(s, 'machine');
    // The reason shows once, as the full-width warning; the row keeps only the GPU line.
    expect(await screen.findAllByText(/Not enough free GPU memory on Studio.*most free is 3\.9 GB/)).toHaveLength(1);
    expect(screen.getByText(/RTX 5080 · 2 GB free, RTX 3090 · 4 GB free/)).toBeInTheDocument();
  });
});

/** Two machines, two GPUs each: the shape the GPU step is built for. */
const twoGpuMachines = {
  default: 'cloud',
  targets: [
    { type: 'cloud', available: true },
    {
      type: 'machine',
      machineId: 'M1',
      name: 'Desk PC',
      available: true,
      devices: [
        { deviceId: 'd1', name: 'NVIDIA GeForce RTX 4090', vramMb: 24576, freeVramMb: 22528, available: true, reason: null },
        { deviceId: 'd2', name: 'RTX 3060', vramMb: 12288, freeVramMb: 11264, available: true, reason: null },
      ],
    },
    {
      type: 'machine',
      machineId: 'M2',
      name: 'Studio',
      available: true,
      devices: [
        { deviceId: 'a1', name: 'RTX A5000', vramMb: 24576, freeVramMb: 20480, available: true, reason: null },
        { deviceId: 'a2', name: 'RTX A4000', vramMb: 16384, freeVramMb: 15360, available: true, reason: null },
      ],
    },
  ],
};

describe('the GPU step under a chosen machine', () => {
  it('pins a GPU on the chosen machine and drops the pin when the other machine is chosen', async () => {
    const s = server({ targets: twoGpuMachines });
    mount(s, 'machine');
    const list = await screen.findByRole('radiogroup', { name: 'Linked Resources' });
    // "Any of my machines" has no step.
    expect(screen.queryByRole('radiogroup', { name: /GPU on/ })).not.toBeInTheDocument();
    await userEvent.click(await within(list).findByRole('radio', { name: /Desk PC/ }));
    await waitFor(() => expect(s.patches).toEqual([{ computeTargets: { 'tracking.run': 'machine:M1' } }]));
    // The chosen machine's row says how many GPUs its step lists.
    expect(within(list).getByText('2 GPUs')).toBeInTheDocument();
    const step = await screen.findByRole('radiogroup', { name: 'GPU on Desk PC' });
    expect(within(step).getByRole('radio', { name: /Any GPU/ })).toBeChecked();
    expect(within(step).getByText('24 GB · 22 GB free')).toBeInTheDocument();
    await userEvent.click(within(step).getByRole('radio', { name: /RTX 3060/ }));
    await waitFor(() => expect(s.patches[1]).toEqual({ computeTargets: { 'tracking.run': 'machine:M1:d2' } }));
    expect(within(step).getByRole('radio', { name: /RTX 3060/ })).toBeChecked();
    expect(within(step).getByRole('radio', { name: /Any GPU/ })).not.toBeChecked();
    // Choosing the other machine row drops the pin: its step shows "Any GPU" checked.
    await userEvent.click(within(list).getByRole('radio', { name: /Studio/ }));
    await waitFor(() => expect(s.patches[2]).toEqual({ computeTargets: { 'tracking.run': 'machine:M2' } }));
    const studioStep = await screen.findByRole('radiogroup', { name: 'GPU on Studio' });
    expect(within(studioStep).getByRole('radio', { name: /Any GPU/ })).toBeChecked();
    expect(screen.queryByRole('radiogroup', { name: 'GPU on Desk PC' })).not.toBeInTheDocument();
  });

  it('lists only the one GPU of a one-GPU machine, checked, and never carries a deviceId', async () => {
    const s = server({
      targets: {
        default: 'cloud',
        targets: [
          { type: 'cloud', available: true },
          {
            type: 'machine',
            machineId: 'M1',
            name: 'Studio',
            available: true,
            devices: [{ deviceId: 'g1', name: 'RTX 3080', vramMb: 10240, freeVramMb: 9216, available: true, reason: null }],
          },
        ],
      },
    });
    mount(s, 'machine');
    const list = await screen.findByRole('radiogroup', { name: 'Linked Resources' });
    expect(await within(list).findByRole('radio', { name: /Studio/ })).toBeChecked();
    expect(within(list).queryByRole('radio', { name: /Any GPU/ })).not.toBeInTheDocument();
    const step = await screen.findByRole('radiogroup', { name: 'GPU on Studio' });
    const gpu = within(step).getByRole('radio', { name: /RTX 3080/ });
    expect(gpu).toBeChecked();
    expect(within(step).getByText('10 GB · 9 GB free')).toBeInTheDocument();
    // Choosing the single GPU saves the machine's own value, never a deviceId.
    await userEvent.click(await screen.findByRole('radio', { name: /Cloud GPU/ }));
    await waitFor(() => expect(s.patches).toEqual([{ computeTargets: { 'tracking.run': 'cloud' } }]));
    await userEvent.click(await screen.findByRole('radio', { name: /Linked Resources/ }));
    await waitFor(() => expect(s.patches).toEqual([{ computeTargets: { 'tracking.run': 'cloud' } }, { computeTargets: { 'tracking.run': 'machine:M1' } }]));
  });

  it('greys a busy GPU with the reason and the workload need', async () => {
    const s = server({
      targets: {
        default: 'cloud',
        targets: [
          { type: 'cloud', available: true },
          {
            type: 'machine',
            machineId: 'M1',
            name: 'Studio',
            available: true,
            devices: [{ deviceId: 'g1', name: 'RTX 3080', vramMb: 10240, freeVramMb: 1024, available: false, reason: 'busy' }],
          },
        ],
      },
    });
    mount(s, 'machine');
    const step = await screen.findByRole('radiogroup', { name: 'GPU on Studio' });
    expect(within(step).getByRole('radio', { name: /RTX 3080/ })).toBeDisabled();
    expect(within(step).getByText('Busy: 1 GB free, needs an NVIDIA GPU with 6 GB (compute 7.5 or newer)')).toBeInTheDocument();
  });

  it('round-trips a device id that contains a colon', async () => {
    const s = server({
      targets: {
        default: 'cloud',
        targets: [
          { type: 'cloud', available: true },
          {
            type: 'machine',
            machineId: 'M1',
            name: 'Desk PC',
            available: true,
            devices: [
              { deviceId: 'gpu:0', name: 'RTX 4090', vramMb: 24576, freeVramMb: 22528, available: true, reason: null },
              { deviceId: 'gpu:1', name: 'RTX 3060', vramMb: 12288, freeVramMb: 11264, available: true, reason: null },
            ],
          },
        ],
      },
    });
    mount(s, 'machine');
    const list = await screen.findByRole('radiogroup', { name: 'Linked Resources' });
    await userEvent.click(await within(list).findByRole('radio', { name: /Desk PC/ }));
    const step = await screen.findByRole('radiogroup', { name: 'GPU on Desk PC' });
    // The machine row is already checked (one machine); the step's unchecked rows are the choices.
    await userEvent.click(within(step).getByRole('radio', { name: /RTX 4090/ }));
    await waitFor(() => expect(s.patches).toEqual([{ computeTargets: { 'tracking.run': 'machine:M1:gpu:0' } }]));
    await userEvent.click(within(step).getByRole('radio', { name: /RTX 3060/ }));
    await waitFor(() => expect(s.patches).toEqual([{ computeTargets: { 'tracking.run': 'machine:M1:gpu:0' } }, { computeTargets: { 'tracking.run': 'machine:M1:gpu:1' } }]));
    // The pinned row is the one checked, and the hint names it.
    expect(within(step).getByRole('radio', { name: /RTX 3060/ })).toBeChecked();
    expect(screen.getByRole('status')).toHaveTextContent('Runs on RTX 3060 only. Remembered for next time.');
  });

  it('keeps the offline remembered machine\'s step without free memory and says the run waits', async () => {
    const s = server({
      targets: {
        default: 'cloud',
        targets: [
          { type: 'cloud', available: true },
          { type: 'machine', machineId: 'M1', name: 'Desk PC', available: true, devices: twoGpuMachines.targets[1]!.devices },
          { type: 'machine', machineId: 'M2', name: 'Studio', available: false, reason: 'offline', devices: twoGpuMachines.targets[2]!.devices },
        ],
      },
    });
    mount(s, 'machine:M2');
    const list = await screen.findByRole('radiogroup', { name: 'Linked Resources' });
    const studio = await within(list).findByRole('radio', { name: /Studio/ });
    expect(studio).toBeDisabled();
    expect(studio).toBeChecked();
    const step = await screen.findByRole('radiogroup', { name: 'GPU on Studio' });
    // No free memory on an offline machine: the total only.
    expect(within(step).getByText('24 GB')).toBeInTheDocument();
    expect(within(step).queryByText(/GB free/)).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Studio is offline. The run waits for it. Remembered for next time.');
  });

  it('greys the devices the connector turned off or that are too small, with the reason', async () => {
    const s = server({
      targets: {
        default: 'cloud',
        targets: [
          { type: 'cloud', available: true },
          {
            type: 'machine',
            machineId: 'M1',
            name: 'Desk PC',
            available: true,
            devices: [
              { deviceId: 'd1', name: 'RTX A2000', vramMb: 12288, freeVramMb: 12288, available: false, reason: 'disabled' },
              { deviceId: 'd2', name: 'GTX 1650', vramMb: 4096, freeVramMb: 4096, available: false, reason: 'too_small' },
            ],
          },
        ],
      },
    });
    mount(s, 'machine');
    const step = await screen.findByRole('radiogroup', { name: 'GPU on Desk PC' });
    expect(within(step).getByRole('radio', { name: /RTX A2000/ })).toBeDisabled();
    expect(within(step).getByText('Turned off in the connector')).toBeInTheDocument();
    expect(within(step).getByRole('radio', { name: /GTX 1650/ })).toBeDisabled();
    expect(within(step).getByText('Too small: 4 GB, needs an NVIDIA GPU with 6 GB (compute 7.5 or newer)')).toBeInTheDocument();
  });

  it('says the choice is remembered and shows the start error below it when startError is set', async () => {
    const s = server({ targets: twoGpuMachines });
    mount(s, 'machine:M1:d2', 'RTX 3060 on Desk PC is busy right now. Choose another GPU, or Any GPU.');
    expect(screen.getByText('Remembered for next time.')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('RTX 3060 on Desk PC is busy right now. Choose another GPU, or Any GPU.');
  });
});
