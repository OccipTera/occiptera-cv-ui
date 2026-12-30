import { useMemo } from 'react';
import { type Tone } from '@/shared/ui/Badge.tsx';
import { StatusBadge } from '@/shared/ui/StatusBadge.tsx';
import type { StatusKey } from '@/shared/ui/status.ts';

const TONE_STATUS: Record<string, StatusKey> = { success: 'ready', info: 'running', warn: 'needs-you', danger: 'failed', neutral: 'draft' };
import { Trash2 } from 'lucide-react';
import { IconButton } from '@/shared/ui/IconButton.tsx';
import { useEditor, useEditorApi } from './EditorProvider.tsx';
import { removeObjects, setObjectsClass, startFrameOf } from './editorModel.ts';

interface Props {
  onGoToFrame: (frame: number) => void;
  /** Object id to tracking state (new, tracking, tracked, stale), as the server reports it. */
  trackStates?: Readonly<Record<number, string>>;
}

/** Where an object is in tracking, as the server reports it: its label and the badge tone. */
const TRACK_STATES: Record<string, { label: string; tone: Tone; title: string }> = {
  new: { label: 'New', tone: 'neutral', title: 'Not tracked yet' },
  tracking: { label: 'Tracking', tone: 'info', title: 'Being tracked now: it cannot be changed until the run ends' },
  tracked: { label: 'Tracked', tone: 'success', title: 'Tracked' },
  stale: { label: 'Stale', tone: 'warn', title: 'Its box changed since it was tracked: track it again' },
};

/**
 * Every object of the job, one row each as in the first client: its colour, "label #id" and the frame it
 * starts at. Pick one to select it and jump to its first frame; × removes it. The selected row also offers
 * a menu to change its label.
 */
export function ObjectList({ onGoToFrame, trackStates = {} }: Props) {
  const store = useEditorApi();
  const objects = useEditor((s) => s.objects);
  const classes = useEditor((s) => s.classes);
  const selection = useEditor((s) => s.selection);
  // Sorted once per change of `objects`; selecting a row must not re-sort the list.
  const list = useMemo(() => Object.values(objects).sort((a, b) => startFrameOf(a) - startFrameOf(b) || a.objectId - b.objectId), [objects]);

  if (list.length === 0)
    return (
      <div className="empty-hint">
        {classes.length === 0
          ? 'No objects yet. Add a label first (Add label, in the Labels panel), then draw on the canvas.'
          : 'No objects yet. Choose a label and draw on the canvas to add one.'}
      </div>
    );

  return (
    <div className="objects-list" role="list" aria-label="Objects">
      {list.map((object) => {
        const klass = classes.find((c) => Number(c.id) === object.classId);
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
            <span className="object-swatch" style={{ background: klass?.color ?? '#888' }} aria-hidden="true" />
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
                <strong>
                  #{object.objectId} {klass?.name ?? 'Unlabelled'}
                </strong>
                <small>from frame {startFrameOf(object)}</small>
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
}
