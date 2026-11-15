import { z } from 'zod';
import type { components } from '@/shared/api/schema';
import { clamp } from './geometry.ts';

/**
 * The one object model the editor uses (plan 11 section 3.6). An object is a thing to track;
 * it has an *anchor* on each frame where the user told the model where it is. The first
 * anchor is the seed (the server's `initialBbox` and `startFrame`); the others are
 * re-anchors. There is no second "frame bucket" copy of the boxes, so a box can never be
 * in one place and missing from the other (the old `trackbox_*` bug).
 */

export interface Box {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

interface Anchor {
  frame: number;
  box: Box;
}

interface TrackedObject {
  objectId: number;
  classId: number;
  /** Anchors sorted by frame; `anchors[0]` is the seed. Never empty. */
  anchors: Anchor[];
}

export type Objects = Readonly<Record<number, TrackedObject>>;

export interface ClassDef {
  id: string;
  name: string;
  color: string;
}

export const MIN_BOX_SIZE = 2;

type ServerObject = components['schemas']['ObjectIn'];

// -- reading what the server sends -----------------------------------------------------

const boxSchema = z.object({ x1: z.number(), y1: z.number(), x2: z.number(), y2: z.number() });

const serverObjectSchema = z.object({
  object_id: z.number(),
  class_id: z.number(),
  start_frame: z.number().default(0),
  initial_bbox: boxSchema,
  reanchors: z.array(z.object({ frame: z.number(), bbox: boxSchema })).nullish(),
});

const serverClassSchema = z.object({ id: z.union([z.string(), z.number()]).transform(String), name: z.string(), color: z.string().default('#2563eb') });

/** A box with its corners in order (x1 < x2, y1 < y2), whichever way it was drawn. */
export function normalizeBox(box: Box): Box {
  return {
    x1: Math.min(box.x1, box.x2),
    y1: Math.min(box.y1, box.y2),
    x2: Math.max(box.x1, box.x2),
    y2: Math.max(box.y1, box.y2),
  };
}

/** Keep a box inside the video and at least {@link MIN_BOX_SIZE} wide and tall. */
export function fitBox(box: Box, width: number, height: number): Box {
  const n = normalizeBox(box);
  const x1 = clamp(n.x1, 0, Math.max(0, width - MIN_BOX_SIZE));
  const y1 = clamp(n.y1, 0, Math.max(0, height - MIN_BOX_SIZE));
  return {
    x1,
    y1,
    x2: clamp(Math.max(n.x2, x1 + MIN_BOX_SIZE), 0, width),
    y2: clamp(Math.max(n.y2, y1 + MIN_BOX_SIZE), 0, height),
  };
}

export function parseObjects(raw: unknown): Objects {
  const out: Record<number, TrackedObject> = {};
  for (const item of Array.isArray(raw) ? raw : []) {
    const parsed = serverObjectSchema.safeParse(item);
    if (!parsed.success) continue; // an object this build cannot read is left out rather than breaking the page
    const s = parsed.data;
    const anchors: Anchor[] = [
      { frame: s.start_frame, box: normalizeBox(s.initial_bbox) },
      ...(s.reanchors ?? []).map((a) => ({ frame: a.frame, box: normalizeBox(a.bbox) })),
    ].sort((a, b) => a.frame - b.frame);
    out[s.object_id] = { objectId: s.object_id, classId: s.class_id, anchors };
  }
  return out;
}

export function parseClasses(raw: unknown): ClassDef[] {
  return (Array.isArray(raw) ? raw : []).flatMap((item) => {
    const parsed = serverClassSchema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
}

// -- writing what the server expects -------------------------------------------------------

/** The request shape for one object. Class names come from the class list. */
function toServerObject(object: TrackedObject, classes: ClassDef[]): ServerObject {
  const [seed, ...rest] = object.anchors;
  const klass = classes.find((c) => Number(c.id) === object.classId);
  return {
    objectId: object.objectId,
    classId: object.classId,
    className: klass?.name ?? '',
    startFrame: seed!.frame,
    initialBbox: seed!.box,
    reanchors: rest.map((anchor) => ({ frame: anchor.frame, bbox: anchor.box })),
  };
}

export function toServerObjects(objects: Objects, classes: ClassDef[]): ServerObject[] {
  return Object.values(objects)
    .sort((a, b) => a.objectId - b.objectId)
    .map((object) => toServerObject(object, classes));
}

/** A string that is equal for equal annotations; "has anything changed" compares these. */
export function fingerprint(objects: Objects): string {
  return JSON.stringify(
    Object.values(objects)
      .sort((a, b) => a.objectId - b.objectId)
      .map((o) => [o.objectId, o.classId, o.anchors.map((a) => [a.frame, a.box.x1, a.box.y1, a.box.x2, a.box.y2])]),
  );
}

// -- commands (pure: objects in, objects out) ----------------------------------------------

export function nextObjectId(objects: Objects): number {
  return Object.values(objects).reduce((max, o) => Math.max(max, o.objectId), 0) + 1;
}

export function startFrameOf(object: TrackedObject): number {
  return object.anchors[0]!.frame;
}

/**
 * The anchors visible on `frame`: boxes the user drew or can edit on exactly that frame.
 * Each object's anchors are sorted by frame, so per object this is a binary search instead
 * of a scan of every anchor (called once per presented video frame).
 */
export function anchorsAtFrame(objects: Objects, frame: number): Array<{ object: TrackedObject; anchor: Anchor; isSeed: boolean }> {
  const found: Array<{ object: TrackedObject; anchor: Anchor; isSeed: boolean }> = [];
  for (const object of Object.values(objects)) {
    const anchors = object.anchors;
    let lo = 0;
    let hi = anchors.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const midFrame = anchors[mid]!.frame;
      if (midFrame < frame) lo = mid + 1;
      else if (midFrame > frame) hi = mid - 1;
      else {
        found.push({ object, anchor: anchors[mid]!, isSeed: mid === 0 });
        break;
      }
    }
  }
  return found.sort((a, b) => a.object.objectId - b.object.objectId);
}

export function addObject(objects: Objects, input: { classId: number; frame: number; box: Box }): Objects {
  const objectId = nextObjectId(objects);
  return { ...objects, [objectId]: { objectId, classId: input.classId, anchors: [{ frame: input.frame, box: normalizeBox(input.box) }] } };
}

/** Replace the box an object has on `frame` (move/resize). The object keeps its other anchors. */
export function setAnchorBox(objects: Objects, objectId: number, frame: number, box: Box): Objects {
  const object = objects[objectId];
  if (!object?.anchors.some((a) => a.frame === frame)) return objects;
  return {
    ...objects,
    [objectId]: { ...object, anchors: object.anchors.map((a) => (a.frame === frame ? { ...a, box: normalizeBox(box) } : a)) },
  };
}

/** Add (or replace) an anchor on a later frame: a re-anchor. A frame before the seed is refused. */
export function addAnchor(objects: Objects, objectId: number, frame: number, box: Box): Objects {
  const object = objects[objectId];
  if (!object || frame <= startFrameOf(object)) return objects;
  const others = object.anchors.filter((a) => a.frame !== frame);
  const anchors = [...others, { frame, box: normalizeBox(box) }].sort((a, b) => a.frame - b.frame);
  return { ...objects, [objectId]: { ...object, anchors } };
}

/**
 * Remove the box an object has on `frame`. Removing the seed removes the object (nothing is
 * left to start tracking from); removing a re-anchor leaves the object.
 */
export function removeAnchor(objects: Objects, objectId: number, frame: number): Objects {
  const object = objects[objectId];
  if (!object) return objects;
  if (startFrameOf(object) === frame) return removeObjects(objects, [objectId]);
  if (!object.anchors.some((a) => a.frame === frame)) return objects;
  return { ...objects, [objectId]: { ...object, anchors: object.anchors.filter((a) => a.frame !== frame) } };
}

export function removeObjects(objects: Objects, ids: readonly number[]): Objects {
  if (!ids.some((id) => id in objects)) return objects;
  const next = { ...objects };
  for (const id of ids) delete next[id];
  return next;
}

export function setObjectsClass(objects: Objects, ids: readonly number[], classId: number): Objects {
  let changed = false;
  const next = { ...objects };
  for (const id of ids) {
    const object = objects[id];
    if (object && object.classId !== classId) {
      next[id] = { ...object, classId };
      changed = true;
    }
  }
  return changed ? next : objects;
}

/** Move several boxes on `frame` together, keeping each inside the video. One command, one undo step. */
export function translateAnchors(
  objects: Objects,
  ids: readonly number[],
  frame: number,
  dx: number,
  dy: number,
  width: number,
  height: number,
): Objects {
  let next: Objects = objects;
  for (const id of ids) {
    const anchor = objects[id]?.anchors.find((a) => a.frame === frame);
    if (!anchor) continue;
    const w = anchor.box.x2 - anchor.box.x1;
    const h = anchor.box.y2 - anchor.box.y1;
    const x1 = clamp(anchor.box.x1 + dx, 0, Math.max(0, width - w));
    const y1 = clamp(anchor.box.y1 + dy, 0, Math.max(0, height - h));
    next = setAnchorBox(next, id, frame, { x1, y1, x2: x1 + w, y2: y1 + h });
  }
  return next;
}
