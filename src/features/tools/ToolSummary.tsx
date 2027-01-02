import type { ReactNode } from 'react';
import { Play } from 'lucide-react';
import { Button } from '@/shared/ui/Button.tsx';
import './tools.css';

interface Props {
  /** The label/value rows, in the order the mock shows them. */
  rows: { k: string; v: string }[];
  /** The start button's label ("Export", "Start evaluation"). */
  startLabel: string;
  /** The one line under the start button. */
  startHint: string;
  startDisabled: boolean;
  busy: boolean;
  onStart: () => void;
  /** The start button's icon; the Play one by default. */
  icon?: ReactNode;
}

/** The right-hand card of a tool page: what will run, the start button, and the one line under it. */
export function ToolSummary({ rows, startLabel, startHint, startDisabled, busy, onStart, icon }: Props) {
  return (
    <section className="train-step-card tool-summary" aria-label="Summary">
      <div className="train-step-head">
        <h2>Summary</h2>
      </div>
      <div className="tool-summary-body">
        <dl className="tool-summary-rows">
          {rows.map((row) => (
            <div key={row.k} className="tool-summary-row">
              <dt className="muted">{row.k}</dt>
              <dd>{row.v}</dd>
            </div>
          ))}
        </dl>
        <div className="train-run-actions">
          <Button variant="primary" className="tool-summary-start" icon={icon ?? <Play aria-hidden="true" />} disabled={startDisabled} busy={busy} onClick={onStart}>
            {startLabel}
          </Button>
        </div>
        <p className="tool-summary-hint muted">{startHint}</p>
      </div>
    </section>
  );
}