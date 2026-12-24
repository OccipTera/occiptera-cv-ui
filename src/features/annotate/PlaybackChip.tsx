import { ChevronDown } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { Switch } from '@/shared/ui/Switch.tsx';
import type { DetailStatus } from './useSourceDetail.ts';

interface Props {
  /** The smooth copy's height in pixels, when the server said. */
  copyHeight: number | null;
  status: DetailStatus;
  /** The original's picture size as displayed. */
  width: number;
  height: number;
  fullResolution: boolean;
  onFullResolution: (on: boolean) => void;
}

/** What is on screen while the smooth copy plays, and the choice to see a paused frame in full resolution. */
export function PlaybackChip({ copyHeight, status, width, height, fullResolution, onFullResolution }: Props) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  const switchId = useId();

  useEffect(() => {
    if (!open) return;
    const away = (event: Event) => {
      if (!wrap.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', escape, true);
    };
  }, [open]);

  const loading = status === 'loading';
  const label =
    status === 'shown' ? `Full resolution · ${width} × ${height}` : loading ? 'Loading full resolution…' : `Smooth copy${copyHeight ? ` · ${copyHeight}p` : ''}`;
  return (
    <span className="player-chip-wrap" ref={wrap}>
      <button type="button" className="player-chip" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {loading ? <span className="mini-spin" aria-hidden="true" /> : null}
        {label}
        {loading ? null : <ChevronDown aria-hidden="true" />}
      </button>
      {open ? (
        <div className="menu player-chip-menu">
          <label htmlFor={switchId}>Show full resolution when paused</label>
          <Switch id={switchId} checked={fullResolution} onChange={onFullResolution} />
        </div>
      ) : null}
    </span>
  );
}
