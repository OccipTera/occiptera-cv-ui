import { render, screen } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { describe, expect, it } from 'vitest';
import { createQueryClient } from '@/app/queryClient.ts';
import type { Notification } from './queries.ts';
import { KindIcon, openLink } from './registry.tsx';

const source = (over: Record<string, string | null> = {}) => ({
  jobId: '1002',
  datasetId: 'ds_1',
  versionId: 'dsv_2',
  runId: 'R1',
  ...over,
});

/** Every kind the registry knows, with the ids it needs. */
const WITH_IDS: Record<string, ReturnType<typeof source>> = {
  'publish.completed': source(),
  'publish.failed': source({ datasetId: null, versionId: null }),
  'tracking.completed': source({ datasetId: null, versionId: null, runId: null }),
  'tracking.failed': source({ datasetId: null, versionId: null, runId: null }),
  'reanchor.completed': source({ datasetId: null, versionId: null, runId: null }),
  'reanchor.failed': source({ datasetId: null, versionId: null, runId: null }),
  'quality.completed': source({ datasetId: null, versionId: null, runId: null }),
  'quality.failed': source({ datasetId: null, versionId: null, runId: null }),
  'training.completed': source({ jobId: null, datasetId: null, versionId: null }),
  'training.failed': source({ jobId: null, runId: null }),
  'model-export.completed': source({ jobId: null, datasetId: null, versionId: null }),
  'model-export.failed': source({ jobId: null, datasetId: null, versionId: null }),
  'model-evaluation.completed': source({ jobId: null, runId: null, evaluationId: 'ev_0123456789abcdef' }),
  'model-evaluation.failed': source({ jobId: null, runId: null, evaluationId: 'ev_0123456789abcdef' }),
  'model-prediction.completed': source({ jobId: null, datasetId: null, versionId: null, predictionId: 'pred_0123456789abcdef' }),
  'model-prediction.failed': source({ jobId: null, datasetId: null, versionId: null, predictionId: 'pred_0123456789abcdef' }),
  'export.completed': source({ jobId: null, runId: null }),
  'export.failed': source({ jobId: null, runId: null }),
  'upload.completed': source({ datasetId: null, versionId: null, runId: null }),
  // A failed upload links to the jobs list, so it needs no ids at all.
  'upload.failed': source({ jobId: null, datasetId: null, versionId: null, runId: null }),
};

/** Where each kind goes when it has the ids it needs. */
const HREF: Record<string, string> = {
  'publish.completed': '/datasets/ds_1?version=dsv_2',
  'publish.failed': '/jobs/1002/review?publish=true',
  'tracking.completed': '/jobs/1002/track',
  'tracking.failed': '/jobs/1002/track',
  'reanchor.completed': '/jobs/1002/review?filter=flagged',
  'reanchor.failed': '/jobs/1002/review?filter=flagged',
  'quality.completed': '/jobs/1002/review?filter=flagged',
  'quality.failed': '/jobs/1002/review',
  'training.completed': '/models/R1',
  'training.failed': '/datasets/ds_1/dsv_2/train',
  'model-export.completed': '/models/R1',
  'model-export.failed': '/models/R1',
  'model-evaluation.completed': '/datasets/ds_1/dsv_2/evaluate-model?evaluation=ev_0123456789abcdef',
  'model-evaluation.failed': '/datasets/ds_1/dsv_2/evaluate-model?evaluation=ev_0123456789abcdef',
  'model-prediction.completed': '/models/R1/try?prediction=pred_0123456789abcdef',
  'model-prediction.failed': '/models/R1/try?prediction=pred_0123456789abcdef',
  'export.completed': '/tools/export?dataset=ds_1&version=dsv_2',
  'export.failed': '/tools/export?dataset=ds_1&version=dsv_2',
  'upload.completed': '/jobs/1002/annotate',
  'upload.failed': '/jobs',
};

