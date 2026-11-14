import { describe, expect, it } from 'vitest';
import annotated from '@/test/fixtures/job-workspace-annotated.json';
import {
  addAnchor,
  addObject,
  anchorsAtFrame,
  fingerprint,
  fitBox,
  nextObjectId,
  normalizeBox,
  parseClasses,
  parseObjects,
  removeAnchor,
  removeObjects,
  setAnchorBox,
  setObjectsClass,
  toServerObjects,
  translateAnchors,
  type Objects,
} from './editorModel.ts';
import { createEditorStore, UNDO_LIMIT } from './editorStore.ts';

const box = (x1: number, y1: number, x2: number, y2: number) => ({ x1, y1, x2, y2 });

function sample(): Objects {
  let objects: Objects = {};
  objects = addObject(objects, { classId: 0, frame: 5, box: box(10, 10, 50, 50) });
  objects = addObject(objects, { classId: 1, frame: 5, box: box(60, 60, 100, 100) });
  return objects;
}

describe('reading the server', () => {
  it('turns the real workspace into one object with its seed and re-anchor', () => {
    const objects = parseObjects(annotated.objects);
    expect(Object.keys(objects)).toEqual(['1']);
    expect(objects[1]).toEqual({
      objectId: 1,
      classId: 0,
      anchors: [
        { frame: 12, box: box(10, 20, 110, 90) },
        { frame: 40, box: box(30, 25, 140, 100) },
      ],
    });
    expect(parseClasses(annotated.classes)).toEqual([{ id: '0', name: 'car', color: '#ef4444' }]);
  });

  it('leaves out an object it cannot read instead of failing, and fixes inverted corners', () => {
    const objects = parseObjects([
      { object_id: 1, class_id: 0, start_frame: 0, initial_bbox: box(50, 50, 10, 10) },
      { object_id: 2, nonsense: true },
    ]);
    expect(Object.keys(objects)).toEqual(['1']);
    expect(objects[1]!.anchors[0]!.box).toEqual(box(10, 10, 50, 50));
  });

  it('writes back exactly what it read (the saved request equals the loaded data)', () => {
    const classes = parseClasses(annotated.classes);
    const written = toServerObjects(parseObjects(annotated.objects), classes);
    expect(written).toEqual([
      {
        objectId: 1,
        classId: 0,
        className: 'car',
        startFrame: 12,
        initialBbox: box(10, 20, 110, 90),
        reanchors: [{ frame: 40, bbox: box(30, 25, 140, 100) }],
      },
    ]);
  });
});

