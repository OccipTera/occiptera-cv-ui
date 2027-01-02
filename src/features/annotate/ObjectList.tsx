import { useMemo, useState } from 'react';
import { type Tone } from '@/shared/ui/Badge.tsx';
import { StatusBadge } from '@/shared/ui/StatusBadge.tsx';
import type { StatusKey } from '@/shared/ui/status.ts';

const TONE_STATUS: Record<string, StatusKey> = { success: 'ready', info: 'running', warn: 'needs-you', danger: 'failed', neutral: 'draft' };
import { ChevronDown, Trash2 } from 'lucide-react';
import { IconButton } from '@/shared/ui/IconButton.tsx';
import { useEditor, useEditorApi } from './EditorProvider.tsx';
import { removeObjects, setObjectsClass, startFrameOf } from './editorModel.ts';

interface Props {
  onGoToFrame: (frame: number) => void;
  /** Object id to tracking state (new, tracking, tracked, stale), as the server reports it. */
  trackStates?: Readonly<Record<number, string>>;
  /** The label new boxes are drawn with: the group head that is pressed. */
  activeClass: number | null;
  /** Picking a label's head draws with it. */
  onPickClass: (id: number) => void;
}

/** Where an object is in tracking, as the server reports it: its label and the badge tone. */
const TRACK_STATES: Record<string, { label: string; tone: Tone; title: string }> = {
  new: { label: 'New', tone: 'neutral', title: 'Not tracked yet' },
  tracking: { label: 'Tracking', tone: 'info', title: 'Being tracked now: it cannot be changed until the run ends' },
  tracked: { label: 'Tracked', tone: 'success', title: 'Tracked' },
  stale: { label: 'Stale', tone: 'warn', title: 'Its box changed since it was tracked: track it again' },
};

/**
 * Labels and objects as one list: each label with its count and its number key, and its objects below
 * with the frame they start on. Picking a label's head draws with it; an object's row selects it and
 * jumps to its first frame, and the selected one offers its label and Delete. The heads collapse.
 */
