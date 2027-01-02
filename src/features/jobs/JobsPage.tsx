import { getRouteApi } from '@tanstack/react-router';
import { LayoutGrid, List, Plus, Upload } from 'lucide-react';
import { useCallback, useEffect, useState, type DragEvent } from 'react';
import { Button } from '@/shared/ui/Button.tsx';
import { PageHeader } from '@/shared/ui/PageHeader.tsx';
import { SearchInput } from '@/shared/ui/Field.tsx';
import { Segmented } from '@/shared/ui/Segmented.tsx';
import { CreateJobDialog } from './CreateJobDialog.tsx';
import { JobGrid } from './JobGrid.tsx';
import { StepFilters } from './StepFilters.tsx';
import { normalizeStatus } from './steps.ts';
import './JobsPage.css';

const SEARCH_DEBOUNCE_MS = 300;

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
 * All jobs, as a table (or cards): one filter strip with a count per step, the search, the view choice. The filters live in the URL, so a
 * filtered list can be reloaded or shared; an old address value opens the nearest new filter. A video dropped anywhere on the page starts a
 * new job with it; the New job button starts one without a video.
 */
export function JobsPage() {
  const { status, q = '' } = route.useSearch();
  const navigate = route.useNavigate();
  const [text, setText] = useState(q);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<{ counts: Record<string, number> | null; phase: 'loading' | 'ready' | 'failed' }>({ counts: null, phase: 'loading' });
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
  const onStepCounts = useCallback((next: Record<string, number> | null, phase: 'loading' | 'ready' | 'failed') => setCounts({ counts: next, phase }), []);

  // The URL is the source of truth for the search; typing is debounced into it.
  useEffect(() => {
    if (text === q) return;
    const timer = setTimeout(() => void navigate({ search: { status, q: text }, replace: true }), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text, q, status, navigate]);

  // An old or unknown address value opens the nearest new filter, without an error: the address is replaced, not shown.
  const current = normalizeStatus(status);
  useEffect(() => {
    if (current === (status ?? 'all')) return;
    void navigate({ search: { status: current, q }, replace: true });
  }, [current, status, q, navigate]);

  const pick = (step: string) => void navigate({ search: { status: step === current ? 'all' : step, q } });
  const isFile = (event: DragEvent) => Array.from(event.dataTransfer.types).includes('Files');
  const filtered = current !== 'all' || q !== '';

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
        primary={
          <Button variant="primary" icon={<Plus />} onClick={() => setCreating(true)}>
            New job
          </Button>
        }
      />
      <StepFilters value={current} counts={counts.counts} loading={counts.phase === 'loading'} onPick={pick} />
      <div className="jobs-tools">
        <SearchInput className="jobs-search" placeholder="Search by name or id" aria-label="Search jobs" value={text} onChange={(event) => setText(event.target.value)} />
        {filtered ? (
          <span className="jobs-shown" role="status">
            {total} job{total === 1 ? '' : 's'}
          </span>
        ) : null}
        <Segmented
          label="View"
          value={view}
          onChange={chooseView}
          segments={[
            { value: 'list', label: 'Table', icon: <List /> },
            { value: 'grid', label: 'Cards', icon: <LayoutGrid /> },
          ]}
        />
      </div>
      <div id="jobs-results">
        <JobGrid filters={{ status: current, search: q }} onTotal={setTotal} onStepCounts={onStepCounts} view={view} />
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
