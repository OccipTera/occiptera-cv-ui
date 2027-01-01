import { Link } from '@tanstack/react-router';
import { Pin } from 'lucide-react';
import { usePinnedTools } from '@/features/tools/pins.ts';
import { TOOLS } from '@/features/tools/registry.ts';

/**
 * The pins under the Tools line of the side panel: one row per pinned tool, its name at the left and a small pin at the
 * right, like the latest-items lists. Collapsed, the panel shows no pins.
 */
export function PinnedTools({ open }: { open: boolean }) {
  const { pinned } = usePinnedTools();
  if (!open || pinned.length === 0) return null;
  // The mock's pin container is a plain div, not a list; the rows keep the .side-sub look.
  return (
    <div className="side-latest side-pins">
      {pinned.map((id) => {
        const tool = TOOLS.find((one) => one.id === id);
        if (!tool || tool.status !== 'live') return null;
        return (
          <Link key={id} {...tool.link} className="side-sub">
            <span className="side-sub-name">{tool.panelLabel ?? tool.title}</span>
            <Pin aria-hidden="true" className="side-sub-pin" />
          </Link>
        );
      })}
    </div>
  );
}