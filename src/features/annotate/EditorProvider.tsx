import { createContext, useContext, useState, type ReactNode } from 'react';
import { useStore, type StoreApi } from 'zustand';
import { parseClasses, parseObjects } from './editorModel.ts';
import { createEditorStore, type EditorState } from './editorStore.ts';

const EditorContext = createContext<StoreApi<EditorState> | null>(null);

interface Props {
  /** The workspace payload the job was opened with. */
  objects: unknown;
  classes: unknown;
  children: ReactNode;
}

/**
 * Owns the editor store of the job in view. Mount it with `key={jobId}`: a different job
 * gets a brand new store, and the old one (boxes, undo history, selection) is dropped.
 */
export function EditorProvider({ objects, classes, children }: Props) {
  // Created once per mount; a different job remounts this component (see the key at the call site).
  const [store] = useState(() => createEditorStore(parseObjects(objects), parseClasses(classes)));
  return <EditorContext.Provider value={store}>{children}</EditorContext.Provider>;
}

export function useEditorApi(): StoreApi<EditorState> {
  const store = useContext(EditorContext);
  if (!store) throw new Error('The editor is only available inside <EditorProvider>.');
  return store;
}

export function useEditor<T>(selector: (state: EditorState) => T): T {
  return useStore(useEditorApi(), selector);
}
