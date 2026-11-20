/**
 * The app against real API responses. The fixtures are generated from the backend by
 * backend/foundry_api/tests/test_web_contract_fixtures.py (and checked there for drift),
 * so these tests break when the API and the app stop agreeing, not when a hand-written
 * mock is out of date.
 */
import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ApiError, errorFromResponse } from '@/shared/api/problem.ts';
import { json, mockApi } from './mockApi.ts';
import { renderApp } from './renderApp.tsx';
import jobsList from './fixtures/jobs-list.json';
import notFound from './fixtures/problem-not-found.json';
import workspaceFixture from './fixtures/job-workspace-annotated.json';

describe('against real API responses', () => {
  it('lists the jobs the server sends: finished, running with progress, and a draft', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/jobs', () => jobsList);
    await renderApp('/jobs', mock);

    const done = await screen.findByRole('article', { name: 'clip-1001' });
    expect(within(done).getByText('Completed')).toBeInTheDocument();
    expect(within(done).queryByRole('progressbar')).toBeNull();

    const running = screen.getByRole('article', { name: 'clip-1002' });
    expect(within(running).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '42');
    expect(within(running).getByText('Tracking 42%')).toBeInTheDocument();

    // A draft shows as a draft even though the server's status field says QUEUED.
    expect(within(screen.getByRole('article', { name: 'clip-1003' })).getByText('Draft')).toBeInTheDocument();
  });

  it('opens a job whose details use the server field names, and applies its workflow', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/jobs/:id', () => workspaceFixture);
    const { router } = await renderApp('/jobs/1001/review', mock);
    // The job record has job_id / video_file; the heading still finds the file name.
    expect(await screen.findByText('Job#1001')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/jobs/1001/review');
    // The server says this job has a tracked object, so Track and Review are open.
    const strip = screen.getByRole('navigation', { name: 'Workflow steps' });
    expect(within(strip).getByRole('button', { name: /Track & fix/ })).not.toHaveAttribute('aria-disabled');
    expect(within(strip).getByRole('button', { name: /Review/ })).not.toHaveAttribute('aria-disabled');
  });

  it('reads the error body the server sends for a missing job', async () => {
    const error = await errorFromResponse(json(notFound, 404));
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 404, code: 'job.not_found', traceId: 'trace-id' });
  });
});
