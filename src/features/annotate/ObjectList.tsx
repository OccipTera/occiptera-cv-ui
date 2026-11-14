import { Button } from '@/shared/ui/Button.tsx';
import { useEditor, useEditorApi } from './EditorProvider.tsx';
import { removeObjects, setObjectsClass, startFrameOf } from './editorModel.ts';
import styles from './ObjectList.module.css';

interface Props {
  onGoToFrame: (frame: number) => void;
}

/** Every object of the job: pick one to select it and jump to its first frame; change its label; delete it. */
export function ObjectList({ onGoToFrame }: Props) {
  const store = useEditorApi();
  const objects = useEditor((s) => s.objects);
  const classes = useEditor((s) => s.classes);
  const selection = useEditor((s) => s.selection);
  const list = Object.values(objects).sort((a, b) => a.objectId - b.objectId);

  if (list.length === 0) return <p className={styles.empty}>No objects yet. Pick the draw tool and drag a box on the video.</p>;

  return (
    <ul className={styles.list} aria-label="Objects">
      {list.map((object) => {
        const klass = classes.find((c) => Number(c.id) === object.classId);
        const selected = selection.includes(object.objectId);
        return (
          <li key={object.objectId} className={selected ? styles.selected : undefined}>
            <span className={styles.swatch} style={{ background: klass?.color ?? '#999' }} aria-hidden="true" />
            <button
              type="button"
              className={styles.pick}
              aria-pressed={selected}
              onClick={(event) => {
                store.getState().select([object.objectId], event.ctrlKey || event.metaKey || event.shiftKey);
                onGoToFrame(startFrameOf(object));
              }}
            >
              #{object.objectId} {klass?.name ?? 'Unlabelled'}
              <span className={styles.frame}>frame {startFrameOf(object)}</span>
            </button>
            <label className="visually-hidden" htmlFor={`class-${object.objectId}`}>
              Label of object {object.objectId}
            </label>
            <select
              id={`class-${object.objectId}`}
              value={String(object.classId)}
              onChange={(event) => store.getState().apply((o) => setObjectsClass(o, [object.objectId], Number(event.target.value)))}
            >
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <Button
              variant="ghost"
              aria-label={`Delete object ${object.objectId}`}
              onClick={() => store.getState().apply((o) => removeObjects(o, [object.objectId]))}
            >
              ×
            </Button>
          </li>
        );
      })}
    </ul>
  );
}
