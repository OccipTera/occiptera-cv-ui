import { getRouteApi } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useApi } from '@/app/services.tsx';
import { activityLabel } from '@/features/jobs/activity.ts';
import { libraryDatasetsOptions } from '@/features/library/queries.ts';
import { PageHeader } from '@/shared/ui/PageHeader.tsx';
import { Select } from '@/shared/ui/Select.tsx';
import { parsePickIds } from './comparable.ts';
import { RUN_KINDS, toFilters, type RunStatusFilter } from './runsList.ts';
import { RunsTable } from './RunsTable.tsx';
import './runs.css';

const route = getRouteApi('/runs');

/** The status filter's words, in the order the mock shows them; the address carries the app's word. */
const STATUS_OPTIONS: { value: RunStatusFilter; label: string }[] = [
  { value: 'running', label: 'Running' },
  { value: 'finished', label: 'Finished' },
  { value: 'failed', label: 'Failed' },
  { value: 'stopped', label: 'Stopped' },
];

/** The sentinel a `Select` needs for "no choice": Radix refuses an empty value, the address carries none. */
const ANY = 'any';

/**
 * Every run in one table: the filters live in the address (kind repeats, dataset and status are single), the list
 * updates from the live `activity.changed` event, and the table itself is the reusable one the dataset page will use.
 */
export function RunsPage() {
  const api = useApi();
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const datasets = useQuery(libraryDatasetsOptions(api));
  const filters = toFilters(search);

  // The address always carries the keys, as the Jobs page's does; an empty filter is simply an empty value.
  const setFilters = (next: { kind: string[]; dataset: string; status: RunStatusFilter | '' }) =>
    void navigate({ search: { kind: next.kind.join(','), dataset: next.dataset, status: next.status, pick: search.pick }, replace: true });
  const toggleKind = (value: string) => setFilters({ kind: filters.kind.includes(value) ? filters.kind.filter((k) => k !== value) : [...filters.kind, value], dataset: filters.dataset, status: filters.status });
  const clearFilters = () => setFilters({ kind: [], dataset: '', status: '' });

  // The ticked runs live in the address as `pick`; ticking replaces it, so Back does not walk the ticks.
  const selected = parsePickIds(search.pick);
  const setSelection = (next: string[]) => void navigate({ search: { kind: filters.kind.join(','), dataset: filters.dataset, status: filters.status, pick: next.join(',') }, replace: true });
  const onToggle = (runId: string) => setSelection(selected.includes(runId) ? selected.filter((one) => one !== runId) : [...selected, runId]);
  const onClear = () => setSelection([]);

  return (
    <>
      <PageHeader title="Runs">
        <div className="runs-filters">
          <div className="segmented runs-kinds" role="group" aria-label="Kind">
            <button type="button" className="segmented-item" aria-pressed={filters.kind.length === 0} onClick={() => setFilters({ kind: [], dataset: filters.dataset, status: filters.status })}>
              All
            </button>
            {RUN_KINDS.map((value) => (
              <button key={value} type="button" className="segmented-item" aria-pressed={filters.kind.includes(value)} onClick={() => toggleKind(value)}>
                {activityLabel(value)}
              </button>
            ))}
          </div>
          <span className="runs-filters-spacer" />
          <Select
            aria-label="Dataset"
            value={filters.dataset === '' ? ANY : filters.dataset}
            onChange={(value) => setFilters({ kind: filters.kind, dataset: value === ANY ? '' : value, status: filters.status })}
            options={[{ value: ANY, label: 'All datasets' }, ...(datasets.data ?? []).map((d) => ({ value: d.datasetId, label: d.name }))]}
          />
          <Select
            aria-label="Status"
            value={filters.status === '' ? ANY : filters.status}
            onChange={(value) => setFilters({ kind: filters.kind, dataset: filters.dataset, status: value === ANY ? '' : (value as RunStatusFilter) })}
            options={[{ value: ANY, label: 'Any status' }, ...STATUS_OPTIONS.map((s) => ({ value: s.value, label: s.label }))]}
          />
        </div>
      </PageHeader>
      <RunsTable api={api} filters={filters} onClearFilters={clearFilters} selection={{ selected, onToggle, onClear }} />
    </>
  );
}