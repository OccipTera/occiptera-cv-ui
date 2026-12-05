// Builds the six fixture videos for the timing and frame-accuracy harness (design 74, stage 0).
//
// Every fixture is about 10 s, DISPLAYED size 640x360 (rot90 is the exception: its CODED frame is
// 360x640 and the player's rotation shows 640x360). Every frame carries its own 0-based index as a
// 24-bit barcode (see frame-barcode.mjs): 24 squares of 16x16 px. The barcode is drawn with lavfi
// + drawbox filters generated from the bits, BEFORE any retiming filter, so the drawbox frame
// counter `n` is the frame's index.
//
// Quoting: the filtergraph strings here keep every option value free of commas where possible (the
// per-bit enable expression is written comma-free as floor(n/2^k)-2*floor(n/2^(k+1)), which is the
// same bit test as gte(mod(floor(n/2^k),2),1)). The one place a comma is unavoidable (the vfr-stall
// step test gte(N,120)) is escaped as `\,`. `--print` emits each command as a bash line with the
// -vf value single-quoted; running without --print passes the same strings to ffmpeg via spawnSync
// (no shell), so both paths hand ffmpeg identical bytes.

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { decode } from './frame-barcode.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, 'out');
// Forward slashes everywhere: bash (Git Bash), ffmpeg on Windows and the docker -v mount all accept
// them, and the brief requires forward slashes for the docker host path.
const slash = (p) => p.replace(/\\/g, '/');

// -- barcode filter generation ----------------------------------------------------------------
// Bit k of the frame number n, as a comma-free ffmpeg expression: floor(n/2^k) - 2*floor(n/2^(k+1)).
function bitExpr(k) {
  const a = 2 ** k;
  const b = 2 ** (k + 1);
  return `floor(n/${a})-2*floor(n/${b})`;
}

// The barcode drawbox chain. orientation 'row' draws the 24 squares as a horizontal row at the top
// left (x = k*16, y = 0) for the 640-wide fixtures; 'column' draws them as a vertical column at the
// top right (x = 344..359, y = k*16) for rot90, so that the player's 90-degree counter-clockwise
// rotation lands them as a horizontal row at the top left of the 640x360 display (bit 0 leftmost).
function barcodeChain(orientation) {
  const filters = [];
  if (orientation === 'row') {
    filters.push('drawbox=x=0:y=0:w=384:h=16:color=black:t=fill');
    for (let k = 0; k < 24; k += 1) filters.push(`drawbox=x=${k * 16}:y=0:w=16:h=16:color=white:t=fill:enable=${bitExpr(k)}`);
  } else {
    filters.push('drawbox=x=344:y=0:w=16:h=384:color=black:t=fill');
    for (let k = 0; k < 24; k += 1) filters.push(`drawbox=x=344:y=${k * 16}:w=16:h=16:color=white:t=fill:enable=${bitExpr(k)}`);
  }
  return filters.join(',');
}

// -- fixture definitions ------------------------------------------------------------------------
// Each fixture is described by the ffmpeg argument array that produces it (rot90 needs two commands:
// encode the transposed frame, then remux with the rotation metadata). The source is testsrc2, a
// moving lavfi test pattern; the rate/size/duration give the intended frame count.
const X264 = ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18'];

function sourceFilter(size, rate) {
  return `testsrc2=s=${size}:r=${rate}`;
}

// setpts expression placing frame N at time T(N) seconds. With settb=1/90000 before it, TB=1/90000,
// and the expression T(N)/TB evaluates to T(N)*90000, i.e. the PTS in 1/90000 s units, so the frame
// lands at T(N) seconds. (Same shape as the documented setpts=N/(25*TB) for a fixed rate.)
function setptsJitter() {
  // Alternating 16 ms / 17.5 ms durations: T(N) = ceil(N/2)*0.016 + floor(N/2)*0.0175.
  return 'settb=1/90000,setpts=(floor((N+1)/2)*0.016+floor(N/2)*0.0175)/TB';
}

