import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { HeaderAction } from '@/app/frame.tsx';
import { libraryDatasetsOptions, libraryModelsOptions } from '@/features/library/queries.ts';
import { Button } from '@/shared/ui/Button.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import '@/shared/ui/Table.css';
import { ComputeCard } from './ComputeCard.tsx';
import { ContinueWorking } from './ContinueWorking.tsx';
import { CreateJobDialog } from './CreateJobDialog.tsx';
import { HomeLibrary } from './HomeLibrary.tsx';
import { RunsCard } from './RunsCard.tsx';
import { stageCells, StageStrip } from './StageStrip.tsx';
import { DEFAULT_FILTERS, jobsListOptions } from './queries.ts';
import './HomePage.css';

/**
 * Home, top to bottom as the approved design: the stage strip (Jobs, Datasets, Models), the Runs and Compute
 * cards side by side, the jobs to pick up again (with a tile to start a new one and a way to all of them),
 * and the newest datasets and models side by side.
 */
export function HomePage() {
  const api = useApi();
  const jobsQuery = useInfiniteQuery(jobsListOptions(api, DEFAULT_FILTERS, 8));
  const firstPage = jobsQuery.data?.pages[0];
  const jobs = firstPage?.items ?? [];
  const stats = firstPage?.stats;
  const datasetsQuery = useQuery(libraryDatasetsOptions(api));
  const modelsQuery = useQuery(libraryModelsOptions(api));
  const datasets = datasetsQuery.data ?? [];
  const models = modelsQuery.data ?? [];
  const [creating, setCreating] = useState<File | 'empty' | null>(null);

  if (jobsQuery.isPending) return <Skeleton shape="lines" count={8} label="Loading overview" />;

  return (
    <div className="home">
      {/* The frame's header names the page from the address; this is the page's one h1, hidden because the header already says it. */}
      <h1 className="home-title visually-hidden">Home</h1>
      <HeaderAction>
        <Button variant="primary" icon={<Plus />} onClick={() => setCreating('empty')}>
          New job
        </Button>
      </HeaderAction>

      <StageStrip {...stageCells(stats?.jobs ?? firstPage?.total ?? jobs.length, stats?.objectsLabeled, datasets, models)} />

      <div className="home-runs">
        <RunsCard api={api} />
        <ComputeCard api={api} />
      </div>

      <ContinueWorking cards={jobs} onCreate={setCreating} failed={jobsQuery.isError ? { onRetry: () => void jobsQuery.refetch() } : undefined} />

      <HomeLibrary
        datasets={datasets}
        models={models}
        datasetsState={{ loading: datasetsQuery.isPending, failed: datasetsQuery.isError, onRetry: () => void datasetsQuery.refetch() }}
        modelsState={{ loading: modelsQuery.isPending, failed: modelsQuery.isError, onRetry: () => void modelsQuery.refetch() }}
      />

      {creating ? <CreateJobDialog {...(creating === 'empty' ? {} : { initialFile: creating })} onClose={() => setCreating(null)} /> : null}
    </div>
  );
}