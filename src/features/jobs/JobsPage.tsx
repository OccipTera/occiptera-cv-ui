import { getRouteApi } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { JobGrid } from './JobGrid.tsx';
import { NewJobButton } from './NewJobButton.tsx';
import styles from './JobsPage.module.css';

const SEARCH_DEBOUNCE_MS = 300;
const STATUSES = [
  ['all', 'All'],
  ['progress', 'In progress'],
  ['completed', 'Completed'],
  ['failed', 'Failed'],
  ['draft', 'Drafts'],
  ['cancelled', 'Cancelled'],
] as const;

const route = getRouteApi('/jobs');

/** All jobs. The filters live in the URL, so a filtered list can be reloaded or shared. */
export function JobsPage() {
  const { status = 'all', q = '' } = route.useSearch();
  const navigate = route.useNavigate();
  const [text, setText] = useState(q);

  // The URL is the source of truth for the search; typing is debounced into it.
  useEffect(() => {
    if (text === q) return;
    const timer = setTimeout(() => void navigate({ search: { status, q: text }, replace: true }), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text, q, status, navigate]);

  return (
    <>
      <h1>All jobs</h1>
      <NewJobButton />
      <div className={styles.filters}>
        <label>
          <span className="visually-hidden">Search jobs</span>
          <input
            type="search"
            placeholder="Search jobs"
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        </label>
        <label>
          <span className="visually-hidden">Status</span>
          <select value={status} onChange={(event) => void navigate({ search: { status: event.target.value, q } })}>
            {STATUSES.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <JobGrid filters={{ status, search: q }} emptyText="No jobs match." />
    </>
  );
}
