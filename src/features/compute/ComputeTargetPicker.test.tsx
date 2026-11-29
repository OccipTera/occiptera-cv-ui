import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { createQueryClient } from '@/app/queryClient.ts';
import { ServicesProvider, type Services } from '@/app/services.tsx';
import { noAuth } from '@/shared/api/auth.ts';
import { createApi } from '@/shared/api/client.ts';
import machinesFixture from '@/test/fixtures/machines-list.json';
import targetsFixture from '@/test/fixtures/compute-targets-tracking.json';
import workloads from '@/test/fixtures/compute-workloads.json';
import { mockApi, type MockApi } from '@/test/mockApi.ts';
import { ComputeTargetPicker } from './ComputeTargetPicker.tsx';

interface Server {
  mock: MockApi;
  targets: unknown;
  saved: Record<string, string>;
  patches: Array<Record<string, unknown>>;
}

function server(over: { targets?: unknown; saved?: Record<string, string> } = {}): Server {
  const mock = mockApi();
  const s: Server = { mock, targets: over.targets ?? targetsFixture, saved: over.saved ?? {}, patches: [] };
  mock.on('GET', '/api/v1/compute/targets', () => s.targets);
  mock.on('GET', '/api/v1/compute/machines', () => machinesFixture);
  mock.on('GET', '/api/v1/compute/workloads', () => workloads);
  mock.on('GET', '/api/v1/me/preferences', () => ({ computeTargets: s.saved }));
  mock.on('PATCH', '/api/v1/me/preferences', async (request) => {
    const body = (await request.json()) as Record<string, unknown>;
    s.patches.push(body);
    return { computeTargets: s.saved, ...body };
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
    const card = await screen.findByRole('radio', { name: /Linked Resources/ });
    await waitFor(() => expect(card).toBeDisabled());
    expect(await screen.findByText('Desk PC is offline')).toBeInTheDocument();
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
    await screen.findByRole('radio', { name: /Linked Resources/ });
    expect(await screen.findByText(/Not enough free GPU memory on Desk PC/)).toBeInTheDocument();
  });
});
