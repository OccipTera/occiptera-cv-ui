import { useInfiniteQuery } from '@tanstack/react-query';
import { useApi } from '@/app/services.tsx';
import { Button } from '@/shared/ui/Button.tsx';
import { JobCard } from './JobCard.tsx';
import { jobsListOptions, type JobFilters } from './queries.ts';
import styles from './JobGrid.module.css';

interface Props {
  filters: JobFilters;
  /** Show only the first page, without "Load more" (Home's recent jobs). */
  limit?: number;
  emptyText?: string;
}

export function JobGrid({ filters, limit, emptyText = 'No jobs yet.' }: Props) {
  const api = useApi();
  const query = useInfiniteQuery(jobsListOptions(api, filters, limit));

  if (query.isPending) return <p className={styles.note}>Loading jobs…</p>;
  if (query.isError) {
    return (
      <div role="alert" className={styles.note}>
        <p>Jobs could not be loaded.</p>
        <Button onClick={() => void query.refetch()}>Retry</Button>
      </div>
    );
  }

  const cards = query.data.pages.flatMap((page) => page.items);
  if (cards.length === 0) return <p className={styles.note}>{emptyText}</p>;

  return (
    <>
      <div className={styles.grid}>
        {cards.map((card) => (
          <JobCard key={card.jobId} card={card} />
        ))}
      </div>
      {!limit && query.hasNextPage ? (
        <div className={styles.more}>
          <Button busy={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
            Load more
          </Button>
        </div>
      ) : null}
    </>
  );
}