function setptsStall() {
  // 1/30 s per frame, plus one 0.5 s gap from frame 120 (t = 4 s) on. gte needs a comma: escaped.
  return 'settb=1/90000,setpts=(N/30+0.5*gte(N\\,120))/TB';
}

// Returns an array of commands; each command is an array of argv (ffmpeg + args). rot90 has two.
function fixtureCommands(name) {
  const out = slash(path.join(OUT, `${name}.${name === 'webm-vp9' ? 'webm' : 'mp4'}`));
  switch (name) {
    case 'cfr30': {
      // 30 fps constant, H.264 yuv420p, no B-frames.
      return [[
        'ffmpeg', '-y', '-an',
        '-f', 'lavfi', '-i', sourceFilter('640x360', 30),
        '-vf', barcodeChain('row'),
        '-t', '10', ...X264, '-bf', '0', out,
      ]];
    }
    case 'vfr-jitter': {
      // ~600 frames, durations jittering 16/17.5 ms, passthrough so nothing is dropped or duplicated.
      return [[
        'ffmpeg', '-y', '-an',
        '-f', 'lavfi', '-i', sourceFilter('640x360', 60),
        '-vf', `${barcodeChain('row')},${setptsJitter()}`,
        '-fps_mode', 'passthrough', '-video_track_timescale', '90000',
        '-t', '10', ...X264, '-bf', '0', out,
      ]];
    }
    case 'vfr-stall': {
      // 30 fps with one 0.5 s gap at 4 s; passthrough, nothing dropped or duplicated.
      return [[
        'ffmpeg', '-y', '-an',
        '-f', 'lavfi', '-i', sourceFilter('640x360', 30),
        '-vf', `${barcodeChain('row')},${setptsStall()}`,
        '-fps_mode', 'passthrough', '-video_track_timescale', '90000',
        '-t', '10', ...X264, '-bf', '0', out,
      ]];
    }
    case 'bframes': {
      // B-frames on, and a NON-ZERO first presentation time: -use_editlist 0 stops the MP4 muxer
      // hiding it with an edit list.
      return [[
        'ffmpeg', '-y', '-an',
        '-f', 'lavfi', '-i', sourceFilter('640x360', 30),
        '-vf', barcodeChain('row'),
        '-t', '10', ...X264, '-bf', '2', '-use_editlist', '0', out,
      ]];
    }
    case 'rot90': {
      // Coded frame 360x640 (transposed), barcode as a vertical column at the top right; the second
      // command stamps 90-degree counter-clockwise display rotation so the player shows 640x360 with
      // the barcode as a horizontal row at the top left, bit 0 leftmost, upright.
      const coded = slash(path.join(OUT, 'rot90-coded.mp4'));
      return [
        [
          'ffmpeg', '-y', '-an',
          '-f', 'lavfi', '-i', sourceFilter('360x640', 30),
          '-vf', barcodeChain('column'),
          '-t', '10', ...X264, '-bf', '0', coded,
        ],
        [
          'ffmpeg', '-y', '-an',
          '-display_rotation:v:0', '90', '-i', coded,
          '-c', 'copy', out,
        ],
      ];
    }
    case 'webm-vp9': {
      // VP9 in WebM, 30 fps.
      return [[
        'ffmpeg', '-y', '-an',
        '-f', 'lavfi', '-i', sourceFilter('640x360', 30),
        '-vf', barcodeChain('row'),
        '-t', '10', '-c:v', 'libvpx-vp9', '-b:v', '4M', '-deadline', 'good', '-cpu-used', '4', out,
      ]];
    }
    default:
      throw new Error(`unknown fixture: ${name}`);
  }
}

const FIXTURES = ['cfr30', 'vfr-jitter', 'vfr-stall', 'bframes', 'rot90', 'webm-vp9'];

