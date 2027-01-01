import { render, screen } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { createQueryClient } from '@/app/queryClient.ts';
import { ServicesProvider, type Services } from '@/app/services.tsx';
import { noAuth } from '@/shared/api/auth.ts';
import { createApi } from '@/shared/api/client.ts';
import { mockApi } from '@/test/mockApi.ts';
import { useMachineLine } from './useMachineLine.ts';

const gpu = (name: string) => ({ name, vramMb: 24576, freeVramMb: 20000, disabled: false });
const machine = (gpus: string[], kind: Kind) => ({
  machineId: 'm1', name: 'Desk PC', os: 'windows', connectorVersion: '1.0.0', online: true, status: 'busy', lastSeenAt: null,
  gpus: gpus.map(gpu), currentRun: { jobId: 'J1', kind: `${kind}.run` }, allowedKinds: [`${kind}.run`],
});
type Kind = 'tracking' | 'training';
const runOf = (kind: Kind) => ({ runId: 'r1', jobId: 'J1', kind, state: 'RUNNING', percent: 10, ended: false, cancellable: true });

function Line() {
  return <p data-testid="line">{useMachineLine('J1') ?? 'none'}</p>;
}

async function lineFor(gpus: string[], deviceName: string | null, kind: Kind = 'tracking') {
  const run = runOf(kind);
  const mock = mockApi();
  mock.on('GET', '/api/v1/compute/machines', () => ({ items: [machine(gpus, kind)] }));
  mock.on('GET', '/api/v1/jobs/:id/runs', () => ({ items: [run] }));
  const withPlacement = () => ({
    ...run,
    placement: { type: 'machine', machineId: 'm1', machineName: 'Desk PC', deviceId: deviceName ? 'gpu-1' : null, deviceName, requested: deviceName ? 'device' : 'any' },
  });
  mock.on('GET', '/api/v1/jobs/:id/tracking-runs/:runId', withPlacement);
  mock.on('GET', '/api/v1/training-runs/:runId', withPlacement);
  const api = createApi({ baseUrl: 'http://api.test', fetch: mock.fetch as typeof fetch });
  const services: Services = { api, config: { apiBaseUrl: 'http://api.test' }, auth: noAuth, session: null };
  render(
    <ServicesProvider services={services}>
      <QueryClientProvider client={createQueryClient()}>
        <Line />
      </QueryClientProvider>
    </ServicesProvider>,
  );
  // The machine name appears first; give the placement read time to land before reading the final text.
  await screen.findByText(/Running on Desk PC/);
  await new Promise((resolve) => setTimeout(resolve, 100));
  return screen.getByTestId('line').textContent;
}

describe('the machine line', () => {
  it('names the GPU the run was placed on, not the first the machine reports', async () => {
    expect(await lineFor(['RTX 3090', 'RTX 4070'], 'RTX 4070')).toBe('Running on Desk PC (RTX 4070)');
  });

  it('names the pinned GPU of a training run (machine kind training.run, run kind training)', async () => {
    expect(await lineFor(['RTX 3090', 'RTX 4070'], 'RTX 4070', 'training')).toBe('Running on Desk PC (RTX 4070)');
  });

  it('names no GPU when the run is not pinned and the machine has several', async () => {
    expect(await lineFor(['RTX 3090', 'RTX 4070'], null)).toBe('Running on Desk PC');
  });

  it('names the only GPU of a one-GPU machine', async () => {
    expect(await lineFor(['RTX 3090'], null)).toBe('Running on Desk PC (RTX 3090)');
  });
});