export function ObjectList({ onGoToFrame, trackStates = {}, activeClass, onPickClass }: Props) {
  const store = useEditorApi();
  const objects = useEditor((s) => s.objects);
  const classes = useEditor((s) => s.classes);
  const selection = useEditor((s) => s.selection);
  const [collapsed, setCollapsed] = useState<ReadonlySet<number>>(() => new Set());
  // Sorted once per change of `objects`; selecting a row must not re-sort the list.
  const list = useMemo(() => Object.values(objects).sort((a, b) => startFrameOf(a) - startFrameOf(b) || a.objectId - b.objectId), [objects]);

  const groups = useMemo(() => {
    const byId = new Map<number | null, { object: (typeof list)[number] }[]>();
    for (const object of list) {
      const id = object.classId === undefined || object.classId === null ? null : Number(object.classId);
      const bucket = byId.get(id) ?? [];
      bucket.push({ object });
      byId.set(id, bucket);
    }
    const ordered: Array<{ id: number | null; members: { object: (typeof list)[number] }[] }> = [];
    for (const klass of classes) ordered.push({ id: Number(klass.id), members: byId.get(Number(klass.id)) ?? [] });
    const rest = [...byId.entries()].filter(([id]) => id === null || !classes.some((c) => Number(c.id) === id));
    for (const [id, members] of rest) ordered.push({ id, members });
    return ordered;
  }, [list, classes]);

  // With nothing at all the panel shows its own hint (the one the disabled Draw box points at); the heads below are the label picker, so they show even with no objects yet, and objects without a label group under "Unlabelled".
  if (classes.length === 0 && list.length === 0) return null;

  return (
    <div className="objects-list labels-objects" role="list" aria-label="Objects">
      {groups.map((group, index) => {
        const klass = group.id === null ? undefined : classes.find((c) => Number(c.id) === group.id);
        const name = klass?.name ?? 'Unlabelled';
        const color = klass?.color ?? '#888';
        const key = index < 9 ? index + 1 : null;
        const hidden = collapsed.has(group.id ?? -1);
        return (
          <div className="labels-group" key={group.id ?? 'unlabelled'}>
            <div className="labels-group-head">
              <button
                type="button"
                className="labels-group-pick"
                aria-pressed={activeClass === group.id}
                title={group.id === null ? undefined : 'Draw boxes with this label'}
                disabled={group.id === null}
                onClick={() => {
                  if (group.id !== null) onPickClass(group.id);
                }}
              >
                <span className="object-swatch" style={{ background: color }} aria-hidden="true" />
                <span className="labels-group-name">
                  {name} <span className="muted labels-group-count">{group.members.length}</span>
                </span>
                {key !== null ? <kbd className="class-select-key" title={`Press ${key} to draw with this label`}>{key}</kbd> : null}
              </button>
              {group.members.length > 0 ? (
                <IconButton
                  label={`Show or hide ${name} objects`}
                  size="sm"
                  onClick={() =>
                    setCollapsed((seen) => {
                      const next = new Set(seen);
                      if (next.has(group.id ?? -1)) next.delete(group.id ?? -1);
                      else next.add(group.id ?? -1);
                      return next;
                    })
                  }
                >
                  <ChevronDown className={hidden ? 'labels-group-closed' : undefined} />
                </IconButton>
              ) : null}
            </div>
            {hidden
              ? null
              : group.members.map(({ object }) => {
                  const selected = selection.includes(object.objectId);
                  const trackState = TRACK_STATES[trackStates[object.objectId] ?? ''];
                  const inRun = trackStates[object.objectId] === 'tracking';
                  const pick = (additive: boolean) => {
                    store.getState().select([object.objectId], additive);
                    onGoToFrame(startFrameOf(object));
                  };
                  return (
                    <div
                      key={object.objectId}
                      role="listitem"
                      className={`object-item${selected ? ' selected' : ''}`}
                      onClick={(event) => pick(event.ctrlKey || event.metaKey || event.shiftKey)}
                    >
                      <span className="object-meta">
                        <button
                          type="button"
                          aria-pressed={selected}
                          style={{ all: 'unset', cursor: 'pointer', display: 'flex', flexDirection: 'column' }}
                          onClick={(event) => {
                            event.stopPropagation();
                            pick(event.ctrlKey || event.metaKey || event.shiftKey);
                          }}
                        >
                          <strong>#{object.objectId}</strong>
                          <small>Frame {startFrameOf(object)}</small>
                        </button>
                        {trackState ? (
                          <span title={trackState.title}>
                            <StatusBadge status={TONE_STATUS[trackState.tone] ?? 'draft'} label={trackState.label} />
                          </span>
                        ) : null}
                        {selected ? (
                          <>
                            <label className="visually-hidden" htmlFor={`class-${object.objectId}`}>
                              Label of object {object.objectId}
                            </label>
                            <select
                              id={`class-${object.objectId}`}
                              value={String(object.classId)}
                              onClick={(event) => event.stopPropagation()}
                              onChange={(event) => store.getState().apply((o) => setObjectsClass(o, [object.objectId], Number(event.target.value)))}
                              style={{ marginTop: 4, fontSize: 12 }}
                            >
                              {classes.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                          </>
                        ) : null}
                      </span>
                      <IconButton
                        label={`Delete object ${object.objectId}`}
                        shortcut="Del"
                        size="sm"
                        danger
                        disabled={inRun}
                        onClick={(event) => {
                          event.stopPropagation();
                          store.getState().apply((o) => removeObjects(o, [object.objectId]));
                        }}
                      >
                        <Trash2 />
                      </IconButton>
                    </div>
                  );
                })}
          </div>
        );
      })}
      {list.length === 0 ? <div className="empty-hint">No objects yet. Choose a label and draw on the canvas to add one.</div> : null}
    </div>
  );
}

