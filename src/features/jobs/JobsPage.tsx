import { getRouteApi } from '@tanstack/react-router';
import { LayoutGrid, List, Plus, Upload } from 'lucide-react';
import { useEffect, useState, type DragEvent } from 'react';
import { Button } from '@/shared/ui/Button.tsx';
import { PageHeader } from '@/shared/ui/PageHeader.tsx';
import { SearchInput } from '@/shared/ui/Field.tsx';
import { Segmented } from '@/shared/ui/Segmented.tsx';
import { CreateJobDialog } from './CreateJobDialog.tsx';
import { JobGrid } from './JobGrid.tsx';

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
    return window.localStorage.getItem(VIEW_KEY) === 'grid' ? 'grid' : 'list';
  } catch {
    return 'list';
  }
}

/**
 * All jobs, as a table (or cards). The filters live in the URL, so a filtered list can be reloaded or shared. A video dropped anywhere on
 * the page starts a new job with it; the New job button starts one without a video.
 */
export function JobsPage() {
  const { status = 'all', q = '' } = route.useSearch();
  const navigate = route.useNavigate();
  const [text, setText] = useState(q);
  const [total, setTotal] = useState(0);
  const [dropped, setDropped] = useState<File | null>(null);
  const [creating, setCreating] = useState(false);
  const [dragging, setDragging] = useState(false);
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
  const isFile = (event: DragEvent) => Array.from(event.dataTransfer.types).includes('Files');

  return (
    <div
      className={`jobs-view${dragging ? ' dragging' : ''}`}
      onDragOver={(event) => {
        if (!isFile(event)) return;
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(event) => {
        if (event.currentTarget === event.target) setDragging(false);
      }}
      onDrop={(event) => {
        if (!isFile(event)) return;
        event.preventDefault();
        setDragging(false);
        const file = event.dataTransfer.files[0];
        if (file) setDropped(file);
      }}
    >
      <PageHeader
        title="Jobs"
        count={total}
        primary={
          <Button variant="primary" icon={<Plus />} onClick={() => setCreating(true)}>
            New job
          </Button>
        }
      >
        <SearchInput className="jobs-search" placeholder="Search by name or id" aria-label="Search jobs" value={text} onChange={(event) => setText(event.target.value)} />
        <Segmented label="Status" value={current} onChange={(value) => void navigate({ search: { status: value, q } })} segments={STATUS_SEGMENTS} />
        <Segmented
          label="View"
          value={view}
          onChange={chooseView}
          segments={[
            { value: 'list', label: 'Table', icon: <List /> },
            { value: 'grid', label: 'Cards', icon: <LayoutGrid /> },
          ]}
        />
      </PageHeader>
      <div id="jobs-results">
        <JobGrid filters={{ status, search: q }} emptyText="No jobs match your search. Drop a video here to start one." onTotal={setTotal} view={view} />
      </div>
      {dragging ? (
        <div className="jobs-drop" aria-hidden="true">
          <Upload />
          Drop the video to start a new job
        </div>
      ) : null}
      {dropped ? <CreateJobDialog initialFile={dropped} onClose={() => setDropped(null)} /> : null}
      {creating ? <CreateJobDialog onClose={() => setCreating(false)} /> : null}
    </div>
  );
}