/** The registry's links are router links, so they are read inside a router. */
async function renderInRouter(node: React.ReactNode) {
  const queryClient = createQueryClient();
  const root = createRootRoute({ component: () => <>{node}</> });
  const route = createRoute({ getParentRoute: () => root, path: '/', component: () => <>{node}</> });
  const tree = root.addChildren([route]);
  const history = createMemoryHistory({ initialEntries: ['/'] });
  const router = createRouter({ routeTree: tree, history });
  await router.load();
  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

describe('the registry', () => {
  for (const type of Object.keys(WITH_IDS)) {
    it(`renders a link to ${HREF[type]} for ${type} with the ids it needs`, async () => {
      const notification: Pick<Notification, 'type' | 'source'> = { type, source: WITH_IDS[type] };
      await renderInRouter(<div>{openLink(notification, <span>the row</span>, () => undefined)}</div>);
      const link = screen.getByRole('link');
      expect(link).toHaveAttribute('href', HREF[type]);
      expect(link).toHaveTextContent('the row');
    });
  }

  it('opens the named training session from a failed-training notification that carries its run', async () => {
    await renderInRouter(<div>{openLink({ type: 'training.failed', source: { ...WITH_IDS['training.failed'], runId: 'R7' } }, <span>the row</span>, () => undefined)}</div>);
    expect(screen.getByRole('link')).toHaveAttribute('href', '/datasets/ds_1/dsv_2/train?run=R7');
  });

  it('renders no link for a type it does not know', () => {
    const notification: Pick<Notification, 'type' | 'source'> = { type: 'mystery.thing', source: source() };
    expect(openLink(notification, <span>the row</span>, () => undefined)).toBeNull();
  });

  it('renders no link when a known type is missing the ids it needs', () => {
    const none = { jobId: null, datasetId: null, versionId: null, runId: null };
    expect(openLink({ type: 'publish.completed', source: none }, <span>x</span>, () => undefined)).toBeNull();
    expect(openLink({ type: 'tracking.completed', source: none }, <span>x</span>, () => undefined)).toBeNull();
    expect(openLink({ type: 'training.completed', source: none }, <span>x</span>, () => undefined)).toBeNull();
    expect(openLink({ type: 'export.completed', source: none }, <span>x</span>, () => undefined)).toBeNull();
    expect(openLink({ type: 'model-evaluation.completed', source: none }, <span>x</span>, () => undefined)).toBeNull();
    expect(openLink({ type: 'model-prediction.completed', source: none }, <span>x</span>, () => undefined)).toBeNull();
    expect(openLink({ type: 'upload.completed', source: none }, <span>x</span>, () => undefined)).toBeNull();
    // A publish that failed without a job goes nowhere, not to a broken link.
    expect(openLink({ type: 'publish.failed', source: { ...none, datasetId: 'ds_1' } }, <span>x</span>, () => undefined)).toBeNull();
  });

  it('calls the handler when the link is clicked', async () => {
    let clicks = 0;
    await renderInRouter(<div>{openLink({ type: 'tracking.completed', source: source() }, <span>the row</span>, () => { clicks += 1; })}</div>);
    expect(clicks).toBe(0);
    screen.getByRole('link').click();
    expect(clicks).toBe(1);
  });

  it('shows the bell for a kind it does not know, and the kind icon for the ones it does', () => {
    const { container, rerender } = render(<KindIcon type="mystery.thing" />);
    expect(container.querySelector('svg.lucide-bell')).not.toBeNull();
    rerender(<KindIcon type="publish.completed" />);
    expect(container.querySelector('svg.lucide-package')).not.toBeNull();
    rerender(<KindIcon type="training.completed" />);
    expect(container.querySelector('svg.lucide-brain-circuit')).not.toBeNull();
    rerender(<KindIcon type="export.completed" />);
    expect(container.querySelector('svg.lucide-download')).not.toBeNull();
    rerender(<KindIcon type="upload.completed" />);
    expect(container.querySelector('svg.lucide-upload')).not.toBeNull();
    rerender(<KindIcon type="upload.failed" />);
    expect(container.querySelector('svg.lucide-upload')).not.toBeNull();
    rerender(<KindIcon type="model-prediction.completed" />);
    expect(container.querySelector('svg.lucide-scan-search')).not.toBeNull();
  });
});