describe('editing commands', () => {
  it('adds objects with fresh ids, seed on the frame they were drawn', () => {
    const objects = sample();
    expect(nextObjectId(objects)).toBe(3);
    expect(objects[1]!.anchors).toEqual([{ frame: 5, box: box(10, 10, 50, 50) }]);
  });

  it('moves a box on its frame only', () => {
    let objects = addAnchor(sample(), 1, 20, box(0, 0, 5, 5));
    objects = setAnchorBox(objects, 1, 20, box(1, 1, 9, 9));
    expect(objects[1]!.anchors.map((a) => a.box)).toEqual([box(10, 10, 50, 50), box(1, 1, 9, 9)]);
    expect(setAnchorBox(objects, 1, 99, box(0, 0, 1, 1))).toBe(objects); // no such anchor: unchanged
  });

  it('a re-anchor must come after the seed; adding on the same frame replaces it', () => {
    const objects = sample();
    expect(addAnchor(objects, 1, 5, box(0, 0, 9, 9))).toBe(objects);
    expect(addAnchor(objects, 1, 3, box(0, 0, 9, 9))).toBe(objects);
    const once = addAnchor(objects, 1, 9, box(1, 1, 5, 5));
    const twice = addAnchor(once, 1, 9, box(2, 2, 6, 6));
    expect(twice[1]!.anchors).toHaveLength(2);
    expect(twice[1]!.anchors[1]!.box).toEqual(box(2, 2, 6, 6));
  });

  it('removing the seed removes the object; removing a re-anchor keeps it', () => {
    const withAnchor = addAnchor(sample(), 1, 9, box(1, 1, 5, 5));
    expect(removeAnchor(withAnchor, 1, 9)[1]!.anchors).toHaveLength(1);
    expect(removeAnchor(withAnchor, 1, 5)[1]).toBeUndefined();
  });

  it('changes the class of several objects at once, and reports no change as no change', () => {
    const objects = sample();
    const changed = setObjectsClass(objects, [1, 2], 7);
    expect([changed[1]!.classId, changed[2]!.classId]).toEqual([7, 7]);
    expect(setObjectsClass(changed, [1, 2], 7)).toBe(changed);
  });

  it('moves a group together and keeps every box inside the video', () => {
    const moved = translateAnchors(sample(), [1, 2], 5, 500, 500, 200, 120);
    expect(moved[1]!.anchors[0]!.box).toEqual(box(160, 80, 200, 120));
    expect(moved[2]!.anchors[0]!.box).toEqual(box(160, 80, 200, 120));
    const left = translateAnchors(sample(), [1], 5, -999, 0, 200, 120);
    expect(left[1]!.anchors[0]!.box).toEqual(box(0, 10, 40, 50));
  });

  it('lists what is on a frame: seeds and re-anchors, in object order', () => {
    const objects = addAnchor(sample(), 1, 9, box(1, 1, 5, 5));
    expect(anchorsAtFrame(objects, 5).map((e) => [e.object.objectId, e.isSeed])).toEqual([[1, true], [2, true]]);
    expect(anchorsAtFrame(objects, 9).map((e) => [e.object.objectId, e.isSeed])).toEqual([[1, false]]);
    expect(anchorsAtFrame(objects, 6)).toEqual([]);
  });

  it('keeps drawn boxes sane: ordered corners, inside the video, never smaller than two pixels', () => {
    expect(normalizeBox(box(9, 9, 1, 1))).toEqual(box(1, 1, 9, 9));
    expect(fitBox(box(-5, -5, 500, 500), 100, 80)).toEqual(box(0, 0, 100, 80));
    expect(fitBox(box(10, 10, 10, 10), 100, 80)).toEqual(box(10, 10, 12, 12));
  });

  it('removes objects', () => {
    expect(Object.keys(removeObjects(sample(), [1]))).toEqual(['2']);
    const objects = sample();
    expect(removeObjects(objects, [99])).toBe(objects);
  });
});

