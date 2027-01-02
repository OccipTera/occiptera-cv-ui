import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import machinesList from '@/test/fixtures/machines-list.json';
import machinesTwoGpus from '@/test/fixtures/machines-two-gpus.json';
import machinesOneGpuOff from '@/test/fixtures/machines-one-gpu-off.json';
import machinesEmpty from '@/test/fixtures/machines-empty.json';
import workloads from '@/test/fixtures/compute-workloads.json';
import { json, mockApi, type MockApi } from '@/test/mockApi.ts';
import { renderApp } from '@/test/renderApp.tsx';
import { updateUrl } from './MyMachinesPage.tsx';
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
    const code = { code: 'PAIR-1234', command: 'occiplab-connector pair PAIR-1234', expiresAt: new Date(Date.now() + 5 * 60_000).toISOString() };
    s.pairing.push(code);
    return code;
  });
  return s;
}

async function open(s: Server) {
  await renderApp('/settings/machines', s.mock);
  await screen.findByRole('heading', { level: 1, name: 'Linked Resources' });
}

const DESK = machinesList.items[0]!;
const allKinds = workloads.map((w) => w.kind);

const activityEntry = (over: Record<string, unknown> = {}) => ({
  runId: 'run-1', jobId: '1001', jobName: 'yolo26n', kind: 'training', state: 'RUNNING', percent: 68, ended: false, cancellable: true, ...over,
});

