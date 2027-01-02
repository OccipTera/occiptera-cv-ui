import { CircleCheck, TriangleAlert } from 'lucide-react';
import type { StatusLine } from './model.ts';
import './JobsPage.css';

/** The state of a job in the list: the word (with its dot or icon), then the three bars Annotate, Track and Review. */
export function JobStatusLine({ line, segments }: { line: StatusLine; segments: number[] }) {
  return (
    <span className="jobs-state">
      <span className={`jobs-status jobs-status--${line.tone}`}>
        {line.tone === 'live' ? <span className="jobs-live-dot" aria-hidden="true" /> : null}
        {line.tone === 'warn' ? <TriangleAlert aria-hidden="true" /> : null}
        {line.tone === 'ok' ? <CircleCheck aria-hidden="true" /> : null}
        {line.text}
      </span>
      <span className="jobs-bar" role="img" aria-label={`Annotate, Track, Review: ${line.text}`}>
        {segments.map((width, index) => (
          <span key={index} data-live={index === 1 && line.tone === 'live' ? 'true' : undefined}>
            <i style={{ width: `${width}%` }} />
          </span>
        ))}
      </span>
    </span>
  );
}