// -- printing (bash-safe) ----------------------------------------------------------------------------
// Single-quote each argv element that bash would treat specially. None of our arguments contain a
// single quote, so wrapping in '...' is unambiguous and survives a paste into bash.
function bashQuote(arg) {
  return /[^A-Za-z0-9_@%+=:,./-]/.test(arg) ? `'${arg}'` : arg;
}

function printCommand(cmd) {
  return cmd.map(bashQuote).join(' ');
}

// -- running ----------------------------------------------------------------------------------------
// Runs ffmpeg or ffprobe on the host, or in the docker image with the output directory mounted at /out.
function tool(argv, image, options = {}) {
  const outDir = slash(OUT);
  const [cmd, ...args] = image
    ? ['docker', 'run', '--rm', '-v', `${outDir}:/out`, image, ...argv.map((a) => a.replace(outDir, '/out'))]
    : argv;
  const res = spawnSync(cmd, args, { maxBuffer: 1024 ** 3, ...options });
  if (res.error) throw res.error;
  if (res.status !== 0) throw new Error(`${argv[0]} failed with status ${res.status}: ${res.stderr ?? ''}`);
  return res.stdout;
}

const fixtureFile = (name) => slash(path.join(OUT, name === 'webm-vp9' ? 'webm-vp9.webm' : `${name}.mp4`));

function haveFfmpeg() {
  const res = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['ffmpeg'], { stdio: 'ignore', shell: false });
  return res.status === 0;
}

// -- sidecar JSON -------------------------------------------------------------------------------------
// After each file is made, record its displayed facts with ffprobe: width/height DISPLAYED (rotation
// applied), fps = average frame rate rounded to 3 decimals, frameCount = counted frames.
function probeFacts(file, image) {
  const stdout = tool([
    'ffprobe', '-v', 'error', '-select_streams', 'v:0', '-count_frames',
    '-show_entries', 'stream=width,height,avg_frame_rate,nb_read_frames:stream_side_data=rotation',
    '-of', 'json', file,
  ], image, { encoding: 'utf8' });
  const st = JSON.parse(stdout).streams?.[0] ?? {};
  const rotation = st.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? 0;
  const turned = Math.abs(rotation) % 180 === 90;
  const width = Number(turned ? st.height : st.width);
  const height = Number(turned ? st.width : st.height);
  const avg = st.avg_frame_rate && st.avg_frame_rate !== '0/0' ? evalRate(st.avg_frame_rate) : 0;
  return { fileName: path.basename(file), width, height, fps: round3(avg), frameCount: Number(st.nb_read_frames) };
}

function evalRate(ratio) {
  const [num, den] = ratio.split('/').map(Number);
  if (!den) return 0;
  return num / den;
}

function round3(x) {
  return Math.round(x * 1000) / 1000;
}

function writeSidecar(name, facts) {
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, `${name}.json`);
  fs.writeFileSync(file, `${JSON.stringify(facts, null, 2)}\n`);
}

// -- main -------------------------------------------------------------------------------------------------
function main() {
  const argv = process.argv.slice(2);
  const print = argv.includes('--print');
  const verify = argv.includes('--verify');
  const dockerIdx = argv.indexOf('--docker');
  const dockerImage = dockerIdx >= 0 ? argv[dockerIdx + 1] : undefined;

  if (print) {
    for (const name of FIXTURES) {
      // One line per fixture; rot90's two commands are joined with ` && ` as the brief requires.
      console.log(fixtureCommands(name).map(printCommand).join(' && '));
    }
    return;
  }

  if (verify) {
    runVerify(dockerImage);
    return;
  }

  // Building: use ffmpeg from PATH, or docker when --docker <image> is given.
  fs.mkdirSync(OUT, { recursive: true });
  if (!dockerImage && !haveFfmpeg()) {
    console.error('No ffmpeg on PATH and no --docker image given. Printing the commands instead:');
    for (const name of FIXTURES) {
      console.error(fixtureCommands(name).map(printCommand).join(' && '));
    }
    process.exit(1);
  }
  buildAll(dockerImage);
}

