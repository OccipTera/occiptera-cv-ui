import { Link } from '@tanstack/react-router';
import type { components } from '@/shared/api/schema';
import { formatBytes } from '@/features/dataset/datasetQueries.ts';
import { DEFAULT_PALETTE } from '@/shared/lib/color.ts';
import { hexColor, relativeTime } from '@/shared/lib/format.ts';
import { Button } from '@/shared/ui/Button.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import '@/shared/ui/Table.css';
import { modelScore } from '../library/modelScore.ts';

type Dataset = components['schemas']['DatasetView'];
type Model = components['schemas']['LibraryModel'];

/** The classes of a dataset as one stacked bar (largest first), with the count beside it; each segment wears the class's own colour. */
function ClassMix({ counts, colors }: { counts: Record<string, number>; colors?: Record<string, string> | null }) {
  const rows = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  const total = rows.reduce((sum, [, n]) => sum + n, 0);
  if (rows.length === 0 || total === 0) return <span className="muted">—</span>;
  return (
    <span className="class-mix" title={rows.map(([name, n]) => `${name}: ${n}`).join(', ')}>
      <span className="class-mix-bar" aria-hidden="true">
        {rows.map(([name, n], index) => (
          <i key={name} style={{ width: `${(n / total) * 100}%`, background: hexColor(colors?.[name]) ?? DEFAULT_PALETTE[index % DEFAULT_PALETTE.length] }} />
        ))}
      </span>
      <span className="mono">{rows.length}</span>
    </span>
  );
}

/** Where a dataset came from, in a few words: the job's name, else its video, else its id; nothing when the job is gone. */
function sourceOf(dataset: Dataset): string {
  if (dataset.jobDeleted) return '';
  return dataset.jobName?.trim() || dataset.sourceVideo?.trim() || dataset.sourceJobIds[0] || '';
}

/** The newest datasets and the newest models, side by side: one table each, scrolling sideways in its own box on a narrow screen. */
/** Where one of the two lists stands: still loading, failed (with a way to ask again), or loaded. */
export interface ListState {
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
}

const READY: ListState = { loading: false, failed: false, onRetry: () => undefined };

/** What stands in for a list that is loading or could not be loaded: never the "nothing here yet" text, which is only true for a list that loaded empty. */
function Unready({ state, what }: { state: ListState; what: string }) {
  if (state.failed) {
    return (
      <div role="alert" className="box-empty home-list-failed">
        <p>{what} could not be loaded.</p>
        <Button onClick={state.onRetry}>Retry</Button>
      </div>
    );
  }
  return (
    <div className="box-empty">
      <Skeleton shape="lines" count={3} label={`Loading ${what.toLowerCase()}`} />
    </div>
  );
}

export function HomeLibrary({
  datasets,
  models,
  datasetsState = READY,
  modelsState = READY,
}: {
  datasets: Dataset[];
  models: Model[];
  datasetsState?: ListState;
  modelsState?: ListState;
}) {
  return (
    <div className="home-duo">
      <section className="box" aria-label="Latest datasets">
        <div className="box-head">
          <h2 className="box-title">Latest datasets</h2>
          <Link to="/datasets" className="box-link">
            All datasets
          </Link>
        </div>
        {datasetsState.loading || (datasetsState.failed && datasets.length === 0) ? (
          <Unready state={datasetsState} what="Datasets" />
        ) : datasets.length === 0 ? (
          <p className="box-empty">Publish a job to make your first dataset.</p>
        ) : (
          <div className="home-scr">
            <table className="dt">
              <thead>
                <tr>
                  <th scope="col">Dataset</th>
                  <th scope="col">Classes</th>
                  <th scope="col" className="num">Frames</th>
                  <th scope="col" className="num">Updated</th>
                </tr>
              </thead>
              <tbody>
                {datasets.slice(0, 4).map((dataset) => {
                  const source = sourceOf(dataset);
                  return (
                    <tr key={dataset.datasetId}>
                      <th scope="row">
                        <Link to="/datasets/$datasetId" params={{ datasetId: dataset.datasetId }}>
                          {dataset.name}
                        </Link>
                        <span className="home-row-sub">
                          {dataset.newestVersion?.name ?? ''}
                          {source ? `, from ${source}` : ''}
                        </span>
                      </th>
                      <td>
                        <ClassMix counts={dataset.classCounts ?? {}} colors={dataset.classColors} />
                      </td>
                      <td className="num">{dataset.frameCount.toLocaleString('en-US')}</td>
                      <td className="num muted">{relativeTime(dataset.updatedAt)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="box" aria-label="Latest models">
        <div className="box-head">
          <h2 className="box-title">Latest models</h2>
          <Link to="/models" className="box-link">
            All models
          </Link>
        </div>
        {modelsState.loading || (modelsState.failed && models.length === 0) ? (
          <Unready state={modelsState} what="Models" />
        ) : models.length === 0 ? (
          <p className="box-empty">Train a model from a dataset to see it here.</p>
        ) : (
          <div className="home-scr">
            <table className="dt">
              <thead>
                <tr>
                  <th scope="col">Model</th>
                  <th scope="col">Score</th>
                  <th scope="col" className="num">Size</th>
                  <th scope="col" className="num">Finished</th>
                </tr>
              </thead>
              <tbody>
                {models.slice(0, 4).map((model) => {
                  const score = modelScore(model.finalMetrics);
                  return (
                    <tr key={model.runId}>
                      <th scope="row">
                        <Link to="/models/$runId" params={{ runId: model.runId }}>
                          {model.modelId ?? model.runId}
                        </Link>
                        <span className="home-row-sub">
                          {model.datasetName} {model.versionName}
                        </span>
                      </th>
                      <td
                        title={score ? `${score.label} ${score.value.toFixed(2)}` : undefined}
                        aria-label={score ? `${score.label} ${score.value.toFixed(2)}` : undefined}
                      >
                        <span className="home-score">
                          <span className="home-score-track" aria-hidden="true">
                            <i style={{ width: `${(score?.value ?? 0) * 100}%` }} />
                          </span>
                          <span className="home-score-value">{score ? score.value.toFixed(2) : '–'}</span>
                        </span>
                      </td>
                      <td className="num">{typeof model.sizeBytes === 'number' ? formatBytes(model.sizeBytes) : '—'}</td>
                      <td className="num muted">{relativeTime(model.finishedAt ?? model.startedAt)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}