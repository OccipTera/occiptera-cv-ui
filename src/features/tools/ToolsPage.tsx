import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { Pin, Search } from 'lucide-react';
import { PageHeader } from '@/shared/ui/PageHeader.tsx';
import { SearchInput } from '@/shared/ui/Field.tsx';
import { EmptyState } from '@/shared/ui/EmptyState.tsx';
import { usePinnedTools, PIN_REFUSAL, type PinnedTools } from './pins.ts';
import { TOOLS, TOOL_GROUPS, type Tool } from './registry.ts';
import './tools.css';

/** One card: the icon, the title, the pin button, the description, and what it needs with its Open link. */
function ToolCard({ tool, pins }: { tool: Tool; pins: PinnedTools }) {
  const soon = tool.status === 'soon';
  return (
    <article className={`tool-card${soon ? ' tool-card-soon' : ''}`}>
      <div className="tool-card-head">
        <span className="tool-icon">
          <tool.icon aria-hidden="true" />
        </span>
        <h3 className="tool-title">
          {soon ? tool.title : <Link {...tool.link} className="tool-title-link">{tool.title}</Link>}
        </h3>
        {soon ? null : (
          <button
            type="button"
            className="pin-btn"
            disabled={pins.loading}
            aria-pressed={pins.isPinned(tool.id)}
            aria-label={pins.isPinned(tool.id) ? `Unpin ${tool.title}` : `Pin ${tool.title} to the side panel`}
            onClick={() => (pins.isPinned(tool.id) ? pins.unpin(tool.id) : pins.pin(tool.id))}
          >
            <Pin aria-hidden="true" />
          </button>
        )}
      </div>
      <p className="tool-desc">{tool.description}</p>
      {pins.refusal === tool.id ? (
        <p className="tool-refusal" role="status">
          {PIN_REFUSAL}
        </p>
      ) : null}
      {soon ? null : (
        <div className="tool-foot">
          <span className="tool-needs">{tool.needs}</span>
          <Link {...tool.link} className="btn btn-sm" aria-label={`Open ${tool.title}`}>
            Open
          </Link>
        </div>
      )}
    </article>
  );
}

/** The Tools page: the one list of tools, grouped by what you start from, with the search and the pins. */
export function ToolsPage() {
  const [search, setSearch] = useState('');
  const needle = search.trim().toLowerCase();
  const pins = usePinnedTools();
  const visible = TOOLS.filter((tool) => !needle || `${tool.title} ${tool.description}`.toLowerCase().includes(needle));
  const groups = TOOL_GROUPS.filter((group) => visible.some((tool) => tool.group === group.id));

  return (
    <>
      <PageHeader title="Tools" />
      {/* The mock keeps the search row at the left of the page, not in the header's right-aligned toolbar. */}
      <div className="tools-search-row">
        <SearchInput className="tools-search" aria-label="Search tools" placeholder="Search tools" value={search} onChange={(event) => setSearch(event.target.value)} />
        <span className="tools-hint">Pin up to three tools to the side panel.</span>
      </div>
      {pins.saveFailed ? (
        <p className="tools-alert" role="alert">
          Could not save the pins.
        </p>
      ) : null}
      {visible.length === 0 ? (
        <EmptyState icon={<Search aria-hidden="true" />} action={<button type="button" className="btn btn-sm" onClick={() => setSearch('')}>Clear search</button>}>
          {`No tool matches “${search.trim()}”.`}
        </EmptyState>
      ) : (
        <div className="tools-groups">
          {groups.map((group) => (
            <section key={group.id} className={`tools-group${group.id === 'dataset' || group.id === 'soon' ? ' tools-group-wide' : ''}`}>
              <div className="tools-group-head">
                <h2>{group.title}</h2>
                {group.hint ? <span className="tools-hint">{group.hint}</span> : null}
              </div>
              <div className="tools-grid">
                {visible.filter((tool) => tool.group === group.id).map((tool) => (
                  <ToolCard key={tool.id} tool={tool} pins={pins} />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </>
  );
}