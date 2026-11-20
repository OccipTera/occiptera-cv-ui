import { Badge } from '@/shared/ui/Badge.tsx';
import { Button } from '@/shared/ui/Button.tsx';
import { findOption } from './registry.ts';

/**
 * The page of an option that is not built yet: what it will be, what it will need, and a Start that cannot start
 * anything. The breadcrumb is drawn by the route page, not here.
 */
export function OptionPreviewPage({ optionId }: { optionId: string }) {
  const option = findOption(optionId);
  if (!option || option.status !== 'soon') {
    return <p className="empty-hint">There is nothing called &ldquo;{optionId}&rdquo; to do with a dataset.</p>;
  }
  return (
    <div className="panel opt-preview" aria-label={option.title}>
      <h2 className="panel-heading">
        {option.title} <Badge tone="neutral">Coming soon</Badge>
      </h2>
      <p className="muted">{option.description}</p>
      <span className="dataset-ws-label">What it will need</span>
      <ul className="opt-needs">
        {option.needs.map((need) => (
          <li key={need}>{need}</li>
        ))}
      </ul>
      <Button variant="primary" disabled title="Coming soon">
        Start
      </Button>
    </div>
  );
}
