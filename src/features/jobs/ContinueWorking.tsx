import { Link } from '@tanstack/react-router';
import { Upload } from 'lucide-react';
import { useState, type DragEvent } from 'react';
import { Button } from '@/shared/ui/Button.tsx';
import type { JobCard as Card } from './model.ts';
import { JobCard } from './JobCard.tsx';

/** How many of the latest jobs the section shows beside the upload tile. */
const SHOWN = 4;

/**
 * The jobs to pick up again: the upload tile first (click, Enter or Space, or drop a video), then the latest jobs as cards.
 * When the jobs list fails, a short message with a Retry stands in for the cards.
 */
export function ContinueWorking({ cards, onCreate, failed }: { cards: Card[]; onCreate: (file: File | 'empty') => void; failed?: { onRetry: () => void } }) {
  const [over, setOver] = useState(false);
  const isFile = (event: DragEvent) => Array.from(event.dataTransfer.types).includes('Files');

  return (
    <section className="home-continue" aria-label="Continue working">
      <div className="home-section-head">
        <h2 className="home-section-title">Continue working</h2>
        <Link to="/jobs" search={{ status: 'all', q: '' }} className="box-link">
          All jobs
        </Link>
      </div>
      <div className="home-jobs">
        <div
          className={`jc-drop${over ? ' jc-drop--dragover' : ''}`}
          role="button"
          tabIndex={0}
          aria-label="Upload a new video"
          onClick={() => onCreate('empty')}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              onCreate('empty');
            }
          }}
          onDragOver={(event) => {
            if (!isFile(event)) return;
            event.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(event) => {
            if (!isFile(event)) return;
            event.preventDefault();
            setOver(false);
            const file = event.dataTransfer.files[0];
            if (file) onCreate(file);
          }}
        >
          <Upload aria-hidden="true" />
          <p className="jc-drop-title">Upload a new video</p>
          <p>Drag and drop, or choose a file</p>
          <p className="home-small">MP4, MOV or WebM, up to 20 GB. Tested up to 60 minutes at 4K, 60 fps.</p>
          <span className="btn btn-sm">Choose file</span>
        </div>
        {failed ? (
          <div role="alert" className="home-empty">
            <p>Jobs could not be loaded.</p>
            <Button onClick={failed.onRetry}>Retry</Button>
          </div>
        ) : (
          cards.slice(0, SHOWN).map((card) => <JobCard key={card.jobId} card={card} home />)
        )}
      </div>
    </section>
  );
}