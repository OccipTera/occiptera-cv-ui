import { useRouterState } from '@tanstack/react-router';
import { PanelLeft } from 'lucide-react';
import { useLayoutEffect, useRef } from 'react';
import { NotificationCenter } from '@/features/notifications/NotificationCenter.tsx';
import { UploadsIndicator } from '@/features/uploads/UploadsIndicator.tsx';
import { IconButton } from '@/shared/ui/IconButton.tsx';
import { useFrame } from './frame.tsx';
import './Shell.css';

/** What the header says for a page that has no title of its own in it: the name of the part of the app the address is in. */
export function nameOfPage(path: string): string {
  if (path === '/') return 'Home';
  if (path.startsWith('/jobs/')) return 'Job';
  if (path.startsWith('/jobs')) return 'Jobs';
  if (path.startsWith('/datasets')) return 'Datasets';
  if (path.startsWith('/models')) return 'Models';
  if (path.startsWith('/tools')) return 'Tools';
  if (path.startsWith('/settings/machines')) return 'Linked Resources';
  if (path.startsWith('/settings')) return 'Settings';
  return '';
}

/** Puts an element made elsewhere inside this one, once. */
function Hold({ element }: { element: HTMLElement }) {
  const host = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    host.current?.replaceChildren(element);
  }, [element]);
  return <span ref={host} className="app-header-hold" />;
}

/**
 * The slim header beside the side panel, on the same surface: the collapse button, the page's name, then the uploads, the
 * notifications and the page's main action. The page fills the title and the action through HeaderTitle and HeaderAction.
 */
export function Header() {
  const frame = useFrame()!;
  const path = useRouterState({ select: (s) => s.location.pathname });
  const label = frame.panelOpen ? 'Collapse the side panel' : 'Expand the side panel';
  return (
    <header className="app-header">
      <IconButton label={label} onClick={frame.togglePanel}>
        <PanelLeft />
      </IconButton>
      <div className="app-header-name">
        <Hold element={frame.titleSlot} />
        {frame.titleClaims === 0 ? <span className="app-header-title">{nameOfPage(path)}</span> : null}
      </div>
      <div className="app-header-right">
        <UploadsIndicator />
        <NotificationCenter />
        <Hold element={frame.actionSlot} />
      </div>
    </header>
  );
}
