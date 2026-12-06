// Makes the B-frame fixture's second form without ffmpeg: bframes-elst.mp4 is bframes.mp4 with an edit list that takes the
// reorder delay off the start, so the first frame is presented at 0 (what most recorders and muxers write). The pictures
// are untouched. The moov box follows the mdat box in the fixture, so no sample offset moves.
//
//   node e2e/perf/add-edit-list.mjs

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'out');
const file = fs.readFileSync(path.join(OUT, 'bframes.mp4'));
const table = JSON.parse(fs.readFileSync(path.join(OUT, 'bframes.frames.json'), 'utf8'));
const facts = JSON.parse(fs.readFileSync(path.join(OUT, 'bframes.json'), 'utf8'));

/** The box of this type among those between `start` and `end`. */
function find(type, start, end) {
  for (let at = start; at + 8 <= end; ) {
    const size = file.readUInt32BE(at);
    if (size < 8) break;
    if (file.toString('latin1', at + 4, at + 8) === type) return { at, size };
    at += size;
  }
  throw new Error(`no ${type} box`);
}

const mdat = find('mdat', 0, file.length);
const moov = find('moov', 0, file.length);
if (moov.at < mdat.at) throw new Error('moov comes before mdat: the sample offsets would have to move');
const mvhd = find('mvhd', moov.at + 8, moov.at + moov.size);
const trak = find('trak', moov.at + 8, moov.at + moov.size);
const tkhd = find('tkhd', trak.at + 8, trak.at + trak.size);
const movieTimescale = file.readUInt32BE(mvhd.at + (file[mvhd.at + 8] === 1 ? 28 : 20));
const mediaTicks = table.runs.reduce((sum, [count, delta]) => sum + count * delta, 0);

// edts { elst: version 0, one entry (duration, media time = the first frame's time, rate 1) }
const edts = Buffer.alloc(36);
edts.writeUInt32BE(36, 0);
edts.write('edts', 4, 'latin1');
edts.writeUInt32BE(28, 8);
edts.write('elst', 12, 'latin1');
edts.writeUInt32BE(1, 20);
edts.writeUInt32BE(Math.round((mediaTicks / table.timescale) * movieTimescale), 24);
edts.writeInt32BE(table.firstPts, 28);
edts.writeUInt16BE(1, 32);

const after = tkhd.at + tkhd.size;
const patched = Buffer.concat([file.subarray(0, after), edts, file.subarray(after)]);
patched.writeUInt32BE(moov.size + edts.length, moov.at);
patched.writeUInt32BE(trak.size + edts.length, trak.at);

fs.writeFileSync(path.join(OUT, 'bframes-elst.mp4'), patched);
fs.writeFileSync(path.join(OUT, 'bframes-elst.json'), `${JSON.stringify({ ...facts, fileName: 'bframes-elst.mp4' }, null, 2)}\n`);
fs.writeFileSync(path.join(OUT, 'bframes-elst.frames.json'), JSON.stringify({ ...table, firstPts: 0 }));
console.log('made bframes-elst.mp4');
