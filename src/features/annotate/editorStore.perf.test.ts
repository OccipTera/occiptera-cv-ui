import { afterEach, describe, expect, it, vi } from 'vitest';
import { addObject, setObjectsClass, type Objects } from './editorModel.ts';
import { createEditorStore } from './editorStore.ts';

const box = (x1: number, y1: number, x2: number, y2: number) => ({ x1, y1, x2, y2 });

function sample(): Objects {
  let objects: Objects = {};
  objects = addObject(objects, { classId: 0, frame: 5, box: box(10, 10, 10, 50) });
  objects = addObject(objects, { classId: 1, frame: 5, box: box(60, 60, 60, 100) });
  return objects;
}

describe('isDirty without re-serialising on every read', () => {
  afterEach(() => vi.restoreAllMocks());

  it('serialises twice in total across 100 isDirty reads and 100 setFrame calls (not 200+)', () => {
    const store = createEditorStore(sample(), [{ id: '0', name: 'car', color: '#ef4444' }]);
    const stringify = vi.spyOn(JSON, 'stringify');
    for (let i = 0; i < 100; i++) store.getState().isDirty();
    for (let i = 0; i < 100; i++) store.getState().setFrame(i);
    // The first read serialises the objects fingerprint and the classes key; every later read is cached.
    expect(stringify.mock.calls.length).toBe(2);
  });

  it('is dirty after an edit, clean after markSaved, clean after undo back to the saved state, dirty after changing only a class', () => {
    const store = createEditorStore(sample(), [{ id: '0', name: 'car', color: '#ef4444' }]);
    expect(store.getState().isDirty()).toBe(false);

    store.getState().apply((o) => addObject(o, { classId: 0, frame: 9, box: box(1, 1, 1, 9) }));
    expect(store.getState().isDirty()).toBe(true);

    store.getState().markSaved(store.getState().objects);
    expect(store.getState().isDirty()).toBe(false);

    store.getState().apply((o) => addObject(o, { classId: 0, frame: 11, box: box(2, 2, 2, 10) }));
    expect(store.getState().isDirty()).toBe(true);
    store.getState().undo();
    expect(store.getState().isDirty()).toBe(false); // back to exactly the saved state

    store.getState().apply((o) => setObjectsClass(o, [1], 1));
    expect(store.getState().isDirty()).toBe(true);
  });
});
