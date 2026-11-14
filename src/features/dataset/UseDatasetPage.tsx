import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams } from '@tanstack/react-router';
import { useApi } from '@/app/services.tsx';
import { workspaceOptions } from '@/features/jobs/queries.ts';
import { excludedFramesOptions } from '@/features/review/queries.ts';
import { Button } from '@/shared/ui/Button.tsx';
import { DATASET_PATHS, getDatasetPath, type DatasetPathId } from './datasetPaths.ts';

interface HubCard {
  path: DatasetPathId;
  badge?: { label: string; tone: 'recommended' | 'advanced' | 'beta' };
  actionLabel: string;
}

const WORK_CARDS: HubCard[] = [
  { path: 'train', badge: { label: 'Recommended', tone: 'recommended' }, actionLabel: 'Start' },
  { path: 'export', actionLabel: 'Export' },
  { path: 'reinforcement-learning', badge: { label: 'Advanced', tone: 'advanced' }, actionLabel: 'Set up' },
];
const IMPROVE_CARDS: HubCard[] = [
  { path: 'auto-label', badge: { label: 'Beta', tone: 'beta' }, actionLabel: 'Start' },
  { path: 'augment', actionLabel: 'Configure' },
  { path: 'health-check', actionLabel: 'Run check' },
];
const VALIDATE_CARDS: HubCard[] = [
  { path: 'evaluate', actionLabel: 'Evaluate' },
  { path: 'test-video', actionLabel: 'Open' },
  { path: 'version-share', actionLabel: 'Save version' },
];

/** Opens a dataset path: Train has its own page, the others a page that says they are coming. */
export function useOpenPath(jobId: string) {
  const navigate = useNavigate();
  return (id: DatasetPathId) => {
    if (id === 'train') void navigate({ to: '/jobs/$jobId/train', params: { jobId } });
    else void navigate({ to: '/jobs/$jobId/option/$pathId', params: (prev) => ({ ...prev, jobId, pathId: id }) });
  };
}

function Section({ title, subtitle, cards, frames, open }: { title: string; subtitle: string; cards: HubCard[]; frames: number; open: (id: DatasetPathId) => void }) {
  return (
    <div className="use-dataset-section">
      <h2 className="use-dataset-section-title">{title}</h2>
      <p className="use-dataset-section-sub">{subtitle}</p>
      <div className="use-dataset-grid">
        {cards.map((card) => {
          const path = getDatasetPath(card.path)!;
          return (
            <div className="use-dataset-card" key={card.path}>
              <div className="use-dataset-card-head">
                <span className="use-dataset-card-glyph">{path.glyph}</span>
                {card.badge ? <span className={`use-dataset-badge use-dataset-badge--${card.badge.tone}`}>{card.badge.label}</span> : null}
              </div>
              <h3 className="use-dataset-card-title">{path.title}</h3>
              <p className="use-dataset-card-desc">{path.description.replace('{frames}', String(frames))}</p>
              <Button variant={card.path === 'train' ? 'primary' : 'secondary'} size="sm" onClick={() => open(card.path)}>
                {card.actionLabel}
              </Button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Use dataset: after Review the work forks. The hub shows the dataset's size and lists what can be done
 * with it (train, export, improve, validate); each card opens its own page.
 */
export function UseDatasetPage() {
  const { jobId } = useParams({ strict: false }) as { jobId: string };
  const api = useApi();
  const navigate = useNavigate();
  const workspace = useQuery(workspaceOptions(api, jobId)).data;
  const excluded = useQuery(excludedFramesOptions(api, jobId)).data;
  const open = useOpenPath(jobId);
  const frames = ((workspace?.video ?? {}) as { frameCount?: number | null }).frameCount ?? 0;
  const classes = Array.isArray(workspace?.classes) ? (workspace.classes as Array<{ name?: string; class_name?: string }>) : [];
  const names = classes.map((c) => (c.name ?? c.class_name ?? '').trim()).filter(Boolean);
  void DATASET_PATHS;

  return (
    <section className="view use-dataset-view">
      <div className="use-dataset-body">
        <div className="panel use-dataset-hero">
          <div className="use-dataset-hero-text">
            <h2>Your dataset is ready</h2>
            <p className="muted">Review finished. Choose what to do with it.</p>
          </div>
          <div className="use-dataset-hero-stats">
            <div className="use-dataset-stat">
              <span className="use-dataset-stat-value">{frames}</span>
              <span className="use-dataset-stat-label">Frames</span>
            </div>
            <div className="use-dataset-stat">
              <span className="use-dataset-stat-value">{classes.length}</span>
              <span className="use-dataset-stat-label">Class ({names.length > 0 ? names.join(', ') : '—'})</span>
            </div>
            <div className="use-dataset-stat">
              <span className="use-dataset-stat-value">{excluded ? excluded.size : '—'}</span>
              <span className="use-dataset-stat-label">Excluded</span>
            </div>
            <span className="use-dataset-ready-badge">Ready</span>
          </div>
        </div>
        <Section title="Put your dataset to work" subtitle="Turn your annotations into a model or files." cards={WORK_CARDS} frames={frames} open={open} />
        <Section title="Improve your data" subtitle="Get more and better data with less manual work." cards={IMPROVE_CARDS} frames={frames} open={open} />
        <Section title="Validate and share" subtitle="Measure quality and keep track of versions." cards={VALIDATE_CARDS} frames={frames} open={open} />
        <div className="use-dataset-pipeline">
          <div>
            <h3>Build a pipeline</h3>
            <p className="muted">Chain paths into one run, e.g. Augment → Train → Evaluate → Export.</p>
          </div>
          <Button size="sm" onClick={() => open('pipeline')}>
            Create pipeline
          </Button>
        </div>
        <div className="step-nav">
          <Button onClick={() => void navigate({ to: '/jobs/$jobId/review', params: { jobId } })}>Back to Review</Button>
        </div>
      </div>
    </section>
  );
}
