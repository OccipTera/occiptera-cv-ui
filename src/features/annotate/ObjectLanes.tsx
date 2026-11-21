import { useEditor } from './EditorProvider.tsx';

/** One object as the workspace sends it: where it was seeded and, once tracked, how far it was followed. */
export interface LaneObject {
  object_id?: number;
  class_id?: number;
  class_name?: string;
  start_frame?: number;
  end_frame?: number | null;
}

interface Props {
  objects: LaneObject[];
  classes: Array<{ id: number | string; name: string; color: string }>;
  frames: number;
  frame: number;
  onSeek: (frame: number) => void;
}

/**
 * A lane per object under the transport: where it was seeded (a tick) and the frames tracking followed it (a bar), with the frame in
 * view as a line through every lane. Clicking a lane jumps there.
 */
export function ObjectLanes({ objects, classes, frames, frame, onSeek }: Props) {
  const selection = useEditor((s) => s.selection);
  const lanes = objects.filter((o) => typeof o.object_id === 'number' && typeof o.start_frame === 'number');
  if (frames <= 1 || lanes.length === 0) return null;
  const pct = (n: number) => `${(Math.max(0, Math.min(frames - 1, n)) / (frames - 1)) * 100}%`;

  return (
    <div className="lanes" role="group" aria-label="Where each object is in the video">
      <div className="lanes-head" aria-hidden="true">
        <span>Object</span>
        <span>
          <span>0</span>
          <span>{Math.round((frames - 1) / 2)}</span>
          <span>{frames - 1}</span>
        </span>
      </div>
      {lanes.map((object) => {
        const id = object.object_id!;
        const start = object.start_frame!;
        const end = object.end_frame ?? null;
        const color = classes.find((c) => Number(c.id) === object.class_id)?.color ?? 'var(--accent)';
        const name = `#${id} ${object.class_name ?? classes.find((c) => Number(c.id) === object.class_id)?.name ?? ''}`.trim();
        const seekFromTrack = (event: React.MouseEvent<HTMLDivElement>) => {
          const box = event.currentTarget.getBoundingClientRect();
          onSeek(Math.round(((event.clientX - box.left) / box.width) * (frames - 1)));
        };
        return (
          <div key={id} className={`lane${selection.includes(id) ? ' selected' : ''}`}>
            <button type="button" className="lane-name" onClick={() => onSeek(start)} title={`Go to frame ${start}`}>
              <i style={{ background: color }} />
              <span>{name}</span>
            </button>
            <div className="lane-track" onClick={seekFromTrack} title={end !== null ? `Frames ${start} to ${end}` : `Seeded on frame ${start}, not tracked yet`}>
              {end !== null && end > start ? <b style={{ left: pct(start), width: `calc(${pct(end)} - ${pct(start)})`, background: color }} /> : null}
              <u style={{ left: pct(start), background: color }} />
              <span className="lanes-cursor" style={{ left: pct(frame) }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
