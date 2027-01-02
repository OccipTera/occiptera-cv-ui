import { Link } from '@tanstack/react-router';
import { CircleAlert, CircleCheck } from 'lucide-react';
import type { components } from '@/shared/api/schema';
import { relativeTime } from '@/shared/lib/format.ts';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { presetById, type ContractParameter, type TrainingContract } from '../contract.ts';
import { earlierValue } from '../runs.ts';
import './trainTool.css';

type Output = components['schemas']['DatasetOutput'];
type Model = { id: string; name: string; family?: string };

/** The word the Result column wears for an ended run's state; an active one reads "Running". */
function stateWord(state: string): string {
  const upper = state.toUpperCase();
  if (upper === 'COMPLETED') return 'Finished';
  if (upper === 'FAILED') return 'Failed';
  if (upper === 'CANCELLED') return 'Stopped';
  return 'Running';
}

/** A contract parameter stub for reading one value out of a run's settings: earlierValue only reads its id. */
const stub = (id: string): ContractParameter => ({ id, label: '', help: '', type: 'int', families: [], choices: [] });

interface Props {
  /** The version's train outputs, newest first. */
  outputs: Output[];
  models: Model[];
  contract: TrainingContract | undefined;
  /** The output whose settings are in the panel now, if any. */
  inPanelId: string | null;
  /** Copies the run's settings into the panel. */
  onUse: (output: Output) => void;
  datasetId: string;
  /** The outputs are on their way. */
  loading: boolean;
  /** The outputs could not be loaded. */
  failed: boolean;
  onRetry: () => void;
}

/**
 * The earlier training runs on the chosen dataset: one row per run with the settings it used, and the button that
 * copies them into the panel ("In the panel" once they are in).
 */
export function EarlierRuns({ outputs, models, contract, inPanelId, onUse, datasetId, loading, failed, onRetry }: Props) {
  return (
    <section className="train-step-card" aria-label="Earlier training runs">
      <div className="train-step-head">
        <h2>Earlier training runs on this dataset</h2>
        <Link to="/runs" search={{ kind: 'training', dataset: datasetId }} className="box-link">
          All runs
        </Link>
      </div>
      {loading ? (
        <div className="train-tool-runs">
          <Skeleton shape="lines" count={3} label="Loading the runs" />
        </div>
      ) : failed ? (
        <div className="train-step-error" role="alert">
          <p>The runs could not be loaded.</p>
          <button type="button" className="btn btn-sm" onClick={onRetry}>
            Retry
          </button>
        </div>
      ) : outputs.length === 0 ? (
        <p className="train-tool-none">No training run on this dataset yet. Fast is a good first try, to see whether the data works.</p>
      ) : (
        <div className="train-tool-runs">
          <table className="train-tool-table">
            <thead>
              <tr>
                <th scope="col">Run</th>
                <th scope="col">Result</th>
                <th scope="col" className="num">Epochs</th>
                <th scope="col" className="num">Batch</th>
                <th scope="col" className="num">Image</th>
                <th scope="col"><span className="visually-hidden">Settings</span></th>
              </tr>
            </thead>
            <tbody>
              {outputs.map((output) => {
                const settings = (output.settings ?? {}) as Record<string, unknown>;
                const model = models.find((m) => m.id === settings.modelId);
                const preset = presetById(contract, typeof settings.preset === 'string' ? settings.preset : null);
                const sub = [preset?.label, relativeTime(output.createdAt ?? null)].filter(Boolean).join(', ');
                const epochs = earlierValue(settings, stub('epochs'));
                const batch = earlierValue(settings, stub('batchSize'));
                const image = earlierValue(settings, stub('imageSize'));
                const used = inPanelId === output.outputId;
                return (
                  <tr key={output.outputId}>
                    <td>
                      <Link to="/runs/$runId" params={{ runId: output.outputId }} className="train-tool-run-name">
                        <span>{model?.name ?? (settings.modelId as string | undefined) ?? output.outputId}</span>
                        {sub ? <span className="muted">{sub}</span> : null}
                      </Link>
                    </td>
                    <td>
                      {output.state.toUpperCase() === 'FAILED' ? (
                        <span className="train-tool-failed">
                          <CircleAlert aria-hidden="true" />
                          Failed
                        </span>
                      ) : (
                        stateWord(output.state)
                      )}
                    </td>
                    <td className="num">{epochs != null ? String(epochs) : '—'}</td>
                    <td className="num">{batch != null ? String(batch) : '—'}</td>
                    <td className="num">{image != null ? String(image) : '—'}</td>
                    <td>
                      {used ? (
                        <span className="train-tool-used" role="status">
                          <CircleCheck aria-hidden="true" />
                          In the panel
                        </span>
                      ) : (
                        <button type="button" className="btn btn-sm" title="Copy these settings into the panel" onClick={() => onUse(output)}>
                          Use settings
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