function buildAll(image) {
  for (const name of FIXTURES) {
    for (const cmd of fixtureCommands(name)) tool(cmd, image, { stdio: ['ignore', 'inherit', 'inherit'] });
    const facts = probeFacts(fixtureFile(name), image);
    writeSidecar(name, facts);
    console.error(`made ${fixtureFile(name)} ${JSON.stringify(facts)}`);
  }
  fs.rmSync(path.join(OUT, 'rot90-coded.mp4'), { force: true });
}

// -- verify ---------------------------------------------------------------------------------------------
// Decode every frame of each fixture (rotation applied, none dropped or duplicated), crop the barcode
// rows and check that frame i carries the number i. Prints one line per fixture; exits 1 on a failure.
function runVerify(image) {
  let failures = 0;
  for (const name of FIXTURES) {
    try {
      const { checked, expected, mismatches, firstBad } = verifyFile(name, image);
      const ok = mismatches === 0 && checked === expected && checked > 0;
      console.log(`${ok ? 'ok' : 'FAIL'} ${name} ${checked - mismatches}/${expected}${ok ? '' : ` ${JSON.stringify(firstBad)}`}`);
      if (!ok) failures += 1;
    } catch (error) {
      console.log(`FAIL ${name} (${error.message})`);
      failures += 1;
    }
  }
  process.exit(failures ? 1 : 0);
}

// Pure frame-splitting + barcode decode: given a raw RGBA buffer of `count` frames each `width` x
// `height`, decode the top-left 384x16 barcode of every frame. Exported so a throwaway unit test can
// feed it synthetic bytes without ffmpeg. Returns the decoded index of each frame.
export function decodeBarcodesFromRaw(buf, width, height) {
  const frameBytes = width * height * 4;
  const total = Math.floor(buf.length / frameBytes);
  const decoded = [];
  for (let i = 0; i < total; i += 1) {
    const frame = buf.subarray(i * frameBytes, (i + 1) * frameBytes);
    // Copy only the top-left barcode region (384x16) so memory stays small for long videos.
    const region = { data: new Uint8ClampedArray(384 * 16 * 4), width: 384, height: 16 };
    for (let y = 0; y < 16; y += 1) {
      for (let x = 0; x < 384; x += 1) {
        const src = (y * width + x) * 4;
        const dst = (y * 384 + x) * 4;
        region.data[dst] = frame[src];
        region.data[dst + 1] = frame[src + 1];
        region.data[dst + 2] = frame[src + 2];
        region.data[dst + 3] = 255;
      }
    }
    decoded.push(decode(region));
  }
  return decoded;
}

// Decode a fixture's barcode rows to raw RGBA and check each frame's number equals its index. The
// expected count is the sidecar's frameCount, so a short decode cannot pass.
export function verifyFile(name, image) {
  const { frameCount } = JSON.parse(fs.readFileSync(path.join(OUT, `${name}.json`), 'utf8'));
  const buf = tool([
    'ffmpeg', '-v', 'error', '-i', fixtureFile(name),
    '-vf', 'crop=384:16:0:0', '-fps_mode', 'passthrough', '-pix_fmt', 'rgba', '-f', 'rawvideo', '-',
  ], image);
  const decoded = decodeBarcodesFromRaw(buf, 384, 16);
  let mismatches = 0;
  const firstBad = [];
  for (let i = 0; i < decoded.length; i += 1) {
    if (decoded[i] !== i) {
      mismatches += 1;
      if (firstBad.length < 5) firstBad.push({ frame: i, got: decoded[i] });
    }
  }
  return { checked: decoded.length, expected: frameCount, mismatches, firstBad };
}

// Only run the CLI when this file is the entry point, so importing it (for the unit test) is inert.
if (process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('e2e/perf/make-fixtures.mjs')) {
  main();
}