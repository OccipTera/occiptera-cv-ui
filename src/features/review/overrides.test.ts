import { describe, expect, it } from 'vitest';
import type { Box } from '@/features/annotate/editorModel.ts';
import { boxToXywh, editedFrames, effectiveBox, editsReducer, padFrame, savePayload, xywhToBox, type Edits } from './overrides.ts';

const box: Box = { x1: 10, y1: 20, x2: 110, y2: 140 };
const moved: Box = { x1: 30, y1: 20, x2: 130, y2: 140 };

describe('the box formats', () => {
  it('turns [x, y, w, h] into a box and back', () => {
    expect(xywhToBox([10, 20, 100, 120])).toEqual(box);
    expect(boxToXywh(box)).toEqual([10, 20, 100, 120]);
  });

  it('treats a missing part as zero instead of NaN', () => {
    // The server's boxes are plain JSON arrays; a short one leaves the later parts missing.
    expect(xywhToBox([5, undefined, 10, undefined] as unknown as readonly number[])).toEqual({ x1: 5, y1: 0, x2: 15, y2: 0 });
  });
});

describe('which box to show', () => {
  it('prefers the unsaved edit, then the saved edit, then the tracked box', () => {
    const saved: Box = { x1: 50, y1: 20, x2: 150, y2: 140 };
    expect(effectiveBox(box, saved, { box: moved, base: box })).toEqual({ box: moved, source: 'edited' });
    expect(effectiveBox(box, saved, undefined)).toEqual({ box: saved, source: 'saved' });
    expect(effectiveBox(box, undefined, undefined)).toEqual({ box, source: 'tracked' });
  });

  it('an unsaved "use the tracked box" beats a saved edit', () => {
    const saved: Box = { x1: 50, y1: 20, x2: 150, y2: 140 };
    expect(effectiveBox(box, saved, null)).toEqual({ box, source: 'tracked' });
  });
});

describe('the unsaved edits', () => {
  it('keeps edits per frame and per object, and drops only what was asked', () => {
    let edits: Edits = {};
    edits = editsReducer(edits, { type: 'set', frame: 4, objectId: 2, box: { box: moved, base: box } });
    edits = editsReducer(edits, { type: 'set', frame: 2, objectId: 1, box: null });
    edits = editsReducer(edits, { type: 'set', frame: 4, objectId: 1, box: { box: box, base: box } });
    expect(editedFrames(edits)).toEqual([2, 4]);

    const afterUndo = editsReducer(edits, { type: 'undoFrame', frame: 4 });
    expect(editedFrames(afterUndo)).toEqual([2]);
    expect(editsReducer(afterUndo, { type: 'undoFrame', frame: 99 })).toBe(afterUndo); // unknown frame: same state

    expect(editsReducer(edits, { type: 'clear', frames: [4] })).toEqual({ '2': { '1': null } });
    expect(editsReducer(edits, { type: 'clear' })).toEqual({});
  });

  it('counts a frame as edited only while it still has an edit', () => {
    let edits: Edits = {};
    edits = editsReducer(edits, { type: 'set', frame: 1, objectId: 1, box: { box: moved, base: box } });
    edits = editsReducer(edits, { type: 'set', frame: 2, objectId: 1, box: { box: moved, base: box } });
    edits = editsReducer(edits, { type: 'undoFrame', frame: 1 });
    expect(editedFrames(edits)).toEqual([2]);
  });

  it('sends only what changed, in [x, y, w, h], with the frame padded to six digits', () => {
    let edits: Edits = {};
    edits = editsReducer(edits, { type: 'set', frame: 3, objectId: 1, box: { box: moved, base: box } });
    edits = editsReducer(edits, { type: 'set', frame: 120, objectId: 2, box: null });
    expect(savePayload(edits)).toEqual({ '000003': { '1': [30, 20, 100, 120] }, '000120': { '2': null } });
    expect(padFrame(120)).toBe('000120');
  });

  it('leaves out an edit that is back where the server shows it', () => {
    const edits = editsReducer({}, { type: 'set', frame: 7, objectId: 1, box: { box, base: box } });
    expect(savePayload(edits)).toEqual({});
  });
});
