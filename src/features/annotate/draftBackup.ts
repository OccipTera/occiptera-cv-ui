import type { ClassDef, Objects } from './editorModel.ts';

/**
 * A copy of unsaved box edits kept in this browser, for the one case where they would otherwise be
 * lost: the page has to leave for the sign-in screen and the save did not get through first. It is
 * offered back when the job is opened again, and removed once used or once saved.
 */
const PREFIX = 'cvf.draft.';
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

export interface Draft {
  objects: Objects;
  classes: ClassDef[];
  savedAt: number;
}

export function writeDraft(jobId: string, objects: Objects, classes: ClassDef[], now: number = Date.now()): void {
  if (Object.keys(objects).length === 0 && classes.length === 0) return;
  try {
    const draft: Draft = { objects, classes, savedAt: now };
    window.localStorage.setItem(PREFIX + jobId, JSON.stringify(draft));
  } catch {
    // Storage is blocked or full; there is nothing more to do.
  }
}

/** The draft for this job, or null when there is none, it is too old, or it cannot be read. */
export function readDraft(jobId: string, now: number = Date.now()): Draft | null {
  try {
    const raw = window.localStorage.getItem(PREFIX + jobId);
    if (!raw) return null;
    const draft = JSON.parse(raw) as Partial<Draft>;
    if (!draft || typeof draft.savedAt !== 'number' || now - draft.savedAt > MAX_AGE_MS) {
      clearDraft(jobId);
      return null;
    }
    if (typeof draft.objects !== 'object' || draft.objects === null || !Array.isArray(draft.classes)) return null;
    return { objects: draft.objects, classes: draft.classes, savedAt: draft.savedAt };
  } catch {
    return null;
  }
}

export function clearDraft(jobId: string): void {
  try {
    window.localStorage.removeItem(PREFIX + jobId);
  } catch {
    // nothing to remove
  }
}