describe('the editor store', () => {
  it('tracks unsaved changes by content, so undoing back to the saved state is clean', () => {
    const store = createEditorStore(sample());
    expect(store.getState().isDirty()).toBe(false);
    store.getState().apply((o) => removeObjects(o, [1]));
    expect(store.getState().isDirty()).toBe(true);
    store.getState().undo();
    expect(store.getState().isDirty()).toBe(false);
    store.getState().redo();
    expect(store.getState().isDirty()).toBe(true);
    store.getState().markSaved(store.getState().objects);
    expect(store.getState().isDirty()).toBe(false);
  });

  it('every field counts as a change: class, position, an added re-anchor', () => {
    const store = createEditorStore(sample());
    for (const change of [
      (o: Objects) => setObjectsClass(o, [1], 9),
      (o: Objects) => setAnchorBox(o, 1, 5, box(11, 10, 50, 50)),
      (o: Objects) => addAnchor(o, 1, 8, box(1, 1, 4, 4)),
    ]) {
      store.getState().load(sample());
      store.getState().apply(change);
      expect(store.getState().isDirty()).toBe(true);
    }
  });

  it('undo and redo walk the history; a new edit clears the redo branch', () => {
    const store = createEditorStore({});
    const s = store.getState();
    s.apply((o) => addObject(o, { classId: 0, frame: 0, box: box(0, 0, 10, 10) }));
    s.apply((o) => addObject(o, { classId: 0, frame: 0, box: box(20, 20, 30, 30) }));
    expect(Object.keys(store.getState().objects)).toEqual(['1', '2']);
    store.getState().undo();
    expect(Object.keys(store.getState().objects)).toEqual(['1']);
    expect(store.getState().canRedo()).toBe(true);
    store.getState().apply((o) => addObject(o, { classId: 1, frame: 0, box: box(5, 5, 9, 9) }));
    expect(store.getState().canRedo()).toBe(false);
    store.getState().undo();
    store.getState().undo();
    expect(store.getState().canUndo()).toBe(false);
    expect(store.getState().objects).toEqual({});
  });

  it('a drag is one undo step however many moves it has, and no step at all if it ends where it began', () => {
    const store = createEditorStore(sample());
    const s = store.getState();
    s.beginGesture();
    for (let dx = 1; dx <= 30; dx += 1) store.getState().updateGesture((o) => translateAnchors(o, [1], 5, 1, 0, 400, 300));
    store.getState().endGesture();
    expect(store.getState().past).toHaveLength(1);
    expect(store.getState().objects[1]!.anchors[0]!.box.x1).toBe(40);
    store.getState().undo();
    expect(store.getState().objects[1]!.anchors[0]!.box.x1).toBe(10);

    const quiet = createEditorStore(sample());
    quiet.getState().beginGesture();
    quiet.getState().updateGesture((o) => translateAnchors(o, [1], 5, 5, 0, 400, 300));
    quiet.getState().updateGesture((o) => translateAnchors(o, [1], 5, -5, 0, 400, 300));
    quiet.getState().endGesture();
    expect(quiet.getState().past).toHaveLength(0);
    expect(quiet.getState().isDirty()).toBe(false);
  });

  it('cancelling a drag puts everything back', () => {
    const store = createEditorStore(sample());
    store.getState().beginGesture();
    store.getState().updateGesture((o) => removeObjects(o, [1, 2]));
    store.getState().cancelGesture();
    expect(Object.keys(store.getState().objects)).toEqual(['1', '2']);
  });

  it('keeps a bounded history', () => {
    const store = createEditorStore(sample());
    for (let i = 0; i < UNDO_LIMIT + 20; i += 1) {
      store.getState().apply((o) => setAnchorBox(o, 1, 5, box(i, 0, i + 10, 10)));
    }
    expect(store.getState().past).toHaveLength(UNDO_LIMIT);
  });

  it('selection: single, additive (Ctrl+click) toggle, and cleared when the object goes', () => {
    const store = createEditorStore(sample());
    store.getState().select([1]);
    store.getState().select([2], true);
    expect(store.getState().selection).toEqual([1, 2]);
    store.getState().select([1], true);
    expect(store.getState().selection).toEqual([2]);
    store.getState().apply((o) => removeObjects(o, [2]));
    expect(store.getState().selection).toEqual([]);
  });

  it('frames are whole and never negative', () => {
    const store = createEditorStore({});
    store.getState().setFrame(-4);
    expect(store.getState().frame).toBe(0);
    store.getState().setFrame(12.9);
    expect(store.getState().frame).toBe(12);
  });

  it('two jobs never share anything: each store is its own world', () => {
    const a = createEditorStore(sample());
    const b = createEditorStore({});
    a.getState().apply((o) => removeObjects(o, [1]));
    a.getState().select([2]);
    expect(Object.keys(b.getState().objects)).toEqual([]);
    expect(b.getState().selection).toEqual([]);
    expect(fingerprint(b.getState().objects)).toBe('[]');
  });
});

describe('labels in the editor store', () => {
  it('adding a label is an unsaved change with the next free id, and saving clears it', () => {
    const store = createEditorStore({}, [{ id: '0', name: 'car', color: '#ef4444' }]);
    const created = store.getState().addClass('bus', '#22c55e');
    expect(created.id).toBe('1');
    expect(store.getState().isDirty()).toBe(true);
    store.getState().markSaved(store.getState().objects);
    expect(store.getState().isDirty()).toBe(false);
  });

  it('loading from the server replaces labels and history', () => {
    const store = createEditorStore(sample(), []);
    store.getState().apply((o) => removeObjects(o, [1]));
    store.getState().load({}, [{ id: '5', name: 'x', color: '#000000' }]);
    expect(store.getState().classes.map((c) => c.id)).toEqual(['5']);
    expect(store.getState().canUndo()).toBe(false);
    expect(store.getState().isDirty()).toBe(false);
  });
});
