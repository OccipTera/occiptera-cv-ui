import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createQueryClient } from '@/app/queryClient.ts';
import { ServicesProvider, type Services } from '@/app/services.tsx';
import { noAuth } from '@/shared/api/auth.ts';
import { createApi } from '@/shared/api/client.ts';
import { json, mockApi, type MockApi } from '@/test/mockApi.ts';
import { RunPlacementStatus } from './RunPlacementStatus.tsx';
import type { Placement, Waiting } from './types.ts';

const placement: Placement = { type: 'machine', machineId: 'AG01', machineName: 'Desk PC', requested: 'AG01' };

interface Run {
  runId: string;
  state: string;
  placement?: Placement | null;
  waiting?: Waiting | null;
  queuePosition?: number | null;
}

interface Server {
  mock: MockApi;
  retargets: Array<{ jobId: string; runId: string; body: unknown }>;
  retargetResponse: () => ReturnType<typeof json>;
}

function server(over: { retargetResponse?: () => ReturnType<typeof json> } = {}): Server {
  const mock = mockApi();
  const s: Server = {
    mock,
    retargets: [],
    retargetResponse: over.retargetResponse ?? (() => json({ runId: '01RUN', state: 'QUEUED' })),
  };
  mock.on('POST', '/api/v1/jobs/:jobId/runs/:runId/retarget', async (request, params) => {
    s.retargets.push({ jobId: params.jobId!, runId: params.runId!, body: await request.json() });
    return s.retargetResponse();
  });
  return s;
}

function mount(s: Server, run: Run, onCancel?: (runId: string) => void) {
  const api = createApi({ baseUrl: 'http://api.test', fetch: s.mock.fetch as typeof fetch });
  const services: Services = { api, config: { apiBaseUrl: 'http://api.test' }, auth: noAuth, session: null };
  const queryClient = createQueryClient();
  queryClient.setDefaultOptions({ queries: { retry: false, staleTime: 0 } });
  return render(
    <ServicesProvider services={services}>
      <QueryClientProvider client={queryClient}>
        <RunPlacementStatus jobId="1001" run={run} title="Tracking" onCancel={onCancel} cancelling={false} />
      </QueryClientProvider>
    </ServicesProvider>,
  );
}

