import { useInfiniteQuery } from '@tanstack/react-query';
import { useRef, useState, type DragEvent } from 'react';
import { useApi } from '@/app/services.tsx';
import { Button } from '@/shared/ui/Button.tsx';
import { CreateJobDialog } from './CreateJobDialog.tsx';
import { JobGrid } from './JobGrid.tsx';
import { NewJobButton } from './NewJobButton.tsx';
import { DEFAULT_FILTERS, jobsListOptions } from './queries.ts';

const RECENT_JOBS = 6;

function StatCard({ label, value }: { label: string; value: number | undefined }) {
  return (
    <div className="stat-card">
      <span className="stat-card-label">{label}</span>
      <span className="stat-card-value">{value ?? '—'}</span>
    </div>
  );
}

/** The card that leads the recent jobs: drop a video on it (or choose one) to start a new job with it. */
function UploadCard({ onFile }: { onFile: (file: File) => void }) {
  const picker = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  function drop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files[0];
    if (file) onFile(file);
  }

  return (
    <div
      className={`home-upload-card${dragging ? ' home-upload-card--dragover' : ''}`}
      role="button"
      tabIndex={0}
      onClick={() => picker.current?.click()}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          picker.current?.click();
        }
      }}
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={drop}
    >
      <p className="home-upload-title">Upload a new video</p>
      <p className="home-upload-hint">Drag and drop, or choose a file</p>
      <p className="home-upload-formats">MP4, WebM, MOV · up to 20 GB, resumable</p>
      <Button
        className="home-upload-choose"
        onClick={(event) => {
          event.stopPropagation();
          picker.current?.click();
        }}
      >
        Choose file
      </Button>
      <input
        ref={picker}
        type="file"
        accept="video/*"
        className="home-upload-input"
        aria-label="Choose a video to upload"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) onFile(file);
        }}
      />
    </div>
  );
}

/** Home: the account's totals, and the jobs worked on most recently. */
export function HomePage() {
  const api = useApi();
  // The same list the grid below shows, so this costs no extra request.
  const stats = useInfiniteQuery(jobsListOptions(api, DEFAULT_FILTERS, RECENT_JOBS)).data?.pages[0]?.stats;
  const [dropped, setDropped] = useState<File | null>(null);

  return (
    <div className="home-view">
      <div className="home-header">
        <div className="home-header-text">
          <h2 className="home-title">Video annotation projects</h2>
          <p className="home-subtitle">Mark an object once, let SAM 2 propagate masks across the video, then train a model.</p>
        </div>
        <NewJobButton />
      </div>
      <div className="home-stats">
        <StatCard label="Jobs" value={stats?.jobs} />
        <StatCard label="Objects labeled" value={stats?.objectsLabeled} />
        <StatCard label="Frames reviewed" value={stats?.framesReviewed} />
      </div>
      <section className="section-card">
        <h3 className="section-card-title">Recent jobs</h3>
        <JobGrid filters={DEFAULT_FILTERS} limit={RECENT_JOBS} emptyText="No jobs yet. Create one to get started." leading={<UploadCard onFile={setDropped} />} />
      </section>
      {dropped ? <CreateJobDialog initialFile={dropped} onClose={() => setDropped(null)} /> : null}
    </div>
  );
}
