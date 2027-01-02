import { useInfiniteQuery } from '@tanstack/react-query';
import { useEffect, useRef, type ReactNode } from 'react';
import { useApi } from '@/app/services.tsx';
import { Button } from '@/shared/ui/Button.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { JobCard } from './JobCard.tsx';
import { JobTable } from './JobTable.tsx';
import { jobsListOptions, type JobFilters } from './queries.ts';

interface Props {
  filters: JobFilters;
  /** Show only the first page, without "Load more" (Home's recent jobs). */
  limit?: number;
  /** A card placed before the jobs (the upload card on Home, "Start a new job" on All jobs). */
  leading?: ReactNode;
  /** Told how many jobs match (All jobs shows the count). */
  onTotal?: (total: number) => void;
  /** Told the counts per step of the first page (the filter strip), and whether the list is still loading or failed. */
  onStepCounts?: (counts: Record<string, number> | null, phase: 'loading' | 'ready' | 'failed') => void;
  /** Cards (the default) or a table. */
  view?: 'grid' | 'list';
}

/** The grid of job cards. Further pages load on their own as you scroll to the end, or with "Load more". */
export function JobGrid({ filters, limit, leading, onTotal, onStepCounts, view = 'grid' }: Props) {
  const api = useApi();
  const query = useInfiniteQuery(jobsListOptions(api, filters, limit));
  const sentinel = useRef<HTMLDivElement>(null);
  const total = query.data?.pages[0]?.total;
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = query;

  useEffect(() => {
    if (total !== undefined) onTotal?.(total);
  }, [total, onTotal]);

  useEffect(() => {
    onStepCounts?.(query.data?.pages[0]?.stepCounts ?? null, query.isPending ? 'loading' : query.isError ? 'failed' : 'ready');
  }, [query.data, query.isPending, query.isError, onStepCounts]);

  // Scrolling to the end brings the next page in (where the browser can tell us).
  useEffect(() => {
    const node = sentinel.current;
    if (!node || limit || !hasNextPage || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting) && !isFetchingNextPage) void fetchNextPage();
      },
      { rootMargin: '200px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [limit, hasNextPage, isFetchingNextPage, fetchNextPage]);

  if (query.isPending) {
    return <Skeleton shape="grid" count={4} label="Loading jobs" />;
  }
  if (query.isError) {
    return (
      <div role="alert" className="home-empty">
        <p>Jobs could not be loaded.</p>
        <Button onClick={() => void query.refetch()}>Retry</Button>
      </div>
    );
  }

  const cards = query.data.pages.flatMap((page) => page.items);
  if (cards.length === 0) {
    return (
      <div className="box jobs-empty">
        <h2>No job matches</h2>
        <p>Try another step or search, or drop a video here to start a job.</p>
      </div>
    );
  }
  return (
    <>
      {view === 'list' ? (
        <>
          <JobTable cards={cards} />
          {!limit && hasNextPage ? <div ref={sentinel} className="jobs-scroll-sentinel" aria-hidden="true" /> : null}
        </>
      ) : (
        <div className="job-grid-cards">
          {leading}
          {cards.map((card) => (
            <JobCard key={card.jobId} card={card} />
          ))}
          {!limit && hasNextPage ? <div ref={sentinel} className="jobs-scroll-sentinel" aria-hidden="true" /> : null}
        </div>
      )}
      {!limit && hasNextPage ? (
        <div style={{ textAlign: 'center', marginTop: 12 }}>
          <Button busy={isFetchingNextPage} onClick={() => void fetchNextPage()}>
            Load more
          </Button>
        </div>
      ) : null}
    </>
  );
}
