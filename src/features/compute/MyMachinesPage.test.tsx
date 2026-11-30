import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import machinesList from '@/test/fixtures/machines-list.json';
import machinesTwoGpus from '@/test/fixtures/machines-two-gpus.json';
import machinesOneGpuOff from '@/test/fixtures/machines-one-gpu-off.json';
import machinesEmpty from '@/test/fixtures/machines-empty.json';
import workloads from '@/test/fixtures/compute-workloads.json';
import { mockApi, type MockApi } from '@/test/mockApi.ts';
import { renderApp } from '@/test/renderApp.tsx';
import type { Machine } from './types.ts';

interface Server {
  mock: MockApi;
  items: Machine[];
  patches: Array<{ id: string; body: Record<string, unknown> }>;
  removed: string[];
  pairing: { code: string; command: string; expiresAt: string }[];
}

function server(items: Machine[] = []): Server {
  const mock = mockApi();
  const s: Server = { mock, items: [...items], patches: [], removed: [], pairing: [] };
  mock.on('GET', '/api/v1/compute/machines', () => ({ items: s.items }));
  mock.on('GET', '/api/v1/compute/workloads', () => workloads);
  mock.on('PATCH', '/api/v1/compute/machines/:id', async (request, params) => {
    const body = (await request.json()) as Record<string, unknown>;
    s.patches.push({ id: params.id!, body });
    s.items = s.items.map((m) => (m.machineId === params.id ? { ...m, ...body } : m));
    return s.items.find((m) => m.machineId === params.id);
  });
  mock.on('DELETE', '/api/v1/compute/machines/:id', (_request, params) => {
    s.removed.push(params.id!);
    s.items = s.items.filter((m) => m.machineId !== params.id);
    return null;
  });
  mock.on('POST', '/api/v1/compute/pairing-codes', () => {
    const code = { code: 'PAIR-1234', command: 'foundry-connector --pair PAIR-1234', expiresAt: new Date(Date.now() + 5 * 60_000).toISOString() };
    s.pairing.push(code);
    return code;
  });
  return s;
}

async function open(s: Server) {
  await renderApp('/settings/machines', s.mock);
  await screen.findByRole('heading', { level: 1, name: 'Linked Resources' });
}

