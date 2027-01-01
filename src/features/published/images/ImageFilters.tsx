import { Eye, EyeOff } from 'lucide-react';
import { hexColor } from '@/shared/lib/format.ts';
import { Segmented } from '@/shared/ui/Segmented.tsx';
import { Select } from '@/shared/ui/Select.tsx';
import type { DatasetSearch } from './search.ts';
import type { ImagePageFilters } from './queries.ts';

interface Props {
  filters: ImagePageFilters | undefined;
  search: DatasetSearch;
  colors?: Record<string, string> | null;
  palette: readonly string[];
  /** Puts a filter into the address; changing any filter drops the chosen frame. */
  onFilter: (patch: Partial<DatasetSearch>) => void;
}

/** The filter row above the gallery: the split, one toggle per class, the finding, how many images to show and the labels. */
export function ImageFilters({ filters, search, colors, palette, onFilter }: Props) {
  const splits = filters?.splits ?? {};
  const train = splits.train ?? 0;
  const val = splits.val ?? 0;
  const findings = filters?.findings;
  const labelsOff = search.labels === 'off';
  return (
    <>
      <div className="di-filters">
        <Segmented
          label="Split"
          value={search.split ?? 'all'}
          onChange={(next) => onFilter({ split: next === 'all' ? undefined : next })}
          segments={[
            { value: 'all', label: 'All', count: train + val },
            { value: 'train', label: 'Train', count: train },
            { value: 'val', label: 'Validation', count: val },
          ]}
        />
        <div className="di-chips">
          {(filters?.classes ?? []).map((entry) => {
            const name = entry.name ?? `class ${entry.classId}`;
            const color = hexColor(colors?.[entry.name ?? '']) ?? palette[entry.classId % palette.length];
            const on = search.cls === String(entry.classId);
            return (
              <button key={entry.classId} type="button" className="di-chip" aria-pressed={on} onClick={() => onFilter({ cls: on ? undefined : String(entry.classId) })}>
                {color ? <i style={{ background: color }} aria-hidden="true" /> : null}
                {name}
                <span className="num">{entry.images}</span>
              </button>
            );
          })}
        </div>
        <span title={findings?.checked === false && findings.message ? findings.message : undefined}>
          <Select
            aria-label="Finding"
            value={search.finding ?? 'any'}
            disabled={findings?.checked === false}
            onChange={(next) => onFilter({ finding: next === 'any' ? undefined : next })}
            options={[{ value: 'any', label: 'Any finding' }, ...(findings?.items ?? []).map((item) => ({ value: item.reason, label: `${item.reason} (${item.images})` }))]}
          />
        </span>
        <span className="di-spacer" />
        <Select
          aria-label="How many images to show"
          value={search.every === 'all' ? 'all' : '10'}
          onChange={(next) => onFilter({ every: next === 'all' ? 'all' : undefined })}
          options={[
            { value: '10', label: 'Every 10th image' },
            { value: 'all', label: 'Every image' },
          ]}
        />
        <button type="button" className="di-chip" aria-pressed={!labelsOff} onClick={() => onFilter({ labels: labelsOff ? undefined : 'off' })}>
          {labelsOff ? <EyeOff /> : <Eye />}
          Labels
        </button>
      </div>
      {findings?.checked === false && findings.message ? <p className="muted di-filter-note">{findings.message}</p> : null}
      {findings?.truncated ? <p className="muted di-filter-note">Only the most common findings are listed.</p> : null}
    </>
  );
}
