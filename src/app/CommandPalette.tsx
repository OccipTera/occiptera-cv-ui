import * as RadixDialog from '@radix-ui/react-dialog';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useNavigate, type NavigateOptions } from '@tanstack/react-router';
import { Boxes, Clapperboard, CornerDownLeft, Database, Search, Settings } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { useApi } from '@/app/services.tsx';
import { jobsListOptions } from '@/features/jobs/queries.ts';
import { libraryDatasetsOptions, libraryModelsOptions } from '@/features/library/queries.ts';
import { liveTools } from '@/features/tools/registry.ts';
import { jobDisplayName } from '@/shared/lib/format.ts';
import { PANEL_ENTRIES } from './panelEntries.ts';
import './Shell.css';

interface Hit {
  id: string;
  group: 'Go to' | 'Tools' | 'Jobs' | 'Datasets' | 'Models';
  label: string;
  detail?: string;
  icon: ReactNode;
  go: () => void;
}

/**
 * Ctrl K: one box to jump anywhere: a page, a job (searched on the server), a dataset or a model. Arrow keys move, Enter opens.
 */
export function CommandPalette({ open, onOpenChange, onSettings }: { open: boolean; onOpenChange: (open: boolean) => void; onSettings: () => void }) {
  const api = useApi();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const needle = query.trim().toLowerCase();
  const jobs = useInfiniteQuery({ ...jobsListOptions(api, { status: 'all', search: query.trim() }, 6), enabled: open });
  const datasets = useQuery({ ...libraryDatasetsOptions(api), enabled: open });
  const models = useQuery({ ...libraryModelsOptions(api), enabled: open });

  const close = () => {
    onOpenChange(false);
    setQuery('');
    setActive(0);
  };

  const hits = useMemo<Hit[]>(() => {
    const pages: Hit[] = ([
      // The pages of the side panel, from its one list, then Settings.
      ...PANEL_ENTRIES.map((entry) => ({ id: `p-${entry.id}`, group: 'Go to', label: entry.label, icon: <entry.Icon />, go: () => void navigate(entry.link as NavigateOptions) })),
      { id: 'p-settings', group: 'Go to', label: 'Settings', icon: <Settings />, go: onSettings },
    ] as Hit[]).filter((hit) => !needle || hit.label.toLowerCase().includes(needle));
    // Every built tool, from the one list, matched by its title and description.
    const toolHits: Hit[] = liveTools()
      .filter((tool) => !needle || `${tool.title} ${tool.description}`.toLowerCase().includes(needle))
      .map((tool) => ({
        id: `t-${tool.id}`,
        group: 'Tools',
        label: tool.title,
        icon: <tool.icon />,
        go: () => void navigate(tool.link as NavigateOptions),
      }));
    const jobHits: Hit[] = (jobs.data?.pages[0]?.items ?? []).map((card) => ({
      id: `j-${card.jobId}`,
      group: 'Jobs',
      label: jobDisplayName(card),
      detail: `#${card.jobId}`,
      icon: <Clapperboard />,
      go: () => void navigate({ to: '/jobs/$jobId', params: { jobId: card.jobId } }),
    }));
    const datasetHits: Hit[] = (datasets.data ?? [])
      .filter((d) => !needle || d.name.toLowerCase().includes(needle))
      .slice(0, 5)
      .map((d) => ({
        id: `d-${d.datasetId}`,
        group: 'Datasets',
        label: d.name,
        detail: d.newestVersion?.name ?? '',
        icon: <Database />,
        go: () => void navigate({ to: '/datasets/$datasetId', params: { datasetId: d.datasetId } }),
      }));
    const modelHits: Hit[] = (models.data ?? [])
      .filter((m) => !needle || `${m.modelId ?? ''} ${m.datasetName}`.toLowerCase().includes(needle))
      .slice(0, 5)
      .map((m) => ({
        id: `m-${m.runId}`,
        group: 'Models',
        label: m.modelId ?? m.runId,
        detail: `${m.datasetName} ${m.versionName}`,
        icon: <Boxes />,
        go: () => void navigate({ to: '/models/$runId', params: { runId: m.runId } }),
      }));
    return [...pages, ...toolHits, ...jobHits, ...datasetHits, ...modelHits];
  }, [needle, jobs.data, datasets.data, models.data, navigate, onSettings]);

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((i) => Math.min(hits.length - 1, i + 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (event.key === 'Enter' && hits[active]) {
      event.preventDefault();
      hits[active]!.go();
      close();
    }
  }

  let lastGroup = '';
  return (
    <RadixDialog.Root open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="palette-overlay" />
        <RadixDialog.Content className="palette" aria-describedby={undefined} onKeyDown={onKeyDown}>
          <RadixDialog.Title className="visually-hidden">Search</RadixDialog.Title>
          <div className="palette-input">
            <Search aria-hidden="true" />
            <input autoFocus placeholder="Search jobs, datasets, models and pages" aria-label="Search" value={query} onChange={(event) => {
                setQuery(event.target.value);
                setActive(0);
              }} role="combobox" aria-expanded aria-controls="palette-list" aria-activedescendant={hits[active] ? `palette-${hits[active]!.id}` : undefined} />
          </div>
          <ul className="palette-list" id="palette-list" role="listbox" aria-label="Results">
            {hits.length === 0 ? <li className="palette-empty">Nothing matches “{query}”.</li> : null}
            {hits.map((hit, index) => {
              const heading = hit.group !== lastGroup ? hit.group : null;
              lastGroup = hit.group;
              return (
                <li key={hit.id} role="presentation">
                  {heading ? <div className="palette-group">{heading}</div> : null}
                  <div
                    id={`palette-${hit.id}`}
                    role="option"
                    aria-selected={index === active}
                    className={`palette-item${index === active ? ' active' : ''}`}
                    onMouseMove={() => setActive(index)}
                    onClick={() => {
                      hit.go();
                      close();
                    }}
                  >
                    {hit.icon}
                    <span className="palette-label">{hit.label}</span>
                    {hit.detail ? <span className="palette-detail">{hit.detail}</span> : null}
                    {index === active ? <CornerDownLeft className="palette-enter" aria-hidden="true" /> : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
