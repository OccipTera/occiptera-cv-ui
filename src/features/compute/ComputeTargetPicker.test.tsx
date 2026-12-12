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
function Picker({ kind = 'tracking.run', initial = 'cloud' }: { kind?: string; initial?: string }) {
  const [value, setValue] = useState(initial);
  return <ComputeTargetPicker kind={kind} value={value} onChange={setValue} />;
}

function mount(s: Server, initial = 'cloud') {
  const api = createApi({ baseUrl: 'http://api.test', fetch: s.mock.fetch as typeof fetch });
  const services: Services = { api, config: { apiBaseUrl: 'http://api.test' }, auth: noAuth, session: null };
  const queryClient = createQueryClient();
  queryClient.setDefaultOptions({ queries: { retry: false, staleTime: 0 } });
  return render(
    <ServicesProvider services={services}>
      <QueryClientProvider client={queryClient}>
        <Picker initial={initial} />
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
    expect(within(list).getByText('RTX 3090 · 21 GB free')).toBeInTheDocument();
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
