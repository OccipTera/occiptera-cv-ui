import { GitCompare } from 'lucide-react';
import { Button } from '@/shared/ui/Button.tsx';
import './runs.css';

/**
 * The bar at the bottom of the main area: it appears with the first tick, counts the ticked runs and names the
 * dataset version they share, and hands the ticked ids to the comparison. Its count is announced when it appears.
 */
export function CompareBar({ count, versionName, onClear, onCompare }: { count: number; versionName: string; onClear: () => void; onCompare: () => void }) {
  const enough = count >= 2;
  return (
    <div className="runs-bar" role="region" aria-label="Compare runs">
      <div className="runs-bar-pill">
        <span className="visually-hidden" aria-live="polite">
          {count} {count === 1 ? 'run' : 'runs'} selected
        </span>
        <p className="runs-bar-text">
          <strong>
            {count} {count === 1 ? 'run' : 'runs'} selected
          </strong>{' '}
          <span className="muted">{versionName}</span>
        </p>
        {enough ? null : <span className="muted runs-bar-hint">Tick at least two</span>}
        <Button onClick={onClear}>Clear</Button>
        <Button variant="primary" icon={<GitCompare aria-hidden="true" />} disabled={!enough} onClick={onCompare}>
          Compare
        </Button>
      </div>
    </div>
  );
}