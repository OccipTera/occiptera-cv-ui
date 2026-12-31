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
};

/** The most runs a comparison may hold. */
const MAX_RUNS = 5;

/**
 * Why a row cannot be ticked, or null when it can: once one run is ticked the others must do its task, and
 * after the fifth tick the rest are full. The reason sits on the row, in the API's own words where it has them.
 */
function reasonOf(run: PickerRun, firstTask: string | null, ticked: number): string | null {
  if (firstTask !== null && run.task !== firstTask) return `Different task: ${run.task}`;
  if (ticked >= MAX_RUNS) return 'Five runs at most';
  return null;
}

/**
 * The "Choose runs" step of the Compare runs page: the version's finished training runs in a table with a
 * checkbox each. The ticks are page state, initialised from the address's `pick`; the Compare button is enabled
 * with two to five of them and hands the ids, oldest first, to the page to put in the address.
 */
export function RunPicker({ runs, initial, versionName, onCompare }: { runs: PickerRun[]; initial: string[]; versionName: string | undefined; onCompare: (ids: string[]) => void }) {
  const [ticked, setTicked] = useState<string[]>(initial);
  const firstTicked = runs.find((run) => ticked.includes(run.id)) ?? null;
  const toggle = (id: string) => setTicked((current) => (current.includes(id) ? current.filter((one) => one !== id) : [...current, id]));
  const compare = () => onCompare(runs.filter((run) => ticked.includes(run.id)).map((run) => run.id));
  return (
    <>
      <PageHeader title="Compare runs">
        <Button variant="primary" disabled={ticked.length < 2} onClick={compare}>
          Compare {ticked.length} runs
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
                  <th>Finished</th>
                </tr>
              </thead>
              <tbody>
                {runs.map((run) => {
                  const reason = reasonOf(run, firstTicked?.task ?? null, ticked.length);
                  return (
                    <tr key={run.id} className={reason ? 'cmp-off' : undefined}>
                      <td>
                        <input
                          type="checkbox"
                          checked={ticked.includes(run.id)}
                          disabled={reason != null}
                          onChange={() => toggle(run.id)}
                          aria-label={`Choose ${run.name} finished ${run.finished}`}
                        />
                      </td>
                      <td>
                        <span className="dt-strong">{run.name}</span>
                        {reason ? <span className="cmp-reason">{reason}</span> : null}
                      </td>
                      <td>{run.task}</td>
                      <td>{run.settings}</td>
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