describe('Linked Resources', () => {
  it('shows the empty state with the pitch, the three steps and the needs note', async () => {
    await open(server(machinesEmpty.items));
    expect(await screen.findByText('Track and train on your own NVIDIA GPU, free')).toBeInTheDocument();
    const steps = screen.getByRole('list');
    expect(within(steps).getAllByRole('listitem')).toHaveLength(4);
    expect(within(steps).getByText('Choose Linked Resources when you run')).toBeInTheDocument();
    expect(screen.getByText('Needs an NVIDIA GPU with 6 GB or more, 8 GB for training.')).toBeInTheDocument();
    // No breadcrumb: Linked Resources is not a part of Settings.
    expect(screen.queryByRole('navigation', { name: 'You are here' })).not.toBeInTheDocument();
  });

  it('has Add a machine in the header and on the empty page, and How it works only with an address', async () => {
    await open(server(machinesEmpty.items));
    await screen.findByText('Track and train on your own NVIDIA GPU, free');
    expect(screen.getAllByRole('button', { name: 'Add a machine' })).toHaveLength(2);
    // The test configuration sets no documentation address.
    expect(screen.queryByRole('link', { name: 'How it works' })).not.toBeInTheDocument();
  });

  it('shows a loading state, then an error with Try again when the list cannot be loaded', async () => {
    const s = server([]);
    let fail = true;
    s.mock.on('GET', '/api/v1/compute/machines', () => (fail ? json({ code: 'http.500', detail: 'boom' }, 500) : { items: machinesList.items }));
    await renderApp('/settings/machines', s.mock);
    expect(await screen.findByText('Your machines could not be loaded.', {}, { timeout: 8000 })).toBeInTheDocument();
    fail = false;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { level: 2, name: 'Desk PC' })).toBeInTheDocument();
  });

  it('shows each machine as a card, with the panel about machines beside it', async () => {
    await open(server(machinesList.items));
    const card = await screen.findByRole('region', { name: 'Desk PC' });
    expect(within(card).getByText(/Windows, connector 0\.1\.0/)).toBeInTheDocument();
    expect(within(card).getByText('NVIDIA GeForce RTX 3090')).toBeInTheDocument();
    expect(within(card).getByText('21 GB free of 24')).toBeInTheDocument();
    expect(within(card).getByText('Online')).toBeInTheDocument();
    expect(within(card).getByText('Idle')).toBeInTheDocument();
    const about = screen.getByRole('complementary', { name: 'About linked machines' });
    for (const heading of ['What a machine needs', 'Your data', 'Removing a machine']) {
      expect(within(about).getByRole('heading', { name: heading })).toBeInTheDocument();
    }
    // Hours are left out until the plan and usage page.
    expect(screen.queryByText(/h used/)).not.toBeInTheDocument();
  });

  it('has the one primary button in the header once, and the cards have no Add button', async () => {
    await open(server(machinesList.items));
    await screen.findByRole('region', { name: 'Desk PC' });
    expect(screen.getAllByRole('button', { name: 'Add a machine' })).toHaveLength(1);
  });

  it('says No GPU reported for a machine without a GPU', async () => {
    await open(server([{ ...DESK, gpus: [] }]));
    expect(await screen.findByText('No GPU reported')).toBeInTheDocument();
  });

  it('shows an offline machine with when it was last seen', async () => {
    await open(server([{ ...DESK, online: false, status: 'idle', lastSeenAt: new Date(Date.now() - 2 * 86_400_000).toISOString() }]));
    const card = await screen.findByRole('region', { name: 'Desk PC' });
    expect(within(card).getByText('Offline')).toBeInTheDocument();
    expect(within(card).getByText(/last seen 2 d ago/)).toBeInTheDocument();
    expect(within(card).getByText('Not connected')).toBeInTheDocument();
    // Free memory of an offline machine is not known: the total only.
    expect(within(card).getByText('24 GB')).toBeInTheDocument();
  });

  it('shows a machine the server has never seen', async () => {
    await open(server([{ ...DESK, online: false, status: 'idle', lastSeenAt: null }]));
    const card = await screen.findByRole('region', { name: 'Desk PC' });
    expect(within(card).getByText('Never seen')).toBeInTheDocument();
    expect(within(card).getByText(/never seen$/)).toBeInTheDocument();
  });

  it('shows a paused machine', async () => {
    await open(server([{ ...DESK, status: 'paused' }]));
    const card = await screen.findByRole('region', { name: 'Desk PC' });
    expect(within(card).getAllByText('Paused').length).toBeGreaterThan(0);
  });

  it('shows a machine that needs an update, with the download for its system', async () => {
    const s = server([
      { ...DESK, status: 'update_required' },
      { ...DESK, machineId: 'AG-LINUX', name: 'lab-linux-01', os: 'linux', online: false, status: 'update_required' },
    ]);
    await open(s);
    const windows = await screen.findByRole('region', { name: 'Desk PC' });
    expect(within(windows).getByText('Update needed')).toBeInTheDocument();
    expect(within(windows).getByText(/too old to take new runs/)).toBeInTheDocument();
    // The test configuration sets no download address, so no button is offered rather than a wrong one.
    expect(within(windows).queryByRole('link', { name: /Download the update/ })).not.toBeInTheDocument();
  });

  it('picks the Linux address for a Linux machine and the Windows one for the others', () => {
    const config = { connectorDownloadUrl: 'https://x.test/win.msi', connectorLinuxDownloadUrl: 'https://x.test/linux.deb' };
    expect(updateUrl({ ...DESK, os: 'linux' }, config)).toBe('https://x.test/linux.deb');
    expect(updateUrl({ ...DESK, os: 'windows' }, config)).toBe('https://x.test/win.msi');
    // A Linux machine is never sent the Windows installer.
    expect(updateUrl({ ...DESK, os: 'linux' }, { connectorDownloadUrl: 'https://x.test/win.msi' })).toBeUndefined();
  });

  it('shows a busy machine once, with the run from the activity list by its id', async () => {
    const s = server([{ ...DESK, status: 'busy', currentRun: { jobId: '1001', kind: 'training.run', runId: 'run-1' } }]);
    s.mock.on('GET', '/api/v1/me/activity', () => ({ items: [activityEntry()] }));
    await open(s);
    const card = await screen.findByRole('region', { name: 'Desk PC' });
    expect(within(card).getByText('Busy')).toBeInTheDocument();
    const link = await within(card).findByRole('link', { name: 'Training yolo26n, 68%' });
    expect(link).toHaveAttribute('href', '/jobs/1001');
    // The API names no GPU for the run, so it is not put under one.
    expect(within(card).queryByText('Idle')).not.toBeInTheDocument();
  });

  it('leaves the name and percent out when no activity matches the run', async () => {
    const s = server([{ ...DESK, status: 'busy', currentRun: { jobId: '1001', kind: 'training.run', runId: 'other' } }]);
    s.mock.on('GET', '/api/v1/me/activity', () => ({ items: [activityEntry()] }));
    await open(s);
    expect(await screen.findByRole('link', { name: 'Training' })).toHaveAttribute('href', '/jobs/1001');
    expect(screen.queryByText(/yolo26n/)).not.toBeInTheDocument();
    expect(screen.queryByText(/68%/)).not.toBeInTheDocument();
  });

  it('puts the run under its GPU when the API names the GPU', async () => {
    const gpus = [
      { name: 'NVIDIA GeForce RTX 5080', vramMb: 16384, freeVramMb: 13000, deviceId: 'GPU-A' },
      { name: 'NVIDIA GeForce RTX 3090', vramMb: 24576, freeVramMb: 9000, deviceId: 'GPU-B' },
    ];
    const s = server([{ ...DESK, status: 'busy', gpus, currentRun: { jobId: '1001', kind: 'training.run', runId: 'run-1', deviceId: 'GPU-B' } }]);
    s.mock.on('GET', '/api/v1/me/activity', () => ({ items: [activityEntry()] }));
    await open(s);
    const busy = (await screen.findByText('NVIDIA GeForce RTX 3090')).closest('.machines-gpu') as HTMLElement;
    expect(within(busy).getByRole('link', { name: 'Training yolo26n, 68%' })).toBeInTheDocument();
    const other = screen.getByText('NVIDIA GeForce RTX 5080').closest('.machines-gpu') as HTMLElement;
    expect(within(other).getByText('Idle')).toBeInTheDocument();
  });

  it('renames a machine from its small dialog', async () => {
    const s = server(machinesList.items);
    await open(s);
    await userEvent.click(await screen.findByRole('button', { name: 'Rename Desk PC' }));
    const dialog = await screen.findByRole('dialog', { name: 'Rename Desk PC' });
    const input = within(dialog).getByLabelText('New name');
    await userEvent.clear(input);
    await userEvent.type(input, 'Workstation');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Rename' }));
    await waitFor(() => expect(s.patches).toEqual([{ id: 'AG01J0000000000000000FIXED', body: { name: 'Workstation' } }]));
    expect(await screen.findByRole('heading', { level: 2, name: 'Workstation' })).toBeInTheDocument();
  });

  it('refuses a name of no characters', async () => {
    const s = server(machinesList.items);
    await open(s);
    await userEvent.click(await screen.findByRole('button', { name: 'Rename Desk PC' }));
    const dialog = await screen.findByRole('dialog', { name: 'Rename Desk PC' });
    const input = within(dialog).getByLabelText('New name');
    await userEvent.clear(input);
    expect(within(dialog).getByRole('button', { name: 'Rename' })).toBeDisabled();
    expect(within(dialog).getByText('The name needs 1 to 60 characters.')).toBeInTheDocument();
    expect(s.patches).toHaveLength(0);
  });

  it('removes a machine after the confirm, and says it must be paired again', async () => {
    const s = server(machinesList.items);
    await open(s);
    await userEvent.click(await screen.findByRole('button', { name: 'Remove Desk PC' }));
    const dialog = await screen.findByRole('dialog', { name: 'Remove this machine?' });
    expect(within(dialog).getByText('Desk PC')).toBeInTheDocument();
    expect(within(dialog).getByText('To use the machine again, pair it with a new code.')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove machine' }));
    await waitFor(() => expect(s.removed).toEqual(['AG01J0000000000000000FIXED']));
    expect(await screen.findByText('Track and train on your own NVIDIA GPU, free')).toBeInTheDocument();
  });

  it('names the run that will end when a machine that is working is removed', async () => {
    const s = server([{ ...DESK, status: 'busy', currentRun: { jobId: '1001', kind: 'training.run', runId: 'run-1' } }]);
    s.mock.on('GET', '/api/v1/me/activity', () => ({ items: [activityEntry()] }));
    await open(s);
    await screen.findByRole('link', { name: 'Training yolo26n, 68%' });
    await userEvent.click(screen.getByRole('button', { name: 'Remove Desk PC' }));
    const dialog = await screen.findByRole('dialog', { name: 'Remove this machine?' });
    expect(dialog).toHaveTextContent('Desk PC is running training yolo26n. That run ends when the machine next checks in');
  });

  it('shows a box for every kind of work the server lists, each with what it needs', async () => {
    await open(server([{ ...DESK, allowedKinds: ['tracking.run'] }]));
    const group = await screen.findByRole('group', { name: 'Work Desk PC may run' });
    const boxes = within(group).getAllByRole('checkbox');
    expect(boxes).toHaveLength(allKinds.length);
    expect(within(group).getByRole('checkbox', { name: 'Tracking on Desk PC' })).toBeChecked();
    const exportBox = within(group).getByRole('checkbox', { name: 'Model export on Desk PC' });
    expect(exportBox).not.toBeChecked();
    expect(exportBox).toHaveAccessibleDescription('Needs a Windows machine with the connector');
  });

  it('saves which kinds of work a machine may run', async () => {
    const s = server([{ ...DESK, allowedKinds: ['tracking.run'] }]);
    await open(s);
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Training on Desk PC' }));
    await waitFor(() => expect(s.patches).toEqual([{ id: 'AG01J0000000000000000FIXED', body: { allowedKinds: ['tracking.run', 'training.run'] } }]));
    expect(await screen.findByRole('checkbox', { name: 'Training on Desk PC' })).toBeChecked();
  });

  it('puts a box back and says so when the save fails', async () => {
    const s = server([{ ...DESK, allowedKinds: ['tracking.run'] }]);
    s.mock.on('PATCH', '/api/v1/compute/machines/:id', () => json({ code: 'http.500', detail: 'boom' }, 500));
    await open(s);
    const box = await screen.findByRole('checkbox', { name: 'Training on Desk PC' });
    await userEvent.click(box);
    expect(await screen.findByText(/Your choice could not be saved/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Training on Desk PC' })).not.toBeChecked());
  });

  it('can be used by keyboard: the boxes take focus and Space turns one on', async () => {
    const s = server([{ ...DESK, allowedKinds: [] }]);
    await open(s);
    const box = await screen.findByRole('checkbox', { name: 'Tracking on Desk PC' });
    box.focus();
    expect(box).toHaveFocus();
    await userEvent.keyboard(' ');
    await waitFor(() => expect(s.patches).toEqual([{ id: 'AG01J0000000000000000FIXED', body: { allowedKinds: ['tracking.run'] } }]));
  });
});

describe('adding a machine', () => {
  it('makes a pairing code with a countdown and copy, then shows the machine when it appears', async () => {
    const s = server([]);
    await open(s);
    // The empty state (with its one Add button) shows once the list has been read.
    await userEvent.click((await screen.findAllByRole('button', { name: 'Add a machine' }))[0]!);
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
    expect(within(dialog).getByText('occiplab-connector pair PAIR-1234')).toBeInTheDocument();

    // Step 3: waiting until the machine appears.
    expect(within(dialog).getByText('Wait for it here')).toBeInTheDocument();
    expect(within(dialog).getByText('Waiting')).toBeInTheDocument();

    // The machine pairs: the list re-reads on its 3 s timer and the modal turns to "connected".
    s.items = [...machinesList.items];
    expect(await within(dialog).findByText('Desk PC is connected', {}, { timeout: 8000 })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Done' })).toBeInTheDocument();
  }, 20000);

  it('lists every GPU of a machine with its own memory, not a +N', async () => {
    await open(server(machinesTwoGpus.items));
    expect(await screen.findByText('NVIDIA GeForce RTX 5080')).toBeInTheDocument();
    expect(screen.getByText('2 GB free of 16')).toBeInTheDocument();
    expect(screen.getByText('NVIDIA GeForce RTX 3060')).toBeInTheDocument();
    expect(screen.getByText('8 GB free of 12')).toBeInTheDocument();
    expect(screen.queryByText(/\+1/)).not.toBeInTheDocument();
  });

  it('tags a GPU the connector has turned off, and only that one', async () => {
    await open(server(machinesOneGpuOff.items));
    const tags = await screen.findAllByText('Off on this machine');
    expect(tags).toHaveLength(1);
    const offItem = (await screen.findByText('NVIDIA GeForce RTX 3060')).closest('.machines-gpu') as HTMLElement;
    expect(within(offItem).getByText('Off on this machine')).toBeInTheDocument();
    const onItem = screen.getByText('NVIDIA GeForce RTX 5080').closest('.machines-gpu') as HTMLElement;
    expect(within(onItem).queryByText('Off on this machine')).not.toBeInTheDocument();
  });
});

describe('the add and rename dialogs in detail', () => {
  const openAdd = async (s: Server, extra: Parameters<typeof renderApp>[2] = {}) => {
    await renderApp('/settings/machines', s.mock, extra);
    await userEvent.click((await screen.findAllByRole('button', { name: 'Add a machine' }))[0]!);
    return screen.findByRole('dialog', { name: 'Add a machine' });
  };

  it('does not put the countdown in a live region, so it is not read out each second', async () => {
    const dialog = await openAdd(server([]));
    const countdown = await within(dialog).findByText(/Expires in/);
    expect(countdown.closest('[aria-live], [role="status"], [role="alert"]')).toBeNull();
  });

  it('says the code expired and makes a new one', async () => {
    const s = server([]);
    let calls = 0;
    s.mock.on('POST', '/api/v1/compute/pairing-codes', () => {
      calls += 1;
      return { code: `PAIR-${calls}`, command: `occiplab-connector pair PAIR-${calls}`, expiresAt: new Date(Date.now() + (calls === 1 ? -1000 : 300_000)).toISOString() };
    });
    const dialog = await openAdd(s);
    expect(await within(dialog).findByText('This code expired')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'New code' }));
    expect(await within(dialog).findByText('PAIR-2')).toBeInTheDocument();
    expect(within(dialog).queryByText('This code expired')).not.toBeInTheDocument();
  });

  it('says the code could not be made and tries again', async () => {
    const s = server([]);
    let calls = 0;
    s.mock.on('POST', '/api/v1/compute/pairing-codes', () => {
      calls += 1;
      if (calls === 1) return json({ title: 'Down', status: 500 }, 500);
      return { code: 'PAIR-9', command: 'occiplab-connector pair PAIR-9', expiresAt: new Date(Date.now() + 300_000).toISOString() };
    });
    const dialog = await openAdd(s);
    expect(await within(dialog).findByText('The code could not be made.')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Try again' }));
    expect(await within(dialog).findByText('PAIR-9')).toBeInTheDocument();
  });

  it('offers the Windows download first and the Linux one beside it, with the command line shut', async () => {
    const config = { connectorDownloadUrl: 'https://x.test/win.msi', connectorLinuxDownloadUrl: 'https://x.test/linux.deb' };
    const dialog = await openAdd(server([]), { config: { apiBaseUrl: 'http://api.test', ...config } });
    expect(within(dialog).getByRole('link', { name: /Download for Windows/ })).toHaveAttribute('href', 'https://x.test/win.msi');
    expect(within(dialog).getByRole('link', { name: 'Linux' })).toHaveAttribute('href', 'https://x.test/linux.deb');
    await within(dialog).findByText('PAIR-1234');
    expect(dialog.querySelector('details')).not.toHaveAttribute('open');
  });

  it('opens the command line by itself on Linux', async () => {
    const agent = vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (X11; Linux x86_64)');
    try {
      const dialog = await openAdd(server([]));
      await within(dialog).findByText('PAIR-1234');
      expect(dialog.querySelector('details')).toHaveAttribute('open');
      expect(within(dialog).getByText('occiplab-connector pair PAIR-1234')).toBeVisible();
    } finally {
      agent.mockRestore();
    }
  });

  it('never logs or keeps the pairing code', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => undefined));
    localStorage.clear();
    sessionStorage.clear();
    try {
      const dialog = await openAdd(server([]));
      await within(dialog).findByText('PAIR-1234');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
      for (const spy of spies) expect(JSON.stringify(spy.mock.calls)).not.toContain('PAIR-1234');
      expect(JSON.stringify({ ...localStorage })).not.toContain('PAIR-1234');
      expect(JSON.stringify({ ...sessionStorage })).not.toContain('PAIR-1234');
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });

  it('refuses a name of spaces only, takes 60 characters and marks the box', async () => {
    const s = server(machinesList.items);
    await open(s);
    await userEvent.click(await screen.findByRole('button', { name: 'Rename Desk PC' }));
    const dialog = await screen.findByRole('dialog', { name: 'Rename Desk PC' });
    const input = within(dialog).getByLabelText('New name');
    expect(input).toHaveAttribute('maxlength', '60');
    await userEvent.clear(input);
    await userEvent.type(input, '   ');
    expect(within(dialog).getByRole('button', { name: 'Rename' })).toBeDisabled();
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('The name needs 1 to 60 characters.');
    await userEvent.clear(input);
    await userEvent.type(input, 'x'.repeat(70));
    expect(input).toHaveValue('x'.repeat(60));
    expect(within(dialog).getByRole('button', { name: 'Rename' })).toBeEnabled();
  });
});
