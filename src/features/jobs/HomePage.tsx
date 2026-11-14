import { Link } from '@tanstack/react-router';
import { DEFAULT_FILTERS } from './queries.ts';
import { JobGrid } from './JobGrid.tsx';

const RECENT_JOBS = 6;

export function HomePage() {
  return (
    <>
      <h1>Home</h1>
      <h2>Recent jobs</h2>
      <JobGrid filters={DEFAULT_FILTERS} limit={RECENT_JOBS} emptyText="No jobs yet. Create one to get started." />
      <p>
        <Link to="/jobs">See all jobs</Link>
      </p>
    </>
  );
}