describe('the run placement line', () => {
  it('shows nothing for a cloud run', () => {
    const s = server();
    const { container } = mount(s, { runId: '01RUN', state: 'RUNNING', placement: null });
    expect(container.querySelector('.run-placement')).toBeNull();
  });

  it('says it is waiting for an offline machine', () => {
    const s = server();
    mount(s, { runId: '01RUN', state: 'QUEUED', placement, waiting: { reason: 'offline', since: null } });
    expect(screen.getByText('Waiting for Desk PC')).toBeInTheDocument();
    expect(screen.getByText(/It starts as soon as Desk PC is back online/)).toBeInTheDocument();
  });

  it('says it is waiting for a busy machine', () => {
    const s = server();
    mount(s, { runId: '01RUN', state: 'QUEUED', placement, waiting: { reason: 'busy', since: null } });
    expect(screen.getByText('Waiting for Desk PC')).toBeInTheDocument();
    expect(screen.getByText('Busy with another run.')).toBeInTheDocument();
  });

  it('says it is waiting for an offline machine under the new reason name', () => {
    const s = server();
    mount(s, { runId: '01RUN', state: 'QUEUED', placement, waiting: { reason: 'machine_offline', since: null } });
    expect(screen.getByText('Waiting for Desk PC')).toBeInTheDocument();
    expect(screen.getByText(/It starts as soon as Desk PC is back online/)).toBeInTheDocument();
  });

  it('says it is waiting for a busy machine under the new reason name', () => {
    const s = server();
    mount(s, { runId: '01RUN', state: 'QUEUED', placement, waiting: { reason: 'machine_busy', since: null } });
    expect(screen.getByText('Waiting for Desk PC')).toBeInTheDocument();
    expect(screen.getByText('Busy with another run.')).toBeInTheDocument();
  });

  it('says it is waiting for a busy or turned-off GPU', () => {
    const s = server();
    mount(s, { runId: '01RUN', state: 'QUEUED', placement: { ...placement, deviceId: 'GPU-0', deviceName: 'RTX 3090' }, waiting: { reason: 'device_unavailable', since: null } });
    expect(screen.getByText('Waiting for RTX 3090 on Desk PC')).toBeInTheDocument();
    expect(screen.getByText('That GPU is busy or turned off. The run starts when it is free.')).toBeInTheDocument();
  });

  it('falls back to "the GPU" when the run does not name the device', () => {
    const s = server();
    mount(s, { runId: '01RUN', state: 'QUEUED', placement, waiting: { reason: 'device_unavailable', since: null } });
    expect(screen.getByText('Waiting for the GPU on Desk PC')).toBeInTheDocument();
    expect(screen.getByText('That GPU is busy or turned off. The run starts when it is free.')).toBeInTheDocument();
  });

  it('says it is starting while the machine is preparing', () => {
    const s = server();
    mount(s, { runId: '01RUN', state: 'QUEUED', placement, waiting: { reason: 'machine_preparing', since: null } });
    expect(screen.getByText('Starting on Desk PC…')).toBeInTheDocument();
  });

  it('says it is waiting for free GPU memory', () => {
    const s = server();
    mount(s, { runId: '01RUN', state: 'QUEUED', placement, waiting: { reason: 'not_enough_vram', since: null } });
    expect(screen.getByText('Waiting for free GPU memory on Desk PC')).toBeInTheDocument();
    expect(screen.getByText(/Close other GPU programs, or run it in the cloud/)).toBeInTheDocument();
  });

  it('says it is starting while the machine is preparing', () => {
    const s = server();
    mount(s, { runId: '01RUN', state: 'QUEUED', placement, waiting: { reason: 'queued', since: null } });
    expect(screen.getByText('Starting on Desk PC…')).toBeInTheDocument();
  });

  it('says where it is running once it has started', () => {
    const s = server();
    mount(s, { runId: '01RUN', state: 'RUNNING', placement, waiting: null });
    expect(screen.getByText('on Desk PC')).toBeInTheDocument();
    // No waiting actions while it runs.
    expect(screen.queryByRole('button', { name: 'Run in the cloud instead' })).toBeNull();
  });

  it('offers to run in the cloud and to cancel while it waits', () => {
    const s = server();
    const cancelled: string[] = [];
    mount(s, { runId: '01RUN', state: 'QUEUED', placement, waiting: { reason: 'offline', since: null } }, (runId) => cancelled.push(runId));
    expect(screen.getByRole('button', { name: 'Run in the cloud instead' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    void cancelled;
  });

  it('moves the run to the cloud and says so', async () => {
    const s = server();
    mount(s, { runId: '01RUN', state: 'QUEUED', placement, waiting: { reason: 'offline', since: null } });
    await userEvent.click(screen.getByRole('button', { name: 'Run in the cloud instead' }));
    await waitFor(() => expect(s.retargets).toEqual([{ jobId: '1001', runId: '01RUN', body: { target: { type: 'cloud' } } }]));
    expect(await screen.findByText('Tracking moves to the cloud.')).toBeInTheDocument();
  });

  it('says the machine just started it when the move is too late', async () => {
    const s = server({ retargetResponse: () => json({ code: 'compute.retarget_conflict', detail: 'The machine has started the run.' }, 409) });
    mount(s, { runId: '01RUN', state: 'QUEUED', placement, waiting: { reason: 'offline', since: null } });
    await userEvent.click(screen.getByRole('button', { name: 'Run in the cloud instead' }));
    expect(await screen.findByText('Desk PC has just started it. It keeps running there.')).toBeInTheDocument();
  });

  it('keeps the run waiting when the cloud limit applies', async () => {
    const s = server({ retargetResponse: () => json({ code: 'dispatch.run_limit', detail: 'You have reached your cloud run limit.' }, 409) });
    mount(s, { runId: '01RUN', state: 'QUEUED', placement, waiting: { reason: 'offline', since: null } });
    await userEvent.click(screen.getByRole('button', { name: 'Run in the cloud instead' }));
    const note = await screen.findByRole('alert');
    expect(note).toHaveTextContent(/cloud run limit/);
  });
});
