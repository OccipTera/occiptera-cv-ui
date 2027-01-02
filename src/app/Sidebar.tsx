import { Link, useRouterState } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, CircleHelp, Search, Settings } from 'lucide-react';
import { useState } from 'react';
import { UserMenu } from '@/features/auth/UserMenu.tsx';
import { activityCenterOptions } from '@/features/activity/queries.ts';
import { BrandLogo } from '@/shared/ui/BrandLogo.tsx';
import { Tooltip } from '@/shared/ui/Tooltip.tsx';
import { useApi } from '@/app/services.tsx';
import { useFrame } from './frame.tsx';
import { PANEL_ENTRIES, type PanelEntry } from './panelEntries.ts';
import { PinnedTools } from './PinnedTools.tsx';
import { latestHookFor, useMachinesOnline } from './useLatest.ts';
import './Shell.css';

/** The icon of a line, with a tooltip when the panel is collapsed (the label is then the only name it has). */
function WithTip({ open, label, children }: { open: boolean; label: string; children: React.ReactElement }) {
  return open ? children : <Tooltip content={label} side="right">{children}</Tooltip>;
}

/** A line that only links. */
function PageLine({ entry, open, current, trailing }: { entry: PanelEntry; open: boolean; current: boolean; trailing?: React.ReactNode }) {
  const { Icon, label, link } = entry;
  return (
    <WithTip open={open} label={label}>
      <Link {...link} className={`side-item${current ? ' on' : ''}`} aria-label={label} aria-current={current ? 'page' : undefined}>
        <Icon aria-hidden="true" />
        {open ? <span className="side-label">{label}</span> : null}
        {open ? trailing : null}
      </Link>
    </WithTip>
  );
}