describe('Linked Resources', () => {
  it('shows the empty state with the selling point and an Add button', async () => {
    await open(server(machinesEmpty.items));
    expect(await screen.findByText(/Run tracking and training on your own NVIDIA GPU, free/)).toBeInTheDocument();
    // As drawn: one Add button in the empty state (the header's appears with the list).
    expect(screen.getAllByRole('button', { name: 'Add a machine' })).toHaveLength(1);
  });

  it('shows the breadcrumb, the three steps and the needs note in the empty state', async () => {
    await open(server(machinesEmpty.items));
    const crumb = await screen.findByRole('navigation', { name: 'You are here' });
    expect(within(crumb).getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings');
    const steps = screen.getByRole('list');
    expect(within(steps).getAllByRole('listitem')).toHaveLength(3);
    expect(within(steps).getByText('Choose Linked Resources when you run')).toBeInTheDocument();
    expect(screen.getByText(/Needs an NVIDIA GPU with 6 GB or more/)).toBeInTheDocument();
    expect(screen.queryByText(/my machines?/i)).not.toBeInTheDocument();
  });

  it('shows the table header and the three info cards with a machine', async () => {
    await open(server(machinesList.items));
    await screen.findByRole('region', { name: 'Paired machines' });
    for (const heading of ['What a machine needs', 'Your data', 'Removing a machine']) {
      expect(screen.getByRole('heading', { name: heading })).toBeInTheDocument();
    }
    expect(screen.getByText('Machine')).toBeInTheDocument();
    expect(screen.getByText('Status')).toBeInTheDocument();
  });

  it('puts the Add button in the header once there is a machine, and only there', async () => {
    await open(server(machinesList.items));
    await screen.findByRole('region', { name: 'Paired machines' });
    expect(screen.getAllByRole('button', { name: 'Add a machine' })).toHaveLength(1);
  });

  it('lists a machine with its name, OS, GPU, status and last seen', async () => {
    await open(server(machinesList.items));
    const row = await screen.findByRole('region', { name: 'Paired machines' });
    expect(await within(row).findByText('Desk PC')).toBeInTheDocument();
    expect(within(row).getByText(/Windows · connector 0\.1\.0/)).toBeInTheDocument();
    expect(within(row).getByText('NVIDIA GeForce RTX 3090')).toBeInTheDocument();
    expect(within(row).getByText('24 GB · 21 GB free')).toBeInTheDocument();
    expect(within(row).getByText('Online · idle')).toBeInTheDocument();
    expect(within(row).getByText('Last seen just now')).toBeInTheDocument();
  });

  it('shows an offline machine as offline', async () => {
    await open(server([{ ...machinesList.items[0]!, online: false, status: 'idle', lastSeenAt: new Date(Date.now() - 3600_000).toISOString() }]));
    expect(await screen.findByText('Offline')).toBeInTheDocument();
  });

  it('shows a machine that needs an update', async () => {
    await open(server([{ ...machinesList.items[0]!, status: 'update_required' }]));
    expect(await screen.findByText('Update required')).toBeInTheDocument();
  });

  it('shows a busy machine with the work it is running', async () => {
    await open(server([{ ...machinesList.items[0]!, status: 'busy', currentRun: { jobId: '1001', kind: 'tracking.run' } }]));
    expect(await screen.findByText('Busy · tracking')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View the run' })).toHaveAttribute('href', '/jobs/1001');
  });

  it('renames a machine after the confirm', async () => {
    const s = server(machinesList.items);
    await open(s);
    await userEvent.click(await screen.findByRole('button', { name: 'Rename' }));
    const dialog = await screen.findByRole('dialog', { name: 'Rename Desk PC' });
    const input = within(dialog).getByLabelText('New name');
    await userEvent.clear(input);
    await userEvent.type(input, 'Workstation');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Rename' }));
    await waitFor(() => expect(s.patches).toEqual([{ id: 'AG01J0000000000000000FIXED', body: { name: 'Workstation' } }]));
    expect(await screen.findByText('Workstation')).toBeInTheDocument();
  });

  it('refuses an empty name', async () => {
    const s = server(machinesList.items);
    await open(s);
    await userEvent.click(await screen.findByRole('button', { name: 'Rename' }));
    const dialog = await screen.findByRole('dialog', { name: 'Rename Desk PC' });
    const input = within(dialog).getByLabelText('New name');
    await userEvent.clear(input);
    expect(within(dialog).getByRole('button', { name: 'Rename' })).toBeDisabled();
    expect(within(dialog).getByText('The name needs 1 to 60 characters.')).toBeInTheDocument();
    expect(s.patches).toHaveLength(0);
  });

  it('removes a machine after the confirm', async () => {
    const s = server(machinesList.items);
    await open(s);
    await userEvent.click(await screen.findByRole('button', { name: 'Remove' }));
    const dialog = await screen.findByRole('dialog', { name: 'Remove Desk PC?' });
    expect(within(dialog).getByText(/Its connector stops working at once/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove machine' }));
    await waitFor(() => expect(s.removed).toEqual(['AG01J0000000000000000FIXED']));
    expect(await screen.findByText(/Run tracking and training on your own NVIDIA GPU, free/)).toBeInTheDocument();
  });

  it('saves which workloads a machine may run', async () => {
    const s = server([{ ...machinesList.items[0]!, allowedKinds: ['tracking.run'] }]);
    await open(s);
    const fieldset = (await screen.findByText('Work it may run')).closest('details')!;
    expect(within(fieldset).getByRole('checkbox', { name: /Tracking/ })).toBeChecked();
    await userEvent.click(within(fieldset).getByRole('checkbox', { name: /Training/ }));
    await waitFor(() =>
      expect(s.patches).toEqual([{ id: 'AG01J0000000000000000FIXED', body: { allowedKinds: ['tracking.run', 'training.run'] } }]),
    );
  });
});

describe('adding a machine', () => {
  it('makes a pairing code with a countdown and copy, then shows the machine when it appears', async () => {
    const s = server([]);
    await open(s);
    // The empty state (with its one Add button) shows once the list has been read.
    await userEvent.click(await screen.findByRole('button', { name: 'Add a machine' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add a machine' });

    // Step 1: the download link (the config does not set one, so it points to the docs).
    expect(within(dialog).getByText('Download the connector')).toBeInTheDocument();

    // Step 2: the code arrives with a countdown and a copy button.
    const code = await within(dialog).findByText('PAIR-1234');
    expect(code).toHaveAttribute('aria-label', 'Pairing code PAIR-1234');
    expect(within(dialog).getByText(/Expires in 5:00/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Copy the pairing code' })).toBeInTheDocument();

    // The command line sits behind a disclosure.
    const summary = within(dialog).getByText('Use the command line instead');
    await userEvent.click(summary);
    expect(within(dialog).getByText('foundry-connector --pair PAIR-1234')).toBeInTheDocument();

    // Step 3: waiting until the machine appears.
    expect(within(dialog).getByText('Waiting for your machine…')).toBeInTheDocument();

    // The machine pairs: the list re-reads on its 3 s timer and the modal turns to "connected".
    s.items = [...machinesList.items];
    expect(await within(dialog).findByText('Desk PC is connected', {}, { timeout: 8000 })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Done' })).toBeInTheDocument();
  }, 20000);

  it('lists every GPU of a machine with its own memory, not a +N', async () => {
    await open(server(machinesTwoGpus.items));
    expect(await screen.findByText('NVIDIA GeForce RTX 5080')).toBeInTheDocument();
    expect(screen.getByText('16 GB · 2 GB free')).toBeInTheDocument();
    expect(screen.getByText('NVIDIA GeForce RTX 3060')).toBeInTheDocument();
    expect(screen.getByText('12 GB · 8 GB free')).toBeInTheDocument();
    expect(screen.queryByText(/\+1/)).not.toBeInTheDocument();
  });

  it('tags a GPU the connector has turned off, and only that one', async () => {
    await open(server(machinesOneGpuOff.items));
    const tags = await screen.findAllByText('Off on this machine');
    expect(tags).toHaveLength(1);
    const offItem = (await screen.findByText('NVIDIA GeForce RTX 3060')).closest('.machines-row-gpu-item') as HTMLElement;
    expect(within(offItem).getByText('Off on this machine')).toBeInTheDocument();
    const onItem = screen.getByText('NVIDIA GeForce RTX 5080').closest('.machines-row-gpu-item') as HTMLElement;
    expect(within(onItem).queryByText('Off on this machine')).not.toBeInTheDocument();
  });
});
