import { createStore, type StoreApi } from 'zustand/vanilla';
import { fingerprint, type ClassDef, type Objects } from './editorModel.ts';

const classesKey = (classes: readonly ClassDef[]) => JSON.stringify(classes.map((c) => [c.id, c.name, c.color]));

export type Tool = 'select' | 'draw';

/** How many undo steps are kept. */
export const UNDO_LIMIT = 100;

export interface EditorState {
  objects: Objects;
  /** The job's labels. Adding one is an unsaved change like any other. */
  classes: ClassDef[];
  /** The annotations as last loaded from or saved to the server (what "unsaved" is measured against). */
  savedFingerprint: string;
  savedClasses: string;
  past: Objects[];
  future: Objects[];
  /** Object ids picked on the current frame. Several are allowed (Ctrl+click). */
  selection: number[];
  tool: Tool;
  /** The frame in view. */
  frame: number;

  // reading
  isDirty: () => boolean;
  canUndo: () => boolean;
  canRedo: () => boolean;

  // editing: each `apply` is one undo step
  apply: (change: (objects: Objects) => Objects) => void;
  /** A drag in progress: shows changes without recording history until {@link endGesture}. */
  beginGesture: () => void;
  updateGesture: (change: (objects: Objects) => Objects) => void;
  endGesture: () => void;
  cancelGesture: () => void;
  undo: () => void;
  redo: () => void;

  // view state
  select: (ids: number[], additive?: boolean) => void;
  addClass: (name: string, color: string) => ClassDef;
  setTool: (tool: Tool) => void;
  setFrame: (frame: number) => void;

  // server sync
  markSaved: (savedObjects: Objects, savedClasses?: ClassDef[]) => void;
  /** Replace everything with what the server has (after a reload); clears history. */
  load: (objects: Objects, classes?: ClassDef[]) => void;
}

/**
 * One editor store per job (plan 11 section 3.6). It is created when the job is opened and
 * dropped when the route goes away, so one job's boxes, undo history or selection can never
 * show up in another.
 */
export function createEditorStore(initial: Objects, initialClasses: ClassDef[] = []): StoreApi<EditorState> {
  let gestureBase: Objects | null = null;

  return createStore<EditorState>()((set, get) => ({
    objects: initial,
    classes: initialClasses,
    savedFingerprint: fingerprint(initial),
    savedClasses: classesKey(initialClasses),
    past: [],
    future: [],
    selection: [],
    tool: 'select',
    frame: 0,

    isDirty: () => fingerprint(get().objects) !== get().savedFingerprint || classesKey(get().classes) !== get().savedClasses,
    canUndo: () => get().past.length > 0,
    canRedo: () => get().future.length > 0,

    apply: (change) => {
      const { objects, past } = get();
      const next = change(objects);
      if (next === objects) return;
      set({ objects: next, past: [...past, objects].slice(-UNDO_LIMIT), future: [] });
      pruneSelection(set, get);
    },

    beginGesture: () => {
      gestureBase = get().objects;
    },
    updateGesture: (change) => {
      const next = change(get().objects);
      if (next !== get().objects) set({ objects: next });
    },
    endGesture: () => {
      const base = gestureBase;
      gestureBase = null;
      if (!base) return;
      const { objects, past } = get();
      if (fingerprint(objects) === fingerprint(base)) {
        set({ objects: base }); // nothing really changed: no undo step, no dirty flag
        return;
      }
      set({ past: [...past, base].slice(-UNDO_LIMIT), future: [] });
    },
    cancelGesture: () => {
      if (gestureBase) set({ objects: gestureBase });
      gestureBase = null;
    },

    undo: () => {
      const { past, future, objects } = get();
      const previous = past[past.length - 1];
      if (!previous) return;
      set({ objects: previous, past: past.slice(0, -1), future: [objects, ...future] });
      pruneSelection(set, get);
    },
    redo: () => {
      const { past, future, objects } = get();
      const next = future[0];
      if (!next) return;
      set({ objects: next, past: [...past, objects], future: future.slice(1) });
      pruneSelection(set, get);
    },

    select: (ids, additive = false) => {
      const current = get().selection;
      if (!additive) return set({ selection: [...new Set(ids)] });
      const next = new Set(current);
      for (const id of ids) {
        if (next.has(id)) next.delete(id);
        else next.add(id);
      }
      set({ selection: [...next] });
    },
    setTool: (tool) => set({ tool }),
    setFrame: (frame) => set({ frame: Math.max(0, Math.floor(frame)) }),

    addClass: (name, color) => {
      const taken = get().classes.reduce((max, c) => Math.max(max, Number(c.id) + 1), 0);
      const created: ClassDef = { id: String(taken), name, color };
      set({ classes: [...get().classes, created] });
      return created;
    },

    markSaved: (savedObjects, savedClasses) =>
      set({ savedFingerprint: fingerprint(savedObjects), savedClasses: classesKey(savedClasses ?? get().classes), ...(savedClasses ? { classes: savedClasses } : {}) }),
    load: (objects, classes) =>
      set({
        objects,
        ...(classes ? { classes } : {}),
        savedFingerprint: fingerprint(objects),
        savedClasses: classesKey(classes ?? get().classes),
        past: [],
        future: [],
        selection: [],
      }),
  }));
}

/** Drop selected ids that no longer exist (deleted, or undone away). */
function pruneSelection(set: StoreApi<EditorState>['setState'], get: StoreApi<EditorState>['getState']): void {
  const { selection, objects } = get();
  const kept = selection.filter((id) => id in objects);
  if (kept.length !== selection.length) set({ selection: kept });
}
