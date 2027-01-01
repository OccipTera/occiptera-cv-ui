import { Trophy } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/shared/ui/Button.tsx';
import { PageHeader } from '@/shared/ui/PageHeader.tsx';
import './ComparePage.css';

/** One row of the picker: a finished training run the account may compare. */
export type PickerRun = {
  /** The run's id: the output's outputId. */
  id: string;
  /** The base model's name. */
  name: string;
  /** The task's label, in the contract's words. */
  task: string;
  /** The short settings line: the preset and the plain parameters the run recorded. */
  settings: string;
  /** When it finished, in words. */
  finished: string;
  /** The run's main score (the Models page's number), or null when the library list has none for it. */
  score: { value: number; label: string } | null;
};

/** How many runs carry this score's label: a best is only marked where there is something to beat. */
function bestCount(runs: PickerRun[], score: { label: string }): number {
  return runs.filter((run) => run.score?.label === score.label).length;
}

/** The most runs a comparison may hold. */
const MAX_RUNS = 5;

/**
 * Why a row cannot be ticked, or null when it can: once one run is ticked the others must do its task, and
 * after the fifth tick the unticked rows are full. A ticked row is never disabled — it can always be unticked —
 * so it carries no reason. The reason sits on the row, in the API's own words where it has them.
 */
function reasonOf(run: PickerRun, firstTask: string | null, ticked: string[]): string | null {
  if (ticked.includes(run.id)) return null;
  if (firstTask !== null && run.task !== firstTask) return `Different task: ${run.task}`;
  if (ticked.length >= MAX_RUNS) return 'Five runs at most';
  return null;
}

/** The ticks the address's `pick` asks for: the ids the table shows, of the first shown run's task, at most five. */
function initialTicks(runs: PickerRun[], initial: string[]): string[] {
  const present = runs.filter((run) => initial.includes(run.id));
  const firstTask = present[0]?.task ?? null;
  return present.filter((run) => run.task === firstTask).slice(0, MAX_RUNS).map((run) => run.id);
}

/**
 * The "Choose runs" step of the Compare runs page: the version's finished training runs in a table with a
 * checkbox each. The ticks are page state, initialised from the address's `pick` (only the ids the table shows,
 * of the first shown run's task, at most five); the Compare button is enabled with two to five of them and hands
 * the ids, oldest first, to the page to put in the address.
 */
export function RunPicker({ runs, initial, versionName, onCompare }: { runs: PickerRun[]; initial: string[]; versionName: string | undefined; onCompare: (ids: string[]) => void }) {
  const [ticked, setTicked] = useState<string[]>(() => initialTicks(runs, initial));
  const firstTicked = runs.find((run) => ticked.includes(run.id)) ?? null;
  const toggle = (id: string) => setTicked((current) => (current.includes(id) ? current.filter((one) => one !== id) : [...current, id]));
  // The best score per score label: runs scored on different labels are never ranked against each other.
  const bestByLabel = new Map<string, number>();
  for (const run of runs) if (run.score) bestByLabel.set(run.score.label, Math.max(bestByLabel.get(run.score.label) ?? -Infinity, run.score.value));
  const compare = () => onCompare(runs.filter((run) => ticked.includes(run.id)).map((run) => run.id));
  return (
    <>
      <PageHeader title="Compare runs">
        <Button variant="primary" disabled={ticked.length < 2} onClick={compare}>
          Compare {ticked.length} {ticked.length === 1 ? 'run' : 'runs'}
        </Button>
      </PageHeader>
      <div className="cmp-body">
        <p className="cmp-line">Choose 2 to 5 finished runs of {versionName}.</p>
        <span className="visually-hidden" aria-live="polite">
          {ticked.length} {ticked.length === 1 ? 'run' : 'runs'} chosen
        </span>
        <section className="box" aria-label="Choose runs">
          <div className="dt-wrap">
            <table className="dt cmp-pick">
              <thead>
                <tr>
                  <th>
                    <span className="visually-hidden">Choose</span>
                  </th>
                  <th>Run (base model)</th>
                  <th>Task</th>
                  <th>Settings</th>
                  <th>Score</th>
                  <th>Finished</th>
                </tr>
              </thead>
              <tbody>
                {runs.map((run) => {
                  const reason = reasonOf(run, firstTicked?.task ?? null, ticked);
                  return (
                    <tr
                      key={run.id}
                      className={reason ? 'cmp-off' : 'cmp-on'}
                      onClick={reason ? undefined : (event) => {
                        // A click on the box or its larger label already toggles it through onChange.
                        if ((event.target as HTMLElement).closest('input, label')) return;
                        toggle(run.id);
                      }}
                    >
                      <td className="cmp-tick">
                        <label className="cmp-hit">
                          <input
                            type="checkbox"
                            checked={ticked.includes(run.id)}
                            disabled={reason != null}
                            onChange={() => toggle(run.id)}
                            aria-label={`Choose ${run.name} finished ${run.finished}`}
                          />
                        </label>
                      </td>
                      <td>
                        <span className="dt-strong">{run.name}</span>
                        {reason ? <span className="cmp-reason">{reason}</span> : null}
                      </td>
                      <td>{run.task}</td>
                      <td>{run.settings}</td>
                      <td>
                        {run.score ? (
                          <span className={run.score.value === bestByLabel.get(run.score.label) && bestCount(runs, run.score) > 1 ? 'cmp-val cmp-best' : 'cmp-val'} title={run.score.label}>
                            {run.score.value.toFixed(2)}
                            {run.score.value === bestByLabel.get(run.score.label) && bestCount(runs, run.score) > 1 ? (
                              <>
                                <Trophy aria-hidden="true" />
                                <span className="visually-hidden">Best</span>
                              </>
                            ) : null}
                          </span>
                        ) : (
                          '–'
                        )}
                      </td>
                      <td>{run.finished}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </>
  );
}