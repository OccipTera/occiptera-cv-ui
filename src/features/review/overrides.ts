import type { Box } from '@/features/annotate/editorModel.ts';

/**
 * The reviewer's edits (plan 11 section 3.8). The server stores them per frame and object as
 * `[x, y, w, h]` boxes in video pixels; while editing they are held here, unsaved, and sent
 * together in one request. `null` means "drop my edit; use the box found by tracking".
 */

/** `box` is what I drew; `base` is what the server shows now (so an edit back to it is no change). `null`: use the tracked box. */
export type Edit = { box: Box; base: Box } | null;
/** frame -> object id -> edit */
export type Edits = Readonly<Record<number, Readonly<Record<number, Edit>>>>;

export const padFrame = (frame: number): string => String(frame).padStart(6, '0');

export function xywhToBox([x, y, w, h]: readonly number[]): Box {
  return { x1: x ?? 0, y1: y ?? 0, x2: (x ?? 0) + (w ?? 0), y2: (y ?? 0) + (h ?? 0) };
}

export function boxToXywh(box: Box): [number, number, number, number] {
  return [box.x1, box.y1, box.x2 - box.x1, box.y2 - box.y1];
}

const sameBox = (a: Box, b: Box) => a.x1 === b.x1 && a.y1 === b.y1 && a.x2 === b.x2 && a.y2 === b.y2;

export type EditAction =
  | { type: 'set'; frame: number; objectId: number; box: Edit }
  | { type: 'undoFrame'; frame: number }
  | { type: 'clear'; frames?: readonly number[] };

export function editsReducer(edits: Edits, action: EditAction): Edits {
  switch (action.type) {
    case 'set': {
      const forFrame = { ...(edits[action.frame] ?? {}), [action.objectId]: action.box };
      return { ...edits, [action.frame]: forFrame };
    }
    case 'undoFrame': {
      if (!(action.frame in edits)) return edits;
      const rest = { ...edits };
      delete rest[action.frame];
      return rest;
    }
    case 'clear': {
      if (!action.frames) return {};
      const next = { ...edits };
      for (const frame of action.frames) delete next[frame];
      return next;
    }
  }
}

/** The box to show for an object on a frame: my unsaved edit, else the saved edit, else the tracked box. */
export function effectiveBox(
  tracked: Box,
  saved: Box | undefined,
  edit: Edit | undefined,
): { box: Box; source: 'edited' | 'saved' | 'tracked' } {
  if (edit === null) return { box: tracked, source: 'tracked' };
  if (edit) return { box: edit.box, source: 'edited' };
  if (saved) return { box: saved, source: 'saved' };
  return { box: tracked, source: 'tracked' };
}

/** How many frames have unsaved edits. */
export function editedFrames(edits: Edits): number[] {
  return Object.keys(edits)
    .map(Number)
    .filter((frame) => Object.keys(edits[frame]!).length > 0)
    .sort((a, b) => a - b);
}

/**
 * The body of the save request: only what changed. An edit equal to the box the server already shows
 * is left out, so nudging a box and putting it back sends nothing.
 */
export function savePayload(edits: Edits): Record<string, Record<string, number[] | null>> {
  const frames: Record<string, Record<string, number[] | null>> = {};
  for (const frame of editedFrames(edits)) {
    const forFrame: Record<string, number[] | null> = {};
    for (const [id, edit] of Object.entries(edits[frame]!)) {
      if (edit === null) forFrame[id] = null;
      else if (!sameBox(edit.box, edit.base)) forFrame[id] = boxToXywh(edit.box);
    }
    if (Object.keys(forFrame).length > 0) frames[padFrame(frame)] = forFrame;
  }
  return frames;
}
