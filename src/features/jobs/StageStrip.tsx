import { Link } from '@tanstack/react-router';
import { ArrowRight, Boxes, Clapperboard, Database } from 'lucide-react';
import type { ComponentType } from 'react';
import { relativeTime } from '@/shared/lib/format.ts';

interface Cell {
  key: string;
  label: string;
  count: number;
  /** The small line under the name; left out when the API gives nothing for it. */
  line: string | null;
  to: '/jobs' | '/datasets' | '/models';
  search?: { status: 'all'; q: '' };
  Icon: ComponentType;
}

interface Modelish {
  modelId?: string | null;
  finishedAt?: string | null;
  startedAt?: string | null;
}

/** When a model finished, as a timestamp; 0 when the API says nothing. */
function finishedAtOf(model: Modelish): number {
  const at = Date.parse(model.finishedAt ?? model.startedAt ?? '');
  return Number.isNaN(at) ? 0 : at;
}

/**
 * The three stages of the app in one connected row: Jobs, Datasets and Models, each with its count, a small line of real data and a
 * link to its page. The arrow circles between the cells are decoration.
 */
export function StageStrip({ jobs, datasets, models }: { jobs: Cell; datasets: Cell; models: Cell }) {
  const cells = [jobs, datasets, models];
  return (
    <nav className="home-stages" aria-label="Stages">
      {cells.map((cell, index) => (
        <span className="home-stage-cell" key={cell.key}>
          <Link className="home-stage" to={cell.to} {...(cell.search ? { search: cell.search } : {})}>
            <cell.Icon aria-hidden="true" />
            <span className="home-stage-count">{cell.count.toLocaleString('en-US')}</span>
            <span className="home-stage-name">
              <span className="home-stage-label">{cell.label}</span>
              {cell.line ? <span className="home-stage-line">{cell.line}</span> : null}
            </span>
          </Link>
          {index < cells.length - 1 ? (
            <span className="home-stage-arrow" aria-hidden="true">
              <ArrowRight />
            </span>
          ) : null}
        </span>
      ))}
    </nav>
  );
}

/** The three cells of the stage strip, from what the API gave: the job figures, the dataset list and the model list. */
export function stageCells(
  jobsCount: number | undefined,
  objectsLabeled: number | undefined,
  datasets: { frameCount: number }[],
  models: Modelish[],
): { jobs: Cell; datasets: Cell; models: Cell } {
  const frames = datasets.reduce((sum, dataset) => sum + dataset.frameCount, 0);
  const newest = models.length === 0 ? null : models.reduce((best, model) => (finishedAtOf(model) > finishedAtOf(best) ? model : best));
  return {
    jobs: {
      key: 'jobs',
      label: 'Jobs',
      count: jobsCount ?? 0,
      line: objectsLabeled === undefined ? null : `${objectsLabeled.toLocaleString('en-US')} objects labeled`,
      to: '/jobs',
      search: { status: 'all', q: '' },
      Icon: Clapperboard,
    },
    datasets: {
      key: 'datasets',
      label: 'Datasets',
      count: datasets.length,
      line: datasets.length === 0 ? null : `${frames.toLocaleString('en-US')} frames`,
      to: '/datasets',
      Icon: Database,
    },
    models: {
      key: 'models',
      label: 'Models',
      count: models.length,
      line: models.length === 0 ? null : `Newest: ${newest?.modelId ?? 'model'}, ${relativeTime(newest?.finishedAt ?? newest?.startedAt)}`,
      to: '/models',
      Icon: Boxes,
    },
  };
}