/** Jobs, Datasets or Models: the line with its count, a button that folds the latest three, and those three. */
function StageGroup({ entry, open, current }: { entry: PanelEntry; open: boolean; current: boolean }) {
  const latest = latestHookFor(entry.id)();
  const [folded, setFolded] = useState(false);
  const { Icon, label, link } = entry;
  if (!open) {
    return (
      <Tooltip content={label} side="right">
        <Link {...link} activeOptions={entry.activeOptions} className={`side-item${current ? ' on' : ''}`} aria-label={label} aria-current={current ? 'page' : undefined}>
          <Icon aria-hidden="true" />
        </Link>
      </Tooltip>
    );
  }
  const listId = `side-latest-${entry.id}`;
  return (
    <div className="side-group">
      <div className="side-group-head">
        <Link {...link} activeOptions={entry.activeOptions} className={`side-item${current ? ' on' : ''}`} aria-label={label} aria-current={current ? 'page' : undefined}>
          <Icon aria-hidden="true" />
          <span className="side-label">{label}</span>
          {latest.count !== undefined ? <span className="side-count">{latest.count}</span> : null}
        </Link>
        <button type="button" className="side-fold" aria-label={`Show or hide latest ${label.toLowerCase()}`} aria-expanded={!folded} aria-controls={listId} onClick={() => setFolded(!folded)}>
          <ChevronDown aria-hidden="true" className={folded ? 'turned' : ''} />
        </button>
      </div>
      {!folded && latest.items.length > 0 ? (
        <ul className="side-latest" id={listId} aria-label={`Latest ${label.toLowerCase()}`}>
          {latest.items.map((item) => (
            <li key={item.key}>
              <Link {...item.link} className="side-sub">
                <span className="side-sub-name">{item.label}</span>
                {item.meta ? <span className="side-sub-meta">{item.meta}</span> : null}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** Linked Resources: how many machines are online, with a green dot only while one is. */
function ResourceLine({ entry, open, current }: { entry: PanelEntry; open: boolean; current: boolean }) {
  const online = useMachinesOnline();
  const { Icon, label, link } = entry;
  const anyOnline = (online ?? 0) > 0;
  return (
    <WithTip open={open} label={anyOnline ? `${label}, ${online} online` : label}>
      <Link {...link} className={`side-item${current ? ' on' : ''}`} aria-label={label} aria-current={current ? 'page' : undefined}>
        <Icon aria-hidden="true" />
        {open ? (
          <>
            <span className="side-label">{label}</span>
            {anyOnline ? (
              <span className="side-status">
                <span className="side-dot" aria-hidden="true" />
                {online} online
              </span>
            ) : null}
          </>
        ) : anyOnline ? (
          <span className="side-dot side-dot-corner" role="img" aria-label={`${online} online`} />
        ) : null}
      </Link>
    </WithTip>
  );
}

/** Runs: how many runs are active now, with a blue dot only while one is; collapsed, the dot sits on the icon. */
function RunsLine({ entry, open, current }: { entry: PanelEntry; open: boolean; current: boolean }) {
  const api = useApi();
  const activity = useQuery(activityCenterOptions(api));
  const count = activity.data?.items?.length ?? 0;
  const { Icon, label, link } = entry;
  return (
    <WithTip open={open} label={count > 0 ? `${label}, ${count} active` : label}>
      <Link {...link} className={`side-item${current ? ' on' : ''}`} aria-label={open ? undefined : (count > 0 ? `${label}, ${count} active` : label)} aria-current={current ? 'page' : undefined}>
        <Icon aria-hidden="true" />
        {open ? (
          <>
            <span className="side-label">{label}</span>
            {count > 0 ? (
              <span className="side-status">
                <span className="side-dot side-dot-blue" aria-hidden="true" />
                {count} active
              </span>
            ) : null}
          </>
        ) : count > 0 ? (
          <span className="side-dot side-dot-corner" role="img" aria-label={`${count} active`} />
        ) : null}
      </Link>
    </WithTip>
  );
}

/**
 * The side panel: the logo, Search, then the lines of PANEL_ENTRIES (Home; Jobs, Datasets and Models with their latest items;
 * Runs; Linked Resources), and at the foot Help, Settings and the account. Open it is 252 px wide; collapsed it is icons with tooltips.
 */
export function Sidebar({ onSettings, onHelp, onSearch }: { onSettings: () => void; onHelp: () => void; onSearch: () => void }) {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const open = useFrame()?.panelOpen ?? true;
  const onSettingsPage = path === '/settings';

  const rule = <div className="side-rule" aria-hidden="true" />;
  return (
    <aside className={`side${open ? '' : ' collapsed'}`} aria-label="Navigation">
      <Link to="/" className="side-logo" aria-label="OccipLab home">
        {open ? <BrandLogo className="side-logo-image" /> : <img className="side-symbol" src="/occiplab-symbol.svg" alt="" />}
      </Link>
      <nav className="side-nav" aria-label="Main">
        {open ? (
          <button type="button" className="side-search" onClick={onSearch} aria-label="Search">
            <Search aria-hidden="true" />
            <span className="side-label">Search</span>
            <kbd>Ctrl K</kbd>
          </button>
        ) : (
          <Tooltip content="Search, Ctrl K" side="right">
            <button type="button" className="side-item" onClick={onSearch} aria-label="Search">
              <Search aria-hidden="true" />
            </button>
          </Tooltip>
        )}
        {PANEL_ENTRIES.map((entry, index) => {
          const current = entry.match(path);
          const rulesFirst = index > 0 && PANEL_ENTRIES[index - 1]!.section !== entry.section;
          return (
            <div key={entry.id} className="side-entry">
              {rulesFirst ? rule : null}
              {entry.kind === 'stage' ? (
                <StageGroup entry={entry} open={open} current={current} />
              ) : entry.kind === 'resource' ? (
                <ResourceLine entry={entry} open={open} current={current} />
              ) : entry.id === 'runs' ? (
                <RunsLine entry={entry} open={open} current={current} />
              ) : (
                <PageLine entry={entry} open={open} current={current} />
              )}
              {entry.id === 'tools' ? <PinnedTools open={open} /> : null}
            </div>
          );
        })}
      </nav>
      <div className="side-foot">
        <WithTip open={open} label="Guided tour">
          <button type="button" className="side-item" aria-label="Help" onClick={onHelp}>
            <CircleHelp aria-hidden="true" />
            {open ? <span className="side-label">Help</span> : null}
          </button>
        </WithTip>
        <WithTip open={open} label="Settings">
          <button type="button" className={`side-item${onSettingsPage ? ' on' : ''}`} aria-label="Settings" aria-current={onSettingsPage ? 'page' : undefined} onClick={onSettings}>
            <Settings aria-hidden="true" />
            {open ? <span className="side-label">Settings</span> : null}
          </button>
        </WithTip>
        <UserMenu />
      </div>
    </aside>
  );
}
