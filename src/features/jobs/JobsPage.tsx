import { getRouteApi } from '@tanstack/react-router';
import { LayoutGrid, List, Upload } from 'lucide-react';
import { useEffect, useState } from 'react';
import { PageHeader } from '@/shared/ui/PageHeader.tsx';
import { SearchInput } from '@/shared/ui/Field.tsx';
import { Segmented } from '@/shared/ui/Segmented.tsx';
import { CreateJobDialog } from './CreateJobDialog.tsx';
import { JobGrid } from './JobGrid.tsx';
import { NewJobButton } from './NewJobButton.tsx';

const SEARCH_DEBOUNCE_MS = 300;
type StatusValue = 'all' | 'progress' | 'completed' | 'draft';
const STATUS_SEGMENTS: { value: StatusValue; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'progress', label: 'Running' },
  { value: 'completed', label: 'Completed' },
  { value: 'draft', label: 'Draft' },
];

const route = getRouteApi('/jobs');

const VIEW_KEY = 'cvf.jobsView';
function readView(): 'grid' | 'list' {
  try {
    return window.localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'grid';
  } catch {
    return 'grid';
  }
}

/** The tile that leads the grid: a way to start a new job without going back Home. */
function NewJobTile({ onStart }: { onStart: () => void }) {
  return (
    <div
      className="jc-drop"
      role="button"
      tabIndex={0}
      aria-label="Start a new job"
      onClick={onStart}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onStart();
        }
      }}
    >
      <Upload aria-hidden="true" />
      <p className="jc-drop-title">Start a new job</p>
      <p>Upload a video and label the objects to track</p>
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
  const [view, setView] = useState<'grid' | 'list'>(readView);
  const chooseView = (next: 'grid' | 'list') => {
    setView(next);
    try {
      window.localStorage.setItem(VIEW_KEY, next);
    } catch {
      /* not remembered */
    }
  };

  // The URL is the source of truth for the search; typing is debounced into it.
  useEffect(() => {
    if (text === q) return;
    const timer = setTimeout(() => void navigate({ search: { status, q: text }, replace: true }), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text, q, status, navigate]);

  const current: StatusValue = STATUS_SEGMENTS.some((segment) => segment.value === status) ? (status as StatusValue) : 'all';

  return (
    <div className="jobs-view">
      <PageHeader title="All jobs" count={total}>
        <SearchInput className="jobs-search" placeholder="Search by name or id" aria-label="Search jobs" value={text} onChange={(event) => setText(event.target.value)} />
        <Segmented label="Status" value={current} onChange={(value) => void navigate({ search: { status: value, q } })} segments={STATUS_SEGMENTS} />
        <Segmented
          label="View"
          value={view}
          onChange={chooseView}
          segments={[
            { value: 'grid', label: 'Grid', icon: <LayoutGrid /> },
            { value: 'list', label: 'List', icon: <List /> },
          ]}
        />
        <NewJobButton />
      </PageHeader>
      <div id="jobs-results">
        <JobGrid filters={{ status, search: q }} emptyText="No jobs match your search." leading={<NewJobTile onStart={() => setCreating(true)} />} onTotal={setTotal} view={view} />
      </div>
      {creating ? <CreateJobDialog onClose={() => setCreating(false)} /> : null}
    </div>
  );
}
