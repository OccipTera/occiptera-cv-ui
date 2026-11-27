import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { createQueryClient } from '@/app/queryClient.ts';
import { ServicesProvider, type Services } from '@/app/services.tsx';
import { noAuth } from '@/shared/api/auth.ts';
import { createApi } from '@/shared/api/client.ts';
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
function Picker({ kind = 'tracking.run' }: { kind?: string }) {
  const [value, setValue] = useState('cloud');
  return <ComputeTargetPicker kind={kind} value={value} onChange={setValue} />;
}

function mount(s: Server) {
  const api = createApi({ baseUrl: 'http://api.test', fetch: s.mock.fetch as typeof fetch });
  const services: Services = { api, config: { apiBaseUrl: 'http://api.test' }, auth: noAuth, session: null };
  const queryClient = createQueryClient();
  queryClient.setDefaultOptions({ queries: { retry: false, staleTime: 0 } });
  return render(
    <ServicesProvider services={services}>
      <QueryClientProvider client={queryClient}>
        <Picker />
      </QueryClientProvider>
    </ServicesProvider>,
  );
}

describe('the where-to-run picker', () => {
  it('shows the cloud and the machine as radio cards', async () => {
    mount(server());
    // The machine card only exists once the targets have loaded (while loading the picker shows a placeholder).
    const group = await screen.findByRole('radio', { name: /My machine: Desk PC/ });
    expect(within(group.closest('.radio-cards')!).getByRole('radio', { name: /Cloud GPU/ })).toBeInTheDocument();
  });

  it('remembers the choice on the server when it changes', async () => {
    const s = server();
    mount(s);
    const machine = await screen.findByRole('radio', { name: /My machine: Desk PC/ });
    await userEvent.click(machine);
    await waitFor(() => expect(s.patches).toEqual([{ computeTargets: { 'tracking.run': 'machine:AG01J0000000000000000FIXED' } }]));
  });

  it('shows the reason an unavailable machine is disabled', async () => {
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
    const machine = await screen.findByRole('radio', { name: /My machine: Desk PC/ });
    expect(machine).toBeDisabled();
    expect(screen.getByText('Desk PC is offline')).toBeInTheDocument();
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
    await screen.findByRole('radio', { name: /My machine: Desk PC/ });
    expect(screen.getByText(/Not enough free GPU memory on Desk PC/)).toBeInTheDocument();
  });

  it('offers any of my machines when there is more than one', async () => {
    const s = server({
      targets: {
        default: 'cloud',
        targets: [
          { type: 'cloud', available: true },
          { type: 'machine', machineId: 'AG01', name: 'Desk PC', available: true },
          { type: 'machine', machineId: 'AG02', name: 'Studio', available: true },
        ],
      },
    });
    mount(s);
    // "Studio" only exists once the targets have loaded, so it settles the loading placeholder.
    await screen.findByRole('radio', { name: /Studio/ });
    expect(screen.getByRole('radio', { name: /Any of my machines/ })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Desk PC/ })).toBeInTheDocument();
  });
});
