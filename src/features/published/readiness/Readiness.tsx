import { Link } from '@tanstack/react-router';
import { CircleCheck, ExternalLink, Info, TriangleAlert } from 'lucide-react';
import { useId, useState } from 'react';
import type { components } from '@/shared/api/schema';
import './Readiness.css';

export type ReadinessItem = components['schemas']['ReadinessWarningView'];

const things = (n: number) => `${n} ${n === 1 ? 'thing' : 'things'}`;

function Items({ items, id }: { items: ReadinessItem[]; id?: string }) {
  // Warnings first; the sort is stable, so the server's order holds within each severity.
  const sorted = [...items].sort((x, y) => Number(y.severity === 'warn') - Number(x.severity === 'warn'));
  return (
    <ul className="readiness-list" id={id}>
      {sorted.map((item, index) => (
        <li key={`${item.code}-${index}`} className="readiness-item" data-severity={item.severity} data-code={item.code}>
          {item.severity === 'warn' ? <TriangleAlert aria-hidden="true" /> : <Info aria-hidden="true" />}
          <p className="readiness-reason">
            <span className="visually-hidden">{item.severity === 'warn' ? 'Warning: ' : 'Note: '}</span>
            {item.reason}
          </p>
          <p className="readiness-next">{item.nextStep}</p>
        </li>
      ))}
    </ul>
  );
}

type Props = { items: ReadinessItem[] | null | undefined } & (
  | { variant: 'panel'; jobId?: string | null; healthWarnings?: number }
  | { variant: 'cards'; jobId?: string | null }
  | { variant: 'line'; datasetId: string; versionId: string }
);

/**
 * The advice about a dataset version before training: a panel on the dataset page, a collapsible line in the Train form.
 * Advisory only; it never disables anything. The reason and next step are shown as the server wrote them.
 */
export function Readiness(props: Props) {
  const { items } = props;
  const [open, setOpen] = useState(false);
  const listId = useId();
  if (!Array.isArray(items)) return null;

  if (props.variant === 'panel') {
    if (items.length === 0) {
      const warnings = props.healthWarnings ?? 0;
      return (
        <p className="readiness-ok" role="status">
          <CircleCheck aria-hidden="true" />
          Looks ready to train. Checked: frames, validation split and classes.
          {warnings > 0 ? (warnings === 1 ? ' Health found 1 warning; it does not block training.' : ` Health found ${warnings} warnings; they do not block training.`) : null}
        </p>
      );
    }
    return (
      <section className="readiness" aria-label="Readiness">
        <div className="readiness-head">
          <h2 className="readiness-title">
            <TriangleAlert aria-hidden="true" />
            {things(items.length)} to check before training
          </h2>
          <span className="muted">Advice only: you can still train.</span>
        </div>
        <Items items={items} />
        {props.jobId ? (
          <div className="readiness-foot">
            <Link to="/jobs/$jobId/review" params={{ jobId: props.jobId }} className="readiness-link">
              Fix labels in the job
            </Link>
          </div>
        ) : null}
      </section>
    );
  }

  if (props.variant === 'cards') {
    if (items.length === 0) return null;
    // Warnings first; the sort is stable, so the server's order holds within each severity.
    const sorted = [...items].sort((x, y) => Number(y.severity === 'warn') - Number(x.severity === 'warn'));
    return (
      <div className="readiness-cards" role="group" aria-label="Before training">
        {sorted.map((item, index) => (
          <section key={`${item.code}-${index}`} className="readiness-card" data-severity={item.severity} data-code={item.code}>
            <span className="readiness-card-icon" aria-hidden="true">
              {item.severity === 'warn' ? <TriangleAlert /> : <Info />}
            </span>
            <div className="readiness-card-body">
              <p className="readiness-card-reason">{item.reason}</p>
              <p className="readiness-card-next">{item.nextStep}</p>
            </div>
            {props.jobId ? (
              <Link to="/jobs/$jobId/review" params={{ jobId: props.jobId }} className="btn">
                <ExternalLink aria-hidden="true" />
                Fix labels in the job
              </Link>
            ) : null}
          </section>
        ))}
      </div>
    );
  }

  if (items.length === 0) return null;
  return (
    <div className="readiness-line" role="group" aria-label="Dataset readiness">
      <div className="readiness-line-row">
        <TriangleAlert aria-hidden="true" />
        <span>{things(items.length)} to check about this dataset</span>
        <button type="button" aria-expanded={open} aria-controls={open ? listId : undefined} onClick={() => setOpen((v) => !v)}>
          {open ? 'Hide' : 'Show'}
        </button>
      </div>
      {open ? (
        <>
          <Items items={items} id={listId} />
          <Link to="/datasets/$datasetId" params={{ datasetId: props.datasetId }} search={{ version: props.versionId }} className="readiness-link">
            Open dataset
          </Link>
        </>
      ) : null}
    </div>
  );
}
