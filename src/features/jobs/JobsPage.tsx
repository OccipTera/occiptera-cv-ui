import { getRouteApi } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { useRovingFocus } from '@/shared/a11y/rovingFocus.tsx';
import { Button } from '@/shared/ui/Button.tsx';
import { CreateJobDialog } from './CreateJobDialog.tsx';
import { JobGrid } from './JobGrid.tsx';
import { NewJobButton } from './NewJobButton.tsx';

const SEARCH_DEBOUNCE_MS = 300;
const TABS = [
  ['all', 'All'],
  ['progress', 'In progress'],
  ['completed', 'Completed'],
  ['draft', 'Draft'],
] as const;

const route = getRouteApi('/jobs');

/** The card that leads the grid: a way to start a new job without going back Home. */
function NewJobCard({ onStart }: { onStart: () => void }) {
  return (
    <div
      className="home-upload-card home-new-job-card"
      role="button"
      tabIndex={0}
      onClick={onStart}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onStart();
        }
      }}
    >
      <p className="home-upload-title">Start a new job</p>
      <p className="home-upload-hint">Upload a video and label the objects to track</p>
      <Button
        onClick={(event) => {
          event.stopPropagation();
          onStart();
        }}
      >
        Create job
      </Button>
    </div>
  );
}

/** All jobs. The filters live in the URL, so a filtered list can be reloaded or shared. */
export function JobsPage() {
  const { status = 'all', q = '' } = route.useSearch();
  const navigate = route.useNavigate();
  const [text, setText] = useState(q);
  const [total, setTotal] = useState(0);
  const [creating, setCreating] = useState(false);

  // The URL is the source of truth for the search; typing is debounced into it.
  useEffect(() => {
    if (text === q) return;
    const timer = setTimeout(() => void navigate({ search: { status, q: text }, replace: true }), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text, q, status, navigate]);

  // Tab pattern: one tab stop on the selected tab; the arrows move and activate the tab.
  const activeTabIndex = Math.max(0, TABS.findIndex(([value]) => value === status));
  const { setItemRef: setTabRef, onKeyDown: onTabKeyDown } = useRovingFocus({
    direction: 'horizontal',
    count: TABS.length,
    activeIndex: activeTabIndex,
    onMove: (index) => void navigate({ search: { status: TABS[index]![0], q } }),
  });

  return (
    <div className="home-view jobs-view">
      <div className="home-header">
        <div className="home-header-text">
          <h2 className="home-title">All jobs</h2>
          <span className="jobs-count">
            {total} job{total === 1 ? '' : 's'}
          </span>
        </div>
        <NewJobButton />
      </div>
      <div className="jobs-controls">
        <input
          type="search"
          className="jobs-search"
          placeholder="Search by video name or job ID"
          aria-label="Search jobs"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <div className="jobs-tabs" role="tablist" aria-label="Status" onKeyDown={onTabKeyDown}>
          {TABS.map(([value, label], index) => (
            <button
              key={value}
              ref={setTabRef(index)}
              type="button"
              role="tab"
              id={`jobs-tab-${value}`}
              aria-controls="jobs-results"
              aria-selected={status === value}
              tabIndex={index === activeTabIndex ? 0 : -1}
              className={`jobs-tab${status === value ? ' active' : ''}`}
              onClick={() => void navigate({ search: { status: value, q } })}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="jobs-results" id="jobs-results" role="tabpanel" aria-labelledby={`jobs-tab-${status}`}>
        <JobGrid filters={{ status, search: q }} emptyText="No jobs match your search." leading={<NewJobCard onStart={() => setCreating(true)} />} onTotal={setTotal} />
      </div>
      {creating ? <CreateJobDialog onClose={() => setCreating(false)} /> : null}
    </div>
  );
}
