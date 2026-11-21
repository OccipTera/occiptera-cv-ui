import { CircleAlert, CircleCheck, CircleDashed, CircleSlash, Clock, Flag, LoaderCircle, PackageCheck } from 'lucide-react';
import type { ComponentType } from 'react';
import type { StatusKey } from './status.ts';
import './StatusBadge.css';

const ICON: Record<StatusKey, ComponentType> = {
  draft: CircleDashed,
  queued: Clock,
  running: LoaderCircle,
  'needs-you': Flag,
  ready: CircleCheck,
  published: PackageCheck,
  failed: CircleAlert,
  stopped: CircleSlash,
};

/** One status as an icon and a word, so it reads without colour. `label` overrides the word ("Tracking 42%", "4 to review"). */
export function StatusBadge({ status, label }: { status: StatusKey; label?: string }) {
  const Icon = ICON[status];
  const words = label ?? { draft: 'Draft', queued: 'Queued', running: 'Running', 'needs-you': 'Needs you', ready: 'Ready', published: 'Published', failed: 'Failed', stopped: 'Stopped' }[status];
  return (
    <span className={`status-badge status-badge-${status}`}>
      <span aria-hidden="true" style={{ display: 'contents' }}>
        <Icon />
      </span>
      {words}
    </span>
  );
}
