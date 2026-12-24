import { describe, expect, it } from 'vitest';
import { addObject, anchorsAtFrame, type Objects } from './editorModel.ts';

const box = (x1: number, y1: number, x2: number, y2: number) => ({ x1, y1, x2, y2 });

/** The pre-optimisation implementation, kept as the reference the new one must match. */
function anchorsAtFrameReference(objects: Objects, frame: number) {
  return Object.values(objects)
    .flatMap((object) =>
      object.anchors.flatMap((anchor, index) => (anchor.frame === frame ? [{ object, anchor, isSeed: index === 0 }] : [])),
    )
    .sort((a, b) => a.object.objectId - b.object.objectId);
}

/** Deterministic PRNG so the random set is reproducible. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('anchorsAtFrame', () => {
  it('matches the full-scan reference on a seeded pseudo-random set of objects and frames', () => {
    const rand = mulberry32(20261115);
    let objects: Objects = {};
    for (let id = 1; id <= 40; id++) {
      const seedFrame = Math.floor(rand() * 300);
      objects = addObject(objects, { classId: id % 3, frame: seedFrame, box: box(10, 10, 50, 50) });
      const reanchors = 1 + Math.floor(rand() * 12);
      const frames = new Set<number>();
      while (frames.size < reanchors) frames.add(Math.floor(rand() * 300)); // distinct frames, all after the seed
      const reanchorFrames = [...frames].filter((frame) => frame > seedFrame).sort((a, b) => a - b);
      if (reanchorFrames.length) {
        const object = objects[id]!;
        objects = { ...objects, [id]: { ...object, anchors: [...object.anchors, ...reanchorFrames.map((frame) => ({ frame, box: box(20, 20, 80, 80) }))] } };
      }
    }
    for (let frame = 0; frame < 300; frame++) {
      expect(anchorsAtFrame(objects, frame)).toEqual(anchorsAtFrameReference(objects, frame));
    }
  });

  it('finds the anchor when an object has several anchors on one frame, and nothing on an empty frame', () => {
    // The editor keeps one anchor per frame, so build the multi-anchor frame directly.
    const objects: Objects = {
      7: {
        objectId: 7,
        classId: 0,
        anchors: [
          { frame: 3, box: box(1, 1, 9, 9) },
          { frame: 10, box: box(2, 2, 10, 10) },
          { frame: 10, box: box(3, 3, 11, 11) },
          { frame: 25, box: box(4, 4, 12, 12) },
        ],
      },
    };
    // The binary search reports one anchor per frame; the extra duplicate is not a reachable state.
    expect(anchorsAtFrame(objects, 10)).toEqual([{ object: objects[7]!, anchor: objects[7]!.anchors[1]!, isSeed: false }]);
    expect(anchorsAtFrame(objects, 11)).toEqual([]);
    expect(anchorsAtFrame(objects, 3)).toEqual([{ object: objects[7]!, anchor: objects[7]!.anchors[0]!, isSeed: true }]);
  });

  it('returns nothing for an empty object map', () => {
    expect(anchorsAtFrame({}, 0)).toEqual([]);
  });
